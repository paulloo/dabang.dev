import { describe, expect, it } from "vitest";
import { z } from "zod";
import { capabilityRegistry } from "../registry";
import { runFile } from "../runner";
import { fakeCodecs, fakeResources } from "../test-support/fakes";
import { validateWorkflow } from "../workflow";
import { WORKFLOW_TEMPLATES, findTemplate } from "./index";

const file = { name: "p.jpg", mime: "image/jpeg", data: new Uint8Array(4) };

const expected: Record<string, [number, number, string]> = {
  "amazon-main": [2000, 2000, "image/jpeg"],
  "tiktok-shop": [1200, 1200, "image/jpeg"],
  "shopify-product": [2048, 2048, "image/jpeg"],
  "xiaohongshu-note": [1080, 1440, "image/jpeg"],
  "youtube-thumbnail": [1280, 720, "image/jpeg"],
};

describe("built-in templates", () => {
  it("contains all 5 templates with unique ids and slugs", () => {
    expect(WORKFLOW_TEMPLATES).toHaveLength(5);
    expect(new Set(WORKFLOW_TEMPLATES.map((t) => t.id)).size).toBe(
      WORKFLOW_TEMPLATES.length,
    );
    expect(new Set(WORKFLOW_TEMPLATES.map((t) => t.slug)).size).toBe(
      WORKFLOW_TEMPLATES.length,
    );
  });

  it("matches each workflow id and name to its template metadata", () => {
    for (const template of WORKFLOW_TEMPLATES) {
      expect(template.workflow.id).toBe(template.id);
      expect(template.workflow.name).toBe(template.name.en);
    }
  });

  it.each(WORKFLOW_TEMPLATES.map((t) => [t.id, t] as const))(
    "%s validates, exports capability JSON Schemas, and yields the documented size",
    async (id, template) => {
      const result = validateWorkflow(template.workflow, capabilityRegistry);
      expect(result.ok).toBe(true);
      if (!result.ok) return;

      for (const step of result.steps) {
        expect(() =>
          z.toJSONSchema(step.capability.optionsSchema),
        ).not.toThrow();
      }

      const out = await runFile(result.steps, file, {
        signal: new AbortController().signal,
        resources: fakeResources({
          codecs: fakeCodecs({ decodeTo: [4000, 3000] }),
        }),
      });
      const [w, h, mime] = expected[id]!;
      expect([out.width, out.height, out.mime]).toEqual([w, h, mime]);
      expect(out.upscaleSkipped).toBe(false);
    },
  );

  it("YouTube lowers quality to stay under 2 MB", async () => {
    const template = findTemplate("youtube-thumbnail")!;
    const result = validateWorkflow(template.workflow, capabilityRegistry);
    if (!result.ok) throw new Error("invalid");
    const codecs = fakeCodecs({ bytesAtFull: 2_400_000 });
    const out = await runFile(result.steps, file, {
      signal: new AbortController().signal,
      resources: fakeResources({ codecs }),
    });
    expect(out.bytes.byteLength).toBeLessThanOrEqual(2_000_000);
    expect(codecs.encodeCalls.at(-1)?.quality).toBeLessThan(0.9);
  });

  it("TikTok Shop lowers quality to stay under 5 MB", async () => {
    const template = findTemplate("tiktok-shop")!;
    const result = validateWorkflow(template.workflow, capabilityRegistry);
    if (!result.ok) throw new Error("invalid");
    const codecs = fakeCodecs({ bytesAtFull: 6_000_000 });
    const out = await runFile(result.steps, file, {
      signal: new AbortController().signal,
      resources: fakeResources({ codecs }),
    });
    expect(out.bytes.byteLength).toBeLessThanOrEqual(5_000_000);
    expect(codecs.encodeCalls.at(-1)?.quality).toBeLessThan(0.9);
  });

  it("never upscales tiny sources", async () => {
    const template = findTemplate("amazon-main")!;
    const result = validateWorkflow(template.workflow, capabilityRegistry);
    if (!result.ok) throw new Error("invalid");
    const out = await runFile(result.steps, file, {
      signal: new AbortController().signal,
      resources: fakeResources({
        codecs: fakeCodecs({ decodeTo: [300, 300] }),
      }),
    });
    expect(out.upscaleSkipped).toBe(true);
    expect(out.width).toBeLessThan(2000);
  });

  it("findTemplate returns null for unknown ids", () => {
    expect(findTemplate("nope")).toBeNull();
  });
});
