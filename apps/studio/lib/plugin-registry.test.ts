import { describe, expect, it } from "vitest";
import { buildRegistry } from "./plugin-registry";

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
