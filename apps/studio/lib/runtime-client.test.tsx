// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setLocale } from "@repo/i18n";
import { findAnyTemplate } from "@repo/workflow-core";
import {
  bootstrapLocalSessionToken,
  isLocalRuntimeHosted,
} from "./runtime-client";

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (opts: unknown) => opts,
  Link: ({
    to,
    className,
    children,
  }: {
    to: string;
    className?: string;
    children: unknown;
  }) => (
    <a href={to} className={className}>
      {children as string}
    </a>
  ),
}));

const { NativeWorkflowRunner } =
  await import("../components/local-runtime/NativeWorkflowRunner");
const { EnginesPage } = await import("../routes/engines");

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
  window.localStorage.clear();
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
    expect(view.textContent).toContain("npx dabang serve");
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
    expect(window.localStorage.getItem("dabang_local_runtime_token")).toBe(
      "secret-tok-123",
    );
    // Simulates opening a new tab on 127.0.0.1 where sessionStorage starts empty.
    window.sessionStorage.clear();
    expect(bootstrapLocalSessionToken()).toBe("secret-tok-123");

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

  it("renders Whisper & Ollama model dropdowns, muxMode selector, and inline SRT preview in NativeWorkflowRunner", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation((async (
      input: string | URL,
    ) => {
      const url = String(input);
      if (url === "/api/v1/engines") {
        return new Response(
          JSON.stringify({
            engines: [
              {
                id: "ffmpeg",
                kind: "binary",
                available: true,
                source: "system-path",
                installable: false,
                license: "LGPL-2.1+",
              },
              {
                id: "whisper-cpp",
                kind: "binary",
                available: true,
                source: "managed-cache",
                models: ["ggml-small", "ggml-tiny"],
                installable: true,
                license: "MIT",
              },
              {
                id: "ollama-compat",
                kind: "service",
                available: true,
                source: "local-service",
                endpoint: "http://127.0.0.1:11434",
                models: ["qwen2.5:7b", "gemma3:1b-it-qat"],
                installable: false,
                license: "External Local Service",
              },
            ],
            whisperCatalog: [],
            activeDownloads: [],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      if (url.startsWith("/api/v1/workspace/files")) {
        return new Response(
          JSON.stringify({
            rootId: "default",
            subdir: "",
            roots: [{ id: "default", label: "videos" }],
            files: [
              {
                rootId: "default",
                relPath: "demo.mp4",
                name: "demo.mp4",
                isDirectory: false,
                mime: "video/mp4",
                size: 1024 * 1024,
                mtimeMs: Date.now(),
              },
            ],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      if (url === "/api/v1/jobs") {
        return new Response(JSON.stringify({ jobId: "job_test1" }), {
          status: 202,
          headers: { "content-type": "application/json" },
        });
      }
      if (url === "/api/v1/jobs/job_test1/events") {
        const sse = [
          'event: item-done\ndata: {"type":"item-done","index":0,"outputs":[{"name":"demo.translated.srt","mime":"application/x-subrip","relPath":"dabang-output/job_test1/demo.translated.srt","size":48}]}\n\n',
          'event: job-done\ndata: {"type":"job-done","cancelled":false}\n\n',
        ].join("");
        return new Response(sse, {
          status: 200,
          headers: { "content-type": "text/event-stream" },
        });
      }
      if (url.startsWith("/api/v1/workspace/download")) {
        return new Response("1\n00:00:00,000 --> 00:00:02,000\nHello\n你好\n", {
          status: 200,
        });
      }
      return new Response(null, { status: 404 });
    }) as unknown as typeof fetch);

    const template = findAnyTemplate("video-subtitles-translate")!;
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => {
      root?.render(<NativeWorkflowRunner template={template} />);
    });
    await act(async () => {
      await Promise.resolve();
    });

    const whisperSelect = container.querySelector<HTMLSelectElement>(
      'select[aria-label="Whisper model"]',
    );
    const llmSelect = container.querySelector<HTMLSelectElement>(
      'select[aria-label="Local LLM model"]',
    );
    const muxSelect = container.querySelector<HTMLSelectElement>(
      'select[aria-label="Video output"]',
    );
    expect(whisperSelect?.options.length).toBe(2);
    expect(llmSelect?.options.length).toBe(2);
    expect(muxSelect?.options.length).toBe(3);

    // Select demo.mp4 and run job
    const checkbox = container.querySelector<HTMLInputElement>(
      'input[type="checkbox"][checked=""], input[type="checkbox"]:not([checked])',
    );
    const fileCheckbox = Array.from(
      container.querySelectorAll<HTMLInputElement>('input[type="checkbox"]'),
    ).find((el) => el.closest("li") !== null)!;
    expect(checkbox).toBeDefined();
    await act(async () => {
      fileCheckbox.click();
    });

    const runBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Run locally"),
    )!;
    await act(async () => {
      runBtn.click();
    });
    await act(async () => {
      await Promise.resolve();
    });

    const previewBtn = Array.from(container.querySelectorAll("button")).find(
      (b) => b.textContent === "Preview",
    )!;
    await act(async () => {
      previewBtn.click();
    });
    await act(async () => {
      await Promise.resolve();
    });

    expect(container.textContent).toContain("Hello\n你好");
    expect(fetchMock).toHaveBeenCalled();
  });
});
