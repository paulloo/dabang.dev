import { beforeEach, describe, expect, it, vi } from "vitest";
import { clearModelCache, fetchModel, getCacheStatus } from "./model-cache";

const values = new Map<string, Response>();
const cache = {
  match: vi.fn(async (url: string) => values.get(url)?.clone()),
  put: vi.fn(async (url: string, response: Response) => {
    values.set(url, response.clone());
  }),
  delete: vi.fn(async (url: string) => values.delete(url)),
};

async function digest(bytes: Uint8Array): Promise<string> {
  const value = await crypto.subtle.digest("SHA-256", Uint8Array.from(bytes));
  return Array.from(new Uint8Array(value), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}

beforeEach(() => {
  values.clear();
  vi.clearAllMocks();
  vi.stubGlobal("caches", { open: vi.fn().mockResolvedValue(cache) });
});

describe("model cache", () => {
  it("reports, reads and clears cached models", async () => {
    expect(await getCacheStatus("model")).toBe("missing");
    values.set("model", new Response(new Uint8Array([1])));
    expect(await getCacheStatus("model")).toBe("cached");
    expect(
      new Uint8Array(await fetchModel("model", "unused", vi.fn())),
    ).toEqual(new Uint8Array([1]));
    await clearModelCache("model");
    expect(values.has("model")).toBe(false);
  });
  it("streams progress and caches only a valid download", async () => {
    const bytes = new Uint8Array([1, 2, 3, 4]);
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          new ReadableStream({
            start(controller) {
              controller.enqueue(bytes.slice(0, 2));
              controller.enqueue(bytes.slice(2));
              controller.close();
            },
          }),
          { headers: { "Content-Length": "4" } },
        ),
      ),
    );
    const progress = vi.fn();
    expect(
      new Uint8Array(await fetchModel("model", await digest(bytes), progress)),
    ).toEqual(bytes);
    expect(progress.mock.calls).toEqual([
      [2, 4],
      [4, 4],
    ]);
    expect(cache.put).toHaveBeenCalledOnce();
  });
  it("rejects checksum mismatches without caching", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response(new Uint8Array([1]))),
    );
    await expect(fetchModel("model", "bad", vi.fn())).rejects.toThrow(
      "模型文件校验失败",
    );
    expect(cache.put).not.toHaveBeenCalled();
  });
  it("does not cache aborted downloads", async () => {
    const controller = new AbortController();
    controller.abort();
    vi.stubGlobal(
      "fetch",
      vi.fn().mockRejectedValue(new DOMException("Aborted", "AbortError")),
    );
    await expect(
      fetchModel("model", "unused", vi.fn(), controller.signal),
    ).rejects.toMatchObject({ name: "AbortError" });
    expect(cache.put).not.toHaveBeenCalled();
  });
});
