import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";

const SW_SOURCE = readFileSync(
  resolve(import.meta.dirname, "../public/sw.js"),
  "utf8",
);

interface MockCacheStore {
  match: (req: Request | string) => Promise<Response | undefined>;
  put: (req: Request | string, res: Response) => Promise<void>;
  addAll: (urls: string[]) => Promise<void>;
  keys: () => Promise<Request[]>;
  delete: (req: Request | string) => Promise<boolean>;
  entries: Map<string, Response>;
}

function createSwHarness(
  initialCaches: Record<string, Record<string, Response>> = {},
) {
  const stores = new Map<string, MockCacheStore>();

  function getOrCreateStore(name: string): MockCacheStore {
    let store = stores.get(name);
    if (!store) {
      const entries = new Map<string, Response>(
        Object.entries(initialCaches[name] ?? {}),
      );
      store = {
        entries,
        async match(req) {
          const key = typeof req === "string" ? req : new URL(req.url).pathname;
          const hit =
            entries.get(key) ??
            entries.get(typeof req === "string" ? req : req.url);
          return hit?.clone();
        },
        async put(req, res) {
          const key = typeof req === "string" ? req : new URL(req.url).pathname;
          entries.set(key, res);
        },
        async addAll(urls) {
          for (const url of urls) {
            entries.set(url, new Response(`cached:${url}`, { status: 200 }));
          }
        },
        async keys() {
          return [...entries.keys()].map(
            (key) => new Request(new URL(key, "https://app.dabang.dev")),
          );
        },
        async delete(req) {
          const key = typeof req === "string" ? req : new URL(req.url).pathname;
          return entries.delete(key);
        },
      };
      stores.set(name, store);
    }
    return store;
  }

  for (const name of Object.keys(initialCaches)) {
    getOrCreateStore(name);
  }

  const listeners = new Map<string, (event: unknown) => void>();
  const skipWaiting = vi.fn(async () => {});
  const claim = vi.fn(async () => {});
  const fetchMock = vi.fn<typeof fetch>();

  const selfMock = {
    location: { origin: "https://app.dabang.dev" },
    skipWaiting,
    clients: { claim },
    addEventListener(type: string, cb: (event: unknown) => void) {
      listeners.set(type, cb);
    },
  };

  const cachesMock = {
    open: vi.fn(async (name: string) => getOrCreateStore(name)),
    keys: vi.fn(async () => [...stores.keys()]),
    delete: vi.fn(async (name: string) => stores.delete(name)),
  };

  const factory = new Function(
    "self",
    "caches",
    "fetch",
    "URL",
    "Response",
    SW_SOURCE,
  );
  factory(selfMock, cachesMock, fetchMock, URL, Response);

  async function dispatchLifecycle(type: "install" | "activate") {
    let pending: Promise<unknown> | undefined;
    const listener = listeners.get(type);
    expect(listener).toBeDefined();
    listener!({
      waitUntil(promise: Promise<unknown>) {
        pending = promise;
      },
    });
    await pending;
  }

  function dispatchFetch(request: {
    url: string;
    method?: string;
    mode?: RequestMode;
  }): Promise<Response> | undefined {
    let responsePromise: Promise<Response> | undefined;
    const listener = listeners.get("fetch");
    expect(listener).toBeDefined();
    listener!({
      request: {
        url: request.url,
        method: request.method ?? "GET",
        mode: request.mode ?? "cors",
      },
      respondWith(promise: Promise<Response>) {
        responsePromise = promise;
      },
    });
    return responsePromise;
  }

  return {
    stores,
    skipWaiting,
    claim,
    fetchMock,
    cachesMock,
    dispatchLifecycle,
    dispatchFetch,
  };
}

describe("public/sw.js", () => {
  it("precaches shell assets on install and calls skipWaiting", async () => {
    const sw = createSwHarness();
    await sw.dispatchLifecycle("install");

    expect(sw.skipWaiting).toHaveBeenCalledOnce();
    const swCache = sw.stores.get("dabang-local-sw-v2");
    expect(swCache).toBeDefined();
    expect([...swCache!.entries.keys()]).toEqual([
      "/",
      "/index.html",
      "/site.manifest",
      "/favicon.svg",
    ]);
  });

  it("purges outdated SW caches on activate without deleting model caches", async () => {
    const sw = createSwHarness({
      "dabang-local-sw-v1": { "/": new Response("old") },
      "dabang-local-sw-v2": { "/": new Response("current") },
      "dabang-models-v1": { "model.onnx": new Response("weights") },
    });

    await sw.dispatchLifecycle("activate");

    expect(sw.stores.has("dabang-local-sw-v1")).toBe(false);
    expect(sw.stores.has("dabang-local-sw-v2")).toBe(true);
    expect(sw.stores.has("dabang-models-v1")).toBe(true);
    expect(sw.claim).toHaveBeenCalledOnce();
  });

  it("does not intercept non-GET, /api/*, /e, or cross-origin requests", () => {
    const sw = createSwHarness();

    expect(
      sw.dispatchFetch({ url: "https://app.dabang.dev/e", method: "POST" }),
    ).toBeUndefined();
    expect(
      sw.dispatchFetch({ url: "https://app.dabang.dev/e", method: "GET" }),
    ).toBeUndefined();
    expect(
      sw.dispatchFetch({ url: "https://app.dabang.dev/api/health" }),
    ).toBeUndefined();
    expect(
      sw.dispatchFetch({
        url: "https://huggingface.co/Xenova/model/resolve/main/model.onnx",
      }),
    ).toBeUndefined();
  });

  it("uses cache-first for /_studio/assets/* and caches 200 responses", async () => {
    const sw = createSwHarness();
    const assetUrl = "https://app.dabang.dev/_studio/assets/app-abc12345.js";
    sw.fetchMock.mockResolvedValueOnce(
      new Response("console.log('bundle')", { status: 200 }),
    );

    const first = await sw.dispatchFetch({ url: assetUrl });
    expect(first).toBeDefined();
    expect(await first!.text()).toBe("console.log('bundle')");
    expect(sw.fetchMock).toHaveBeenCalledTimes(1);

    const second = await sw.dispatchFetch({ url: assetUrl });
    expect(await second!.text()).toBe("console.log('bundle')");
    expect(sw.fetchMock).toHaveBeenCalledTimes(1);
  });

  it("uses network-first for navigation and falls back to cached / when offline", async () => {
    const sw = createSwHarness({
      "dabang-local-sw-v2": {
        "/": new Response("<!doctype html><html>cached-shell</html>", {
          status: 200,
        }),
      },
    });

    sw.fetchMock.mockRejectedValueOnce(new TypeError("Failed to fetch"));

    const offlineResponse = await sw.dispatchFetch({
      url: "https://app.dabang.dev/image-optimize",
      mode: "navigate",
    });

    expect(offlineResponse).toBeDefined();
    expect(offlineResponse!.status).toBe(200);
    expect(await offlineResponse!.text()).toContain("cached-shell");
  });
});
