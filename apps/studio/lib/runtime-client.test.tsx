// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setLocale } from "@repo/i18n";
import { EnginesPage } from "../routes/engines";
import {
  bootstrapLocalSessionToken,
  isLocalRuntimeHosted,
} from "./runtime-client";

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement | null = null;
let root: Root | null = null;

beforeEach(() => {
  setLocale("en");
});

afterEach(async () => {
  if (root) {
    await act(async () => {
      root?.unmount();
    });
  }
  container?.remove();
  container = null;
  root = null;
  document
    .querySelectorAll('meta[name="dabang-runtime"]')
    .forEach((node) => node.remove());
  window.sessionStorage.clear();
  window.history.replaceState({}, "", "/");
  vi.restoreAllMocks();
});

async function mountEngines(): Promise<HTMLDivElement> {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root?.render(<EnginesPage />);
  });
  return container;
}

describe("Studio Local Runtime detection & EnginesPage", () => {
  it("defaults to Browser Mode with zero /api/v1 calls and renders onboarding banner", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    expect(isLocalRuntimeHosted()).toBe(false);

    const view = await mountEngines();
    expect(view.textContent).toContain("bunx dabang-local serve");
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("extracts ?token= into sessionStorage, scrubs the URL, and lists detected engines in Local Mode", async () => {
    const meta = document.createElement("meta");
    meta.name = "dabang-runtime";
    meta.content = "local";
    document.head.appendChild(meta);

    window.history.replaceState({}, "", "/engines?token=secret-tok-123");
    expect(isLocalRuntimeHosted()).toBe(true);
    expect(bootstrapLocalSessionToken()).toBe("secret-tok-123");
    expect(window.location.search).toBe("");
    expect(window.sessionStorage.getItem("dabang_local_runtime_token")).toBe(
      "secret-tok-123",
    );

    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            engines: [
              {
                id: "ffmpeg",
                kind: "binary",
                available: true,
                source: "system-path",
                version: "7.1",
                installable: false,
                license: "LGPL-2.1+",
              },
              {
                id: "ollama-compat",
                kind: "service",
                available: true,
                source: "local-service",
                endpoint: "http://127.0.0.1:11434",
                models: ["qwen2.5:7b"],
                installable: false,
                license: "External Local Service",
              },
            ],
            whisperCatalog: [
              {
                id: "ggml-tiny",
                label: "Whisper Tiny (~75 MB)",
                sizeBytes: 77_000_000,
                filename: "ggml-tiny.bin",
                license: "MIT",
              },
            ],
            activeDownloads: [
              {
                engineId: "whisper-cpp",
                assetId: "ggml-tiny",
                status: "downloading",
                pct: 42,
                receivedBytes: 32_000_000,
                totalBytes: 77_000_000,
                updatedAt: Date.now(),
              },
            ],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
      )
      .mockResolvedValueOnce(new Response("", { status: 200 }));

    const view = await mountEngines();
    await act(async () => {
      await Promise.resolve();
    });

    expect(view.textContent).toContain("ffmpeg");
    expect(view.textContent).toContain("qwen2.5:7b");
    expect(view.textContent).toContain("Whisper Tiny (~75 MB)");
    expect(view.textContent).toContain("42%");
    expect(view.textContent).toContain("Cancel");
  });

  it("shows a friendly session token recovery prompt when /api/v1/engines returns 401", async () => {
    const meta = document.createElement("meta");
    meta.name = "dabang-runtime";
    meta.content = "local";
    document.head.appendChild(meta);

    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ error: "unauthorized" }), { status: 401 }),
    );

    const view = await mountEngines();
    await act(async () => {
      await Promise.resolve();
    });

    expect(view.textContent).toContain("Local Runtime session token required");
    expect(view.querySelector('input[type="password"]')).not.toBeNull();
  });
});
