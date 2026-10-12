import { z } from "zod";
import type { TokenFetcher } from "./tiktok";

export class IntegrationError extends Error {
  constructor(
    public readonly reason: string,
    public readonly httpStatus?: number,
    public readonly businessCode?: number,
  ) {
    super(reason);
  }
}
export async function readBounded(
  stream: ReadableStream<Uint8Array> | null,
  limit: number,
): Promise<Uint8Array<ArrayBuffer>> {
  if (!stream) return new Uint8Array();
  const reader = stream.getReader();
  let timedOut = false;
  const timeout = setTimeout(() => {
    timedOut = true;
    void reader.cancel().catch(() => {});
  }, 15000);
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > limit) {
        await reader.cancel();
        throw new IntegrationError("payload_too_large");
      }
      chunks.push(value);
    }
    if (timedOut) throw new IntegrationError("body_timeout");
  } finally {
    clearTimeout(timeout);
    reader.releaseLock();
  }
  const result = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    result.set(chunk, offset);
    offset += chunk.length;
  }
  return result;
}
export async function requestJson(
  url: URL,
  init: RequestInit,
  fetcher: TokenFetcher = fetch,
): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const response = await fetcher(url, {
      ...init,
      redirect: "manual",
      signal: controller.signal,
    });
    if (response.status >= 300 && response.status < 400) {
      await response.body?.cancel();
      throw new IntegrationError("upstream_redirect", response.status);
    }
    const raw = await readBounded(response.body, 1048576);
    let body: unknown;
    try {
      body = JSON.parse(new TextDecoder().decode(raw));
    } catch {
      throw new IntegrationError(
        response.ok ? "invalid_response" : "upstream_http",
        response.status,
      );
    }
    const envelope = z
      .object({ code: z.number().int().safe() })
      .safeParse(body);
    const code =
      envelope.success &&
      envelope.data.code >= 0 &&
      envelope.data.code <= 999999999
        ? envelope.data.code
        : undefined;
    if (!response.ok)
      throw new IntegrationError("upstream_http", response.status, code);
    if (!envelope.success)
      throw new IntegrationError("invalid_response", response.status);
    if (envelope.data.code !== 0)
      throw new IntegrationError("upstream_rejected", response.status, code);
    return body;
  } catch (error) {
    if (controller.signal.aborted)
      throw new IntegrationError("upstream_timeout");
    if (error instanceof IntegrationError) throw error;
    throw new IntegrationError("upstream_network");
  } finally {
    clearTimeout(timer);
  }
}
export const idSchema = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/);
