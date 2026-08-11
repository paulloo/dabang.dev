import { describe, expect, it } from "vitest";
import { unzipSync } from "fflate";
import { buildZip } from "./download";

async function entriesOf(blob: Blob): Promise<Record<string, Uint8Array>> {
  return unzipSync(new Uint8Array(await blob.arrayBuffer()));
}

describe("buildZip", () => {
  it("packs every entry under its own name", async () => {
    const zip = buildZip([
      { filename: "a.webp", bytes: new Uint8Array([1, 2, 3]) },
      { filename: "b.webp", bytes: new Uint8Array([4, 5]) },
    ]);

    const unpacked = await entriesOf(zip);
    expect(Object.keys(unpacked).sort()).toEqual(["a.webp", "b.webp"]);
    expect(Array.from(unpacked["a.webp"])).toEqual([1, 2, 3]);
  });

  it("renames collisions instead of dropping entries", async () => {
    const zip = buildZip([
      { filename: "photo.webp", bytes: new Uint8Array([1]) },
      { filename: "photo.webp", bytes: new Uint8Array([2]) },
      { filename: "photo.webp", bytes: new Uint8Array([3]) },
    ]);

    const unpacked = await entriesOf(zip);
    expect(Object.keys(unpacked).sort()).toEqual([
      "photo-2.webp",
      "photo-3.webp",
      "photo.webp",
    ]);
    // Contents must follow their original name, not be shuffled by renaming.
    expect(Array.from(unpacked["photo.webp"])).toEqual([1]);
    expect(Array.from(unpacked["photo-2.webp"])).toEqual([2]);
    expect(Array.from(unpacked["photo-3.webp"])).toEqual([3]);
  });

  it("produces a zip mime type", () => {
    expect(buildZip([{ filename: "a", bytes: new Uint8Array([1]) }]).type).toBe(
      "application/zip",
    );
  });

  it("handles an empty entry list", async () => {
    expect(Object.keys(await entriesOf(buildZip([])))).toEqual([]);
  });
});
