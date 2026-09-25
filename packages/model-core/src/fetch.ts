import { modelCoreMessages } from "./messages";
import type { ModelAsset } from "./registry";

export type ProgressFn = (received: number, total: number | null) => void;

export type DownloadOptions = {
  signal?: AbortSignal;
  /** 注入点，仅供测试；生产走全局 fetch。 */
  fetchImpl?: typeof fetch;
};

export async function sha256Hex(buffer: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", buffer);
  return Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}

async function readBody(
  response: Response,
  onProgress: ProgressFn,
): Promise<ArrayBuffer> {
  const totalHeader = response.headers.get("Content-Length");
  const total = totalHeader ? Number(totalHeader) : null;

  if (!response.body) {
    const buffer = await response.arrayBuffer();
    onProgress(buffer.byteLength, total);
    return buffer;
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let received = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    received += value.byteLength;
    onProgress(received, total);
  }

  const bytes = new Uint8Array(received);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes.buffer;
}

/** 一个镜像的失败记录：URL + 失败原因，用于诊断信息，不参与控制流。 */
type MirrorFailure = {
  url: string;
  error: Error;
};

function toError(value: unknown): Error {
  return value instanceof Error ? value : new Error(String(value));
}

/** 把逐镜像失败记录拼成一条可读摘要，附在最终抛出的错误信息里。 */
function summarizeFailures(failures: readonly MirrorFailure[]): string {
  return failures
    .map((failure) => `${failure.url} → ${failure.error.message}`)
    .join("; ");
}

/**
 * 逐个镜像尝试，直到拿到校验通过的字节。
 *
 * 校验失败之所以也降级而非直接失败：CDN 返回错误页、或仓库用 git-lfs 时返回 131 字节的
 * 指针文本，HTTP 状态码同样是 200，内容却不是模型。把这种情况当作「这个镜像不可用」，
 * 比让整个下载失败更贴近现实。（实测：cdn.jsdelivr.net 经 GitHub 取 opencv_zoo 即如此。）
 *
 * 每个镜像的失败原因都会被记录下来（网络错误 / HTTP 状态 / 校验失败），而不是被
 * `continue` 悄悄吞掉——用户排查「镜像降级到底有没有真的发生」时，需要知道每一个
 * 镜像具体是怎么失败的，而不只是「全部失败了」。
 */
export async function downloadModel(
  asset: ModelAsset,
  onProgress: ProgressFn,
  options: DownloadOptions = {},
): Promise<ArrayBuffer> {
  const { signal, fetchImpl = fetch } = options;
  const expected = asset.sha256.toLowerCase();
  const failures: MirrorFailure[] = [];

  for (const url of asset.mirrors) {
    if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
    // 每个镜像自己从 0 开始报进度，否则界面会看到进度条倒退或超过 100%。
    onProgress(0, asset.sizeBytes);

    try {
      const response = await fetchImpl(url, { signal });
      if (!response.ok) {
        failures.push({ url, error: new Error(`HTTP ${response.status}`) });
        continue;
      }

      const buffer = await readBody(response, onProgress);
      if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
      if ((await sha256Hex(buffer)) !== expected) {
        failures.push({ url, error: new Error("checksum mismatch") });
        continue;
      }

      return buffer;
    } catch (error) {
      // 用户主动取消不是「这个镜像不行」，不能吞掉去试下一个。
      if (error instanceof DOMException && error.name === "AbortError")
        throw error;
      failures.push({ url, error: toError(error) });
      continue;
    }
  }

  // Always English: this can run inside a worker, which can't see the locale.
  // The main thread translates it with `localizeModelError`.
  throw new Error(
    `${modelCoreMessages.en.downloadFailed} (${summarizeFailures(failures)})`,
    { cause: failures.map((failure) => failure.error) },
  );
}
