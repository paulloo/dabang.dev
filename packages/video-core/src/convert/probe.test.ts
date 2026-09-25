import { describe, expect, it } from "vitest";
import { setLocale } from "@repo/i18n";
import { beforeEach } from "vitest";
import { describeUndecodable } from "./probe";

beforeEach(() => setLocale("en"));

describe("describeUndecodable", () => {
  it("names the offending codec and points at the HEVC workaround", () => {
    const message = describeUndecodable({
      width: 1920,
      height: 1080,
      codec: "hevc",
      canDecode: false,
    });
    expect(message).toContain("hevc");
    expect(message).toContain("HEVC/H.265");
  });

  it("falls back to unknown when the codec could not be read", () => {
    const message = describeUndecodable({
      width: 0,
      height: 0,
      codec: null,
      canDecode: false,
    });
    expect(message).toContain("(unknown)");
  });

  it("falls back to 未知 in Chinese when the locale is zh", () => {
    setLocale("zh");
    const message = describeUndecodable({
      width: 0,
      height: 0,
      codec: null,
      canDecode: false,
    });
    expect(message).toContain("当前浏览器无法解码");
    expect(message).toContain("未知");
  });
});
