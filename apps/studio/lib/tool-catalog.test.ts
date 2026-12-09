import { describe, expect, it } from "vitest";
import type { PluginManifest } from "@repo/plugin-sdk";
import { catalogMessages, shellMessages } from "./messages";
import {
  buildCatalog,
  deriveCategory,
  deriveTags,
  filterCatalog,
  getNetworkBadgeLabel,
  groupByCategory,
  localizeManifest,
  presentCategories,
} from "./tool-catalog";

function manifest(overrides: Partial<PluginManifest>): PluginManifest {
  return {
    id: "dev.dabang.test",
    name: "Test",
    version: "0.1.0",
    description: "A test tool",
    entry: "./index.tsx",
    permissions: [],
    network: false,
    inputs: [],
    outputs: [],
    capabilities: [],
    ...overrides,
  } as PluginManifest;
}

describe("deriveCategory", () => {
  it("classifies image inputs as Images", () => {
    expect(
      deriveCategory(manifest({ inputs: ["image/jpeg", "image/png"] })),
    ).toBe("Images");
  });
  it("classifies video inputs as Video", () => {
    expect(deriveCategory(manifest({ inputs: ["video/mp4"] }))).toBe("Video");
  });
  it("classifies a chat/streaming tool with no inputs as AI", () => {
    expect(
      deriveCategory(
        manifest({ inputs: [], capabilities: ["chat", "streaming"] }),
      ),
    ).toBe("AI");
  });
  it("falls back to Other when nothing matches", () => {
    expect(deriveCategory(manifest({ inputs: [], capabilities: [] }))).toBe(
      "Other",
    );
  });
});

describe("deriveTags", () => {
  it("marks batch + local-only", () => {
    expect(
      deriveTags(
        manifest({ capabilities: ["batch", "offline"], network: false }),
      ),
    ).toEqual(["Batch", "Local-only", "Offline"]);
  });
  it("marks a one-time model download for model-download-only network", () => {
    expect(deriveTags(manifest({ network: "model-download-only" }))).toEqual([
      "One-time download",
    ]);
  });

  it('optional-model-download tagged as "Optional model"', () => {
    const tags = deriveTags(
      manifest({ network: "optional-model-download" as const }),
    );
    expect(tags).toContain("Optional model");
  });

  it("optional-model-download not tagged as Local-only—it does use network", () => {
    const tags = deriveTags(
      manifest({ network: "optional-model-download" as const }),
    );
    expect(tags).not.toContain("Local-only");
  });
});

describe("getNetworkBadgeLabel", () => {
  it("returns 'Local only' for network: false", () => {
    expect(getNetworkBadgeLabel(false)).toBe("Local only");
  });
  it("returns 'One-time download' for network: 'model-download-only'", () => {
    expect(getNetworkBadgeLabel("model-download-only")).toBe(
      "One-time download",
    );
  });
  it("returns 'Local first' for network: 'optional-model-download'", () => {
    expect(getNetworkBadgeLabel("optional-model-download")).toBe("Local first");
  });
  it("returns 'Network opt-in' for network: true", () => {
    expect(getNetworkBadgeLabel(true)).toBe("Network opt-in");
  });
  it("optional-model-download badge differs from fully-networked badge", () => {
    const optionalLabel = getNetworkBadgeLabel("optional-model-download");
    const fullyNetworkedLabel = getNetworkBadgeLabel(true);
    expect(optionalLabel).not.toBe(fullyNetworkedLabel);
  });
});

describe("filterCatalog", () => {
  const catalog = buildCatalog(
    [
      manifest({
        id: "a",
        name: "Image Optimize",
        description: "Resize to WebP",
        inputs: ["image/png"],
      }),
      manifest({
        id: "b",
        name: "Video Compress",
        description: "To WebM",
        inputs: ["video/mp4"],
      }),
    ],
    { a: "/a", b: "/b" },
  );

  it("returns everything for an empty query", () => {
    expect(filterCatalog(catalog, "  ")).toHaveLength(2);
  });
  it("matches on description text", () => {
    const hit = filterCatalog(catalog, "webp");
    expect(hit).toHaveLength(1);
    expect(hit[0].manifest.name).toBe("Image Optimize");
  });
  it("matches on derived category", () => {
    expect(filterCatalog(catalog, "video")).toHaveLength(1);
  });
});

