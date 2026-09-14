import { describe, expect, it } from "vitest";
import { parsePluginManifest } from "./manifest";

const validManifest = {
  id: "dev.dabang.test.plugin",
  name: "Test Plugin",
  version: "0.1.0",
  description: "A plugin used only in tests.",
  entry: "./src/index.ts",
  permissions: [] as const,
  network: false,
  inputs: [] as const,
  outputs: [] as const,
  capabilities: [] as const,
};

describe("parsePluginManifest", () => {
  it("accepts a well-formed manifest", () => {
    const manifest = parsePluginManifest(validManifest);
    expect(manifest.id).toBe("dev.dabang.test.plugin");
  });

  it("accepts network as a model-download-only string", () => {
    const manifest = parsePluginManifest({
      ...validManifest,
      network: "model-download-only",
    });
    expect(manifest.network).toBe("model-download-only");
  });

  it("rejects a manifest missing a required field", () => {
    // 用 filter 而不是解构丢弃 `id`：解构会留下一个谁都不读的绑定，eslint 的
    // no-unused-vars 会（正当地）报出来。
    const withoutId = Object.fromEntries(
      Object.entries(validManifest).filter(([key]) => key !== "id"),
    );
    expect(() => parsePluginManifest(withoutId)).toThrow();
  });

  it("rejects an unknown permission value", () => {
    expect(() =>
      parsePluginManifest({ ...validManifest, permissions: ["file:delete"] }),
    ).toThrow();
  });

  it("accepts optional-model-download network state", () => {
    const manifest = parsePluginManifest({
      ...validManifest,
      network: "optional-model-download",
    });
    expect(manifest.network).toBe("optional-model-download");
  });

  it("still rejects unknown network states", () => {
    expect(() =>
      parsePluginManifest({ ...validManifest, network: "sometimes" }),
    ).toThrow();
  });
});
