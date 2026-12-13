import { describe, expect, it } from "vitest";
import {
  buildRegistry,
  describeNetwork,
  pluginRegistry,
  pluginRoutes,
} from "./plugin-registry";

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

describe("image-convert registration", () => {
  it("注册了 image-convert manifest", () => {
    const manifest = pluginRegistry.find(
      (entry) => entry.id === "dev.dabang.image.convert",
    );
    expect(manifest).toBeDefined();
  });

  it("image-convert 路由可达", () => {
    expect(pluginRoutes["dev.dabang.image.convert"]).toBe("/image-convert");
  });

  it("image-convert 全程不联网", () => {
    const manifest = pluginRegistry.find(
      (entry) => entry.id === "dev.dabang.image.convert",
    );
    expect(manifest?.network).toBe(false);
  });
});

describe("image-resize registration", () => {
  it("注册了 image-resize manifest", () => {
    const manifest = pluginRegistry.find(
      (entry) => entry.id === "dev.dabang.image.resize",
    );
    expect(manifest).toBeDefined();
  });

  it("image-resize 路由可达", () => {
    expect(pluginRoutes["dev.dabang.image.resize"]).toBe("/image-resize");
  });

  it("image-resize 全程不联网", () => {
    const manifest = pluginRegistry.find(
      (entry) => entry.id === "dev.dabang.image.resize",
    );
    expect(manifest?.network).toBe(false);
  });
});

describe("image-watermark registration", () => {
  // Split into three assertions (manifest present / route mapped / network
  // flag) rather than one test with several expects, so a broken route
  // mapping fails distinguishably from a missing manifest entry or a wrong
  // network flag instead of the first failing assertion masking the rest.
  it("注册了 image-watermark manifest", () => {
    const manifest = pluginRegistry.find(
      (entry) => entry.id === "dev.dabang.image.watermark",
    );
    expect(manifest).toBeDefined();
  });

  it("image-watermark 路由可达", () => {
    expect(pluginRoutes["dev.dabang.image.watermark"]).toBe("/image-watermark");
  });

  it("image-watermark 全程不联网", () => {
    const manifest = pluginRegistry.find(
      (entry) => entry.id === "dev.dabang.image.watermark",
    );
    expect(manifest?.network).toBe(false);
  });
});

describe("image-mosaic registration", () => {
  // Same split-assertion shape as the image-watermark suite above: each of
  // registration / route mapping / network flag gets its own `it`, so a
  // regression in one is never masked by the assertion above it failing
  // first in a combined test.
  it("注册了 image-mosaic manifest", () => {
    const manifest = pluginRegistry.find(
      (entry) => entry.id === "dev.dabang.image.mosaic",
    );
    expect(manifest).toBeDefined();
  });

  it("image-mosaic 路由可达", () => {
    expect(pluginRoutes["dev.dabang.image.mosaic"]).toBe("/image-mosaic");
  });

  it("image-mosaic 声明为可选模型下载", () => {
    const manifest = pluginRegistry.find(
      (entry) => entry.id === "dev.dabang.image.mosaic",
    );
    expect(manifest?.network).toBe("optional-model-download");
  });
});

describe("ai-chat sunset (ADR-004 / OQ-004)", () => {
  it("excludes dev.dabang.ai.chat from the default Studio plugin registry", () => {
    expect(
      pluginRegistry.find((entry) => entry.id === "dev.dabang.ai.chat"),
    ).toBeUndefined();
    expect(pluginRoutes["dev.dabang.ai.chat"]).toBeUndefined();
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