describe("localization", () => {
  const translated = manifest({
    id: "z",
    name: "Image Privacy",
    description: "Strip EXIF",
    inputs: ["image/jpeg"],
    translations: { zh: { name: "图片隐私清理", description: "清除 EXIF" } },
  });

  it("uses the zh translation when present", () => {
    expect(localizeManifest(translated, "zh")).toEqual({
      name: "图片隐私清理",
      description: "清除 EXIF",
    });
  });
  it("falls back to English when a plugin has no zh translation", () => {
    expect(localizeManifest(manifest({ name: "Plain" }), "zh").name).toBe(
      "Plain",
    );
  });
  it("keeps English for the en locale", () => {
    expect(localizeManifest(translated, "en").name).toBe("Image Privacy");
  });
  it("finds tools by Chinese name or category label regardless of UI locale", () => {
    const catalog = buildCatalog([translated], { z: "/z" });
    expect(filterCatalog(catalog, "隐私")).toHaveLength(1);
    expect(filterCatalog(catalog, "图片")).toHaveLength(1);
  });
  it("localizes the network badge", () => {
    expect(getNetworkBadgeLabel(false, "zh")).toBe("纯本地");
  });
  it("labels AI as Labs (Experimental) and uses Dabang Local branding", () => {
    expect(catalogMessages.en.categories.AI).toBe("Labs (Experimental)");
    expect(catalogMessages.zh.categories.AI).toBe("实验功能 (Labs)");
    expect(shellMessages.en.homeLabel).toBe("Dabang Local home");
    expect(shellMessages.zh.homeLabel).toBe("Dabang Local 首页");

    const aiCatalog = buildCatalog(
      [
        manifest({
          id: "ai",
          name: "Local Chat",
          inputs: [],
          capabilities: ["chat"],
        }),
      ],
      { ai: "/ai-chat" },
    );
    expect(filterCatalog(aiCatalog, "labs")).toHaveLength(1);
    expect(filterCatalog(aiCatalog, "实验功能")).toHaveLength(1);
  });
});

describe("grouping", () => {
  const catalog = buildCatalog(
    [
      manifest({ id: "a", name: "Opt", inputs: ["image/png"] }),
      manifest({ id: "b", name: "Priv", inputs: ["image/jpeg"] }),
      manifest({ id: "c", name: "Vid", inputs: ["video/mp4"] }),
      manifest({ id: "d", name: "Chat", inputs: [], capabilities: ["chat"] }),
    ],
    { a: "/a", b: "/b", c: "/c", d: "/d" },
  );

  it("lists present categories in display order (Images before Video before AI)", () => {
    expect(presentCategories(catalog)).toEqual(["Images", "Video", "AI"]);
  });
  it("groups entries under their category", () => {
    const groups = groupByCategory(catalog);
    expect(groups.map((g) => g.category)).toEqual(["Images", "Video", "AI"]);
    expect(groups[0].entries).toHaveLength(2);
  });
  it("places AI (Labs) last after Documents, Data, and Other", () => {
    const fullCatalog = buildCatalog(
      [
        manifest({
          id: "ai",
          name: "Chat",
          inputs: [],
          capabilities: ["chat"],
        }),
        manifest({ id: "other", name: "Misc", inputs: [], capabilities: [] }),
        manifest({ id: "doc", name: "PDF", inputs: ["application/pdf"] }),
        manifest({ id: "data", name: "JSON", inputs: ["application/json"] }),
        manifest({ id: "audio", name: "Audio", inputs: ["audio/mpeg"] }),
        manifest({ id: "vid", name: "Video", inputs: ["video/mp4"] }),
        manifest({ id: "img", name: "Image", inputs: ["image/png"] }),
      ],
      {
        ai: "/ai-chat",
        other: "/other",
        doc: "/pdf",
        data: "/json",
        audio: "/audio",
        vid: "/video",
        img: "/image",
      },
    );

    const expectedOrder = [
      "Images",
      "Video",
      "Audio",
      "Documents",
      "Data",
      "Other",
      "AI",
    ];
    expect(presentCategories(fullCatalog)).toEqual(expectedOrder);
    expect(groupByCategory(fullCatalog).map((g) => g.category)).toEqual(
      expectedOrder,
    );
  });
});
