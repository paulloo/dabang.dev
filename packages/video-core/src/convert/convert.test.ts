import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ConversionPlan } from "./plan";

// mediabunny does real WebCodecs work in Conversion.init/execute, none of
// which exists in the test environment. Everything below is mocked just
// enough for convertVideo() to run its own logic end to end; the only thing
// under test is what convertVideo() *hands* to Conversion.init — specifically
// that `plan.video.crop` (not a top-level `crop`) is what reaches it. A
// vacuous version of this test would only assert the mock echoed back what
// convertVideo passed in; this one instead pins the exact shape of the object
// passed to `Conversion.init`, which is the thing CRITICAL 1 got wrong.
const { initSpy } = vi.hoisted(() => ({
  initSpy: vi.fn(),
}));

vi.mock("mediabunny", () => {
  class FakeInput {}
  class FakeOutput {
    target: { buffer?: ArrayBuffer };
    constructor(options: { target: { buffer?: ArrayBuffer } }) {
      this.target = options.target;
    }
  }
  class FakeBlobSource {}
  class FakeBufferTarget {
    buffer: ArrayBuffer = new Uint8Array([1, 2, 3, 4]).buffer;
  }
  class FakeMp4OutputFormat {}
  class FakeWebMOutputFormat {}

  return {
    ALL_FORMATS: [],
    BlobSource: FakeBlobSource,
    BufferTarget: FakeBufferTarget,
    Conversion: {
      init: initSpy,
    },
    Input: FakeInput,
    Mp4OutputFormat: FakeMp4OutputFormat,
    Output: FakeOutput,
    WebMOutputFormat: FakeWebMOutputFormat,
  };
});

// Imported after the mock so convert.ts picks up the mocked "mediabunny".
const { convertVideo } = await import("./convert");

function fakeFile(name = "clip.mp4"): File {
  return new File([new Uint8Array(10)], name, { type: "video/mp4" });
}

const basePlan: ConversionPlan = {
  container: "mp4",
  video: { codec: "avc", bitrate: 3, width: 1080, height: 1920, fit: "fill" },
  audio: { codec: "aac", bitrate: 3 },
};

beforeEach(() => {
  initSpy.mockReset();
  initSpy.mockResolvedValue({
    discardedTracks: [],
    isValid: true,
    execute: vi.fn().mockResolvedValue(undefined),
  });
});

describe("convertVideo: crop hand-off to mediabunny", () => {
  it("nests the crop under Conversion.init's `video` option, not at the top level", async () => {
    const crop = { left: 656, top: 0, width: 608, height: 1080 };
    const plan: ConversionPlan = {
      ...basePlan,
      video: { ...basePlan.video, crop },
    };

    await convertVideo(fakeFile(), plan);

    expect(initSpy).toHaveBeenCalledTimes(1);
    const initOptions = initSpy.mock.calls[0][0] as {
      video: { crop?: typeof crop };
      crop?: unknown;
    };
    // The bug under test: `crop` was previously spread onto the top-level
    // ConversionOptions, a key mediabunny's ConversionOptions does not
    // declare and silently ignores. Asserting its absence here is what
    // would have caught that regression.
    expect(initOptions.crop).toBeUndefined();
    expect(initOptions.video.crop).toEqual(crop);
  });

  it("produces no `crop` key on `video` when the plan carries none", async () => {
    await convertVideo(fakeFile(), basePlan);

    expect(initSpy).toHaveBeenCalledTimes(1);
    const initOptions = initSpy.mock.calls[0][0] as {
      video: { crop?: unknown };
    };
    expect(initOptions.video).not.toHaveProperty("crop");
  });
});
