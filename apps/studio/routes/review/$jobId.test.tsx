// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { setLocale } from "@repo/i18n";
import type { JobReviewManifest } from "../../lib/runtime-client";
import { JobReviewView } from "./$jobId";

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement | null = null;
let root: Root | null = null;

beforeEach(() => {
  setLocale("en");
});

afterEach(() => {
  if (root && container) act(() => root?.unmount());
  container?.remove();
  container = null;
  root = null;
});

async function flush() {
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
}

describe("Studio /review/$jobId interactive review surface", () => {
  it("renders subtitle editor, saves edits, and triggers partial mux rerun", async () => {
    const calls: { url: string; method: string; body?: string }[] = [];
    const manifest: JobReviewManifest = {
      version: 1,
      jobId: "job_sub1",
      createdAt: "2026-12-10T00:00:00.000Z",
      updatedAt: "2026-12-10T00:00:01.000Z",
      status: "done",
      rootId: "default",
      outputDirRel: "dabang-output/job_sub1",
      targetType: "recipe",
      targetId: "video-subtitles-translate-burn",
      recipeSnapshot: {
        id: "video-subtitles-translate-burn",
        version: 2,
        name: "Video Subtitles + Local Translate + Mux",
        params: {
          muxMode: { type: "string", enum: ["soft", "burn"], default: "soft" },
        },
        steps: [
          { id: "extract", uses: "ffmpeg.extract-audio" },
          { id: "translate", uses: "llm.translate-subtitles" },
          { id: "mux", uses: "ffmpeg.mux-subtitles" },
        ],
      },
      params: { muxMode: "soft" },
      items: [
        {
          itemId: "item_1",
          inputRelPath: "demo.mp4",
          inputName: "demo.mp4",
          inputMime: "video/mp4",
          inputSize: 2048,
          status: "done",
          durationMs: 1200,
          steps: [],
          outputs: [
            {
              name: "demo.translated.srt",
              relPath: "dabang-output/job_sub1/demo.translated.srt",
              mime: "application/x-subrip",
              kind: "subtitles",
              size: 120,
              role: "review-primary",
              fromStepId: "translate",
            },
          ],
        },
      ],
    };

    const mockFetch = (async (
      input: string | URL | Request,
      init?: RequestInit,
    ) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      calls.push({
        url,
        method,
        body: typeof init?.body === "string" ? init.body : undefined,
      });
      if (url.endsWith("/review")) {
        return new Response(JSON.stringify({ manifest }), { status: 200 });
      }
      if (url.includes("/artifact?") && method === "GET") {
        return new Response("1\n00:00:00,000 --> 00:00:01,000\nHello\n", {
          status: 200,
        });
      }
      if (url.includes("/artifact") && method === "PUT") {
        return new Response(
          JSON.stringify({
            ok: true,
            relPath: manifest.items[0]!.outputs[0]!.relPath,
            size: 128,
          }),
          { status: 200 },
        );
      }
      if (url.includes("/rerun") && method === "POST") {
        return new Response(
          JSON.stringify({ ok: true, item: manifest.items[0] }),
          { status: 200 },
        );
      }
      return new Response("not found", { status: 404 });
    }) as typeof fetch;

    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => {
      root?.render(
        <JobReviewView
          jobId="job_sub1"
          fetchImpl={mockFetch}
          forceLocalHosted={true}
        />,
      );
    });
    await flush();
    await flush();

    const textarea = container.querySelector("textarea");
    expect(textarea?.value).toContain("Hello");

    const remuxBtn = Array.from(container.querySelectorAll("button")).find(
      (b) => b.textContent?.includes("Save & Re-mux Video"),
    );
    expect(remuxBtn).toBeDefined();

    await act(async () => {
      remuxBtn?.click();
      await new Promise((r) => setTimeout(r, 0));
    });

    expect(
      calls.some((c) => c.method === "PUT" && c.url.includes("/artifact")),
    ).toBe(true);
    expect(
      calls.some(
        (c) =>
          c.method === "POST" &&
          c.url.includes("/rerun") &&
          c.body?.includes('"fromStepId":"mux"'),
      ),
    ).toBe(true);
  });

  it("renders before/after image review slider for image outputs", async () => {
    const manifest: JobReviewManifest = {
      version: 1,
      jobId: "job_img1",
      createdAt: "2026-12-10T00:00:00.000Z",
      updatedAt: "2026-12-10T00:00:01.000Z",
      status: "done",
      rootId: "default",
      outputDirRel: "dabang-output/job_img1",
      targetType: "capability",
      targetId: "image.optimize-wasm",
      items: [
        {
          itemId: "item_1",
          inputRelPath: "hero.png",
          inputName: "hero.png",
          inputMime: "image/png",
          inputSize: 100000,
          status: "done",
          durationMs: 220,
          steps: [],
          outputs: [
            {
              name: "hero.webp",
              relPath: "dabang-output/job_img1/hero.webp",
              mime: "image/webp",
              kind: "file-ref",
              size: 25000,
              role: "review-primary",
            },
          ],
        },
      ],
    };

    const mockFetch = (async () =>
      new Response(JSON.stringify({ manifest }), {
        status: 200,
      })) as typeof fetch;

    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => {
      root?.render(
        <JobReviewView
          jobId="job_img1"
          fetchImpl={mockFetch}
          forceLocalHosted={true}
        />,
      );
    });
    await flush();

    expect(container.textContent).toContain("-75%");
    expect(container.querySelector('input[type="range"]')).not.toBeNull();
  });
});
