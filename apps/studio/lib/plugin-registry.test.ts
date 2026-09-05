import { describe, expect, it } from "vitest";
import { buildRegistry, describeNetwork } from "./plugin-registry";

function manifest(id: string) {
  return {
    id,
    name: "Fixture Plugin",
    version: "0.1.0",
    description: "Used only in tests.",
    entry: "./index.ts",
    permissions: [] as const,
    network: false,
    inputs: [] as const,
    outputs: [] as const,
    capabilities: [] as const,
  };
}

describe("buildRegistry", () => {
  it("returns a validated manifest per entry", () => {
    const registry = buildRegistry([manifest("a"), manifest("b")]);
    expect(registry.map((entry) => entry.id)).toEqual(["a", "b"]);
  });

  it("throws on a duplicate manifest id", () => {
    expect(() => buildRegistry([manifest("a"), manifest("a")])).toThrow(
      /Duplicate plugin manifest id: a/,
    );
  });
});

describe("describeNetwork", () => {
  it("returns distinct copy for optional-model-download vs other states", () => {
    const descriptions = [
      describeNetwork(false),
      describeNetwork(true),
      describeNetwork("model-download-only"),
      describeNetwork("optional-model-download"),
    ];
    const unique = new Set(descriptions);
    expect(unique.size).toBe(4);
  });
});
