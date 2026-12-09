import encodeWebpDefault from "@jsquash/webp/encode";
import { decodeToImageData, encodeImageDataToBytes } from "@repo/image-core/io";
import type { Pixels } from "@repo/image-core/pixels";
import type { Codecs } from "../capability";

export type CodecDeps = {
  decode: typeof decodeToImageData;
  encodeCanvas: typeof encodeImageDataToBytes;
  encodeWebp: (
    image: ImageData,
    options: { quality: number },
  ) => Promise<ArrayBuffer>;
};

const DEFAULT_DEPS: CodecDeps = {
  decode: decodeToImageData,
  encodeCanvas: encodeImageDataToBytes,
  encodeWebp: (image, options) => encodeWebpDefault(image, options),
};

function toImageData(pixels: Pixels): ImageData {
  return new ImageData(pixels.data, pixels.width, pixels.height);
}

export function createBrowserCodecs(deps: CodecDeps = DEFAULT_DEPS): Codecs {
  return {
    async decode(data, mime) {
      const decoded = await deps.decode(new Blob([data], { type: mime }));
      return {
        pixels: decoded.data as unknown as Pixels,
        clamped: decoded.clamped,
      };
    },
    async encode(pixels, format, { quality, background }) {
      // Safari's canvas cannot encode WebP; jsquash's libwebp works everywhere.
      if (format === "webp") {
        return new Uint8Array(
          await deps.encodeWebp(toImageData(pixels), {
            quality: Math.round(quality * 100),
          }),
        );
      }
      const options = format === "jpeg" ? { quality, background } : { quality };
      return deps.encodeCanvas(toImageData(pixels), format, options) as Promise<
        Uint8Array<ArrayBuffer>
      >;
    },
  };
}
