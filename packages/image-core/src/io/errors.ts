/**
 * English text for errors thrown by the worker-safe io/pixels modules.
 *
 * Workers cannot see the user's locale, so these are thrown in English and
 * translated back on the main thread by `localizeImageCoreError`. Kept free of
 * `@repo/i18n` so the worker module graph stays React-free.
 */
export const IMAGE_CORE_ERRORS = {
  noCanvas: "This browser can't create an image-processing canvas.",
  unsupportedOutput:
    "This browser can't encode that output format. Try PNG or JPEG instead.",
  unreadableSize: "Couldn't read the image size. The file may be damaged.",
  invalidSize: "Invalid image size.",
  pixelMismatch: "Pixel data doesn't match the image size.",
} as const;

export type ImageCoreErrorCode = keyof typeof IMAGE_CORE_ERRORS;
