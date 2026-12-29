import path from "node:path";
import { describe, expect, it } from "vitest";
import { compileDeclarativeOptionsSchema } from "./manifest-schema";
import { loadDeclarativeAdapters } from "./loader";

describe("builtin adapter manifests", () => {
  it("load cleanly and enforce option constraints", async () => {
    const builtinDir = path.resolve(__dirname, "../../adapters");
    const loaded = await loadDeclarativeAdapters({
      builtinDir,
      workspaceDirs: [],
      userHomeDir: path.join(builtinDir, "__no_home__"),
    });
    expect(loaded.errors).toEqual([]);
    const caps = new Map(
      loaded.adapters.flatMap((a) =>
        a.manifest.capabilities.map((c) => [c.id, c] as const),
      ),
    );
    const watermark = compileDeclarativeOptionsSchema(
      caps.get("imagemagick.watermark-text")!.optionsSchema,
    );
    expect(watermark.safeParse({}).success).toBe(true);
    expect(watermark.safeParse({ text: "@/etc/passwd" }).success).toBe(false);
    expect(watermark.safeParse({ fill: "red; rm -rf" }).success).toBe(false);

    const pages = compileDeclarativeOptionsSchema(
      caps.get("qpdf.extract-pages")!.optionsSchema,
    );
    expect(pages.safeParse({ pages: "1-3,5" }).success).toBe(true);
    expect(pages.safeParse({ pages: "@resp" }).success).toBe(false);

    const pandoc = loaded.adapters.find((a) => a.manifest.id === "pandoc")!;
    const toMd = pandoc.manifest.capabilities[0] as {
      exec: { argv: string[] };
    };
    expect(toMd.exec.argv).toContain("--sandbox");
  });
});
