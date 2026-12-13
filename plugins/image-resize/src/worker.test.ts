import { describe, expect, it, vi } from "vitest";
import { DEFAULT_OPTIONS } from "./options";
import { computeResizePlan } from "./lib/resize-plan";
import { resizeImage, type ResizeWorkerDeps } from "./worker";

function makeFakeImageData(width: number, height: number): ImageData {
  return {
    width,
    height,
    colorSpace: "srgb",
    data: new Uint8ClampedArray(width * height * 4).fill(255),
  } as ImageData;
}

function makeDeps(width = 800, height = 600): ResizeWorkerDeps {
  return {
    renderFrame: vi.fn(async (_blob, settings) => {
      const plan = computeResizePlan(width, height, settings);
      return {
        data: makeFakeImageData(plan.canvasWidth, plan.canvasHeight),
        plan,
      };
    }),
    encodeCanvas: vi.fn(async (_data, format) => {
      if (format === "png") {
        return new Uint8Array([0x89, 0x50, 0x4e, 0x47]);
      }
      return new Uint8Array([0xff, 0xd8, 0xff, 0xe0]);
    }),
    encodeWebp: vi.fn(
      async () => new Uint8Array([0x52, 0x49, 0x46, 0x46]).buffer,
    ),
  };
}

describe("resizeImage worker", () => {
  const dummyBlob = new Blob([new Uint8Array(16)], { type: "image/jpeg" });

  it("keeps original JPEG format and forwards quality + background", async () => {
    const deps = makeDeps(1600, 1200);
    const res = await resizeImage(
      {
        file: dummyBlob,
        filename: "photo.jpg",
        mime: "image/jpeg",
        settings: {
          ...DEFAULT_OPTIONS,
          mode: "percent",
          percent: 50,
          format: "source",
          quality: 85,
          background: "#ffffff",
        },
      },
      deps,
    );
    expect(deps.encodeCanvas).toHaveBeenCalledWith(expect.anything(), "jpeg", {
      quality: 0.85,
      background: "#ffffff",
    });
    expect(res.format).toBe("jpeg");
    expect(res.width).toBe(800);
    expect(res.height).toBe(600);
  });

  it("encodes WebP via libwebp when format is webp", async () => {
    const deps = makeDeps(1000, 1000);
    const res = await resizeImage(
      {
        file: dummyBlob,
        filename: "pic.png",
        mime: "image/png",
        settings: {
          ...DEFAULT_OPTIONS,
          mode: "exact",
          width: 500,
          height: 500,
          format: "webp",
          quality: 80,
        },
      },
      deps,
    );
    expect(deps.encodeWebp).toHaveBeenCalledWith(expect.anything(), {
      quality: 80,
    });
    expect(res.format).toBe("webp");
    expect(res.width).toBe(500);
    expect(res.height).toBe(500);
  });

  it("falls back to lossless PNG for non-web source formats in source mode", async () => {
    const deps = makeDeps(400, 200);
    const res = await resizeImage(
      {
        file: dummyBlob,
        filename: "sprite.bmp",
        mime: "image/bmp",
        settings: { ...DEFAULT_OPTIONS, mode: "percent", percent: 50 },
      },
      deps,
    );
    expect(deps.encodeCanvas).toHaveBeenCalledWith(expect.anything(), "png");
    expect(res.format).toBe("png");
    expect(res.width).toBe(200);
    expect(res.height).toBe(100);
  });

  it("throws structured settings error code on invalid settings", async () => {
    const deps = makeDeps();
    await expect(
      resizeImage(
        {
          file: dummyBlob,
          filename: "a.png",
          mime: "image/png",
          settings: { ...DEFAULT_OPTIONS, width: 0 },
        },
        deps,
      ),
    ).rejects.toThrow("SETTINGS:width");
  });
});
