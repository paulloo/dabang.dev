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

/**
 * 逐个镜像尝试，直到拿到校验通过的字节。
 *
 * 校验失败之所以也降级而非直接失败：CDN 返回错误页、或仓库用 git-lfs 时返回 131 字节的
 * 指针文本，HTTP 状态码同样是 200，内容却不是模型。把这种情况当作「这个镜像不可用」，
 * 比让整个下载失败更贴近现实。（实测：cdn.jsdelivr.net 经 GitHub 取 opencv_zoo 即如此。）
 */
export async function downloadModel(
  asset: ModelAsset,
  onProgress: ProgressFn,
  options: DownloadOptions = {},
): Promise<ArrayBuffer> {
  const { signal, fetchImpl = fetch } = options;
  const expected = asset.sha256.toLowerCase();

  for (const url of asset.mirrors) {
    if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
    // 每个镜像自己从 0 开始报进度，否则界面会看到进度条倒退或超过 100%。
    onProgress(0, asset.sizeBytes);

    try {
      const response = await fetchImpl(url, { signal });
      if (!response.ok) continue;

      const buffer = await readBody(response, onProgress);
      if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
      if ((await sha256Hex(buffer)) !== expected) continue;

      return buffer;
    } catch (error) {
      // 用户主动取消不是「这个镜像不行」，不能吞掉去试下一个。
      if (error instanceof DOMException && error.name === "AbortError") throw error;
      continue;
    }
  }

  throw new Error("模型下载失败：所有下载源均不可用，请检查网络后重试。");
}
