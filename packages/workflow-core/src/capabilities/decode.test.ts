import { describe, expect, it } from "vitest";
import { z } from "zod";
import { codeOf } from "../errors";
import { fakeCodecs, fakeResources } from "../test-support/fakes";
import { decodeCapability } from "./decode";

const bytes = {
  kind: "bytes" as const,
  name: "a.jpg",
  mime: "image/jpeg",
  data: new Uint8Array(4),
};

const ctx = (codecs = fakeCodecs()) => ({
  signal: new AbortController().signal,
  resources: fakeResources({ codecs }),
});

describe("image.decode", () => {
  it("decodes bytes into an image value", async () => {
    const out = await decodeCapability.run(
      bytes,
      {},
      ctx(fakeCodecs({ decodeTo: [640, 480] })),
    );
    expect(out).toMatchObject({
      kind: "image",
      name: "a.jpg",
      upscaleSkipped: false,
      pixels: { width: 640, height: 480 },
    });
  });

  it("maps any decoder error to decode_failed", async () => {
    await expect(
      decodeCapability.run(bytes, {}, ctx(fakeCodecs({ failDecode: true }))),
    ).rejects.toSatisfy((error: unknown) => codeOf(error) === "decode_failed");
  });

  it("exports JSON Schema", () => {
    expect(() => z.toJSONSchema(decodeCapability.optionsSchema)).not.toThrow();
  });
});
