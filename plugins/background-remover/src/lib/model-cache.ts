export type CacheStatus = "checking" | "cached" | "missing" | "unknown";

const CACHE_NAME = "dabang-models-v1";
const CHECKSUM_ERROR = "模型文件校验失败，请重试下载。";

export async function getCacheStatus(url: string): Promise<CacheStatus> {
  try {
    return (await (await caches.open(CACHE_NAME)).match(url))
      ? "cached"
      : "missing";
  } catch {
    return "unknown";
  }
}

async function sha256(buffer: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", buffer);
  return Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}

export async function fetchModel(
  url: string,
  expectedSha256: string,
  onProgress: (received: number, total: number | null) => void,
  signal?: AbortSignal,
): Promise<ArrayBuffer> {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(url);
  if (cached) return cached.arrayBuffer();

  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error("模型下载失败，请检查网络后重试。");
  const totalHeader = response.headers.get("Content-Length");
  const total = totalHeader ? Number(totalHeader) : null;
  let buffer: ArrayBuffer;
  if (!response.body) {
    buffer = await response.arrayBuffer();
    onProgress(buffer.byteLength, total);
  } else {
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let received = 0;
    while (true) {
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
    buffer = bytes.buffer;
  }
  if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
  if ((await sha256(buffer)) !== expectedSha256.toLowerCase()) {
    throw new Error(CHECKSUM_ERROR);
  }
  await cache.put(url, new Response(buffer));
  return buffer;
}

export async function clearModelCache(url: string): Promise<void> {
  await (await caches.open(CACHE_NAME)).delete(url);
}
