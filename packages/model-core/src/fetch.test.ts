import { describe, expect, it, vi } from "vitest";
import { downloadModel, sha256Hex } from "./fetch";
import type { ModelAsset } from "./registry";

const PAYLOAD = new TextEncoder().encode(
  "pretend this is a 232589-byte onnx file",
);
// git-lfs 指针：HTTP 200，内容是文本。jsDelivr 经 GitHub 取 opencv_zoo 就是这个结果。
const LFS_POINTER = new TextEncoder().encode(
  "version https://git-lfs.github.com/spec/v1\noid sha256:abc\nsize 232589\n",
);

function streamed(bytes: Uint8Array): Response {
  // 切成两块，好让进度回调被调用不止一次
  const mid = Math.floor(bytes.length / 2);
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(bytes.slice(0, mid));
      controller.enqueue(bytes.slice(mid));
      controller.close();
    },
  });
  return new Response(stream, {
    status: 200,
    headers: { "Content-Length": String(bytes.length) },
  });
}

async function assetFor(
  bytes: Uint8Array,
  mirrors: string[],
): Promise<ModelAsset> {
  return {
    id: "test-model",
    label: "测试模型",
    sizeBytes: bytes.length,
    sha256: await sha256Hex(bytes.slice().buffer),
    mirrors,
  };
}

describe("downloadModel", () => {
  it("首个镜像成功时返回字节并回报进度", async () => {
    const asset = await assetFor(PAYLOAD, ["https://a.test/m"]);
    const fetchImpl = vi.fn(async () => streamed(PAYLOAD));
    const progress: number[] = [];

    const buffer = await downloadModel(
      asset,
      (received) => progress.push(received),
      {
        fetchImpl: fetchImpl as unknown as typeof fetch,
      },
    );

    expect(new Uint8Array(buffer)).toEqual(PAYLOAD);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(progress.at(-1)).toBe(PAYLOAD.length);
    expect(progress.length).toBeGreaterThan(1);
  });

  it("首个镜像网络错误时降级到下一个", async () => {
    const asset = await assetFor(PAYLOAD, [
      "https://a.test/m",
      "https://b.test/m",
    ]);
    const fetchImpl = vi
      .fn()
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValueOnce(streamed(PAYLOAD));

    const buffer = await downloadModel(asset, () => {}, {
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    expect(new Uint8Array(buffer)).toEqual(PAYLOAD);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("HTTP 200 但校验失败（LFS 指针）也必须降级，而不是报错", async () => {
    const asset = await assetFor(PAYLOAD, [
      "https://a.test/m",
      "https://b.test/m",
    ]);
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(streamed(LFS_POINTER))
      .mockResolvedValueOnce(streamed(PAYLOAD));

    const buffer = await downloadModel(asset, () => {}, {
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    expect(new Uint8Array(buffer)).toEqual(PAYLOAD);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("非 2xx 响应也降级", async () => {
    const asset = await assetFor(PAYLOAD, [
      "https://a.test/m",
      "https://b.test/m",
    ]);
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(new Response("nope", { status: 503 }))
      .mockResolvedValueOnce(streamed(PAYLOAD));

    const buffer = await downloadModel(asset, () => {}, {
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    expect(new Uint8Array(buffer)).toEqual(PAYLOAD);
  });

  it("全部镜像耗尽后抛出中文错误", async () => {
    const asset = await assetFor(PAYLOAD, [
      "https://a.test/m",
      "https://b.test/m",
    ]);
    const fetchImpl = vi.fn(async () => streamed(LFS_POINTER));

    await expect(
      downloadModel(asset, () => {}, {
        fetchImpl: fetchImpl as unknown as typeof fetch,
      }),
    ).rejects.toThrow(/^Model download failed:/);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("每次尝试的进度从 0 重新开始", async () => {
    const asset = await assetFor(PAYLOAD, [
      "https://a.test/m",
      "https://b.test/m",
    ]);
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(streamed(LFS_POINTER))
      .mockResolvedValueOnce(streamed(PAYLOAD));
    const progress: number[] = [];

    await downloadModel(asset, (received) => progress.push(received), {
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    // 第二次尝试的首个回调必须回到一个小于上一次累计值的数，而不是接着往上加
    const restartIndex = progress.findIndex(
      (value, index) => index > 0 && value < progress[index - 1],
    );
    expect(restartIndex).toBeGreaterThan(0);
  });

  it("全部镜像耗尽后的错误信息区分每个镜像的失败原因（HTTP 状态 vs 校验失败）", async () => {
    const asset = await assetFor(PAYLOAD, [
      "https://a.test/m",
      "https://b.test/m",
    ]);
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(new Response("nope", { status: 503 }))
      .mockResolvedValueOnce(streamed(LFS_POINTER));

    let thrown: unknown;
    try {
      await downloadModel(asset, () => {}, {
        fetchImpl: fetchImpl as unknown as typeof fetch,
      });
    } catch (error) {
      thrown = error;
    }

    expect(thrown).toBeInstanceOf(Error);
    const message = (thrown as Error).message;
    expect(message).toContain("https://a.test/m");
    expect(message).toContain("503");
    expect(message).toContain("https://b.test/m");
    expect(message).toContain("checksum mismatch");
  });

  it("全部镜像耗尽后的错误携带 cause 链", async () => {
    const asset = await assetFor(PAYLOAD, [
      "https://a.test/m",
      "https://b.test/m",
    ]);
    const fetchImpl = vi.fn(async () => streamed(LFS_POINTER));

    let thrown: unknown;
    try {
      await downloadModel(asset, () => {}, {
        fetchImpl: fetchImpl as unknown as typeof fetch,
      });
    } catch (error) {
      thrown = error;
    }

    expect(thrown).toBeInstanceOf(Error);
    const cause = (thrown as Error).cause;
    expect(Array.isArray(cause)).toBe(true);
    expect(cause as Error[]).toHaveLength(2);
    expect((cause as Error[])[0]).toBeInstanceOf(Error);
  });

  it("已 abort 的 signal 直接抛 AbortError，不发请求", async () => {
    const asset = await assetFor(PAYLOAD, ["https://a.test/m"]);
    const controller = new AbortController();
    controller.abort();
    const fetchImpl = vi.fn(async () => streamed(PAYLOAD));

    await expect(
      downloadModel(asset, () => {}, {
        signal: controller.signal,
        fetchImpl: fetchImpl as unknown as typeof fetch,
      }),
    ).rejects.toThrow(/Abort/i);
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});
