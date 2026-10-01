import { describe, expect, it } from "vitest";
import { buildInstanceName } from "./instance-name";

const day = new Date("2026-09-29T12:00:00Z");

describe("buildInstanceName", () => {
  it.each([
    ["Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36", "Chrome · macOS · 2026-09-29"],
    ["Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36 Edg/140.0", "Edge · Windows · 2026-09-29"],
    ["Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1", "Safari · iOS · 2026-09-29"],
    ["Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Mobile Safari/537.36", "Chrome · Android · 2026-09-29"],
    ["Mozilla/5.0 (X11; Linux x86_64; rv:130.0) Gecko/20100101 Firefox/130.0", "Firefox · Linux · 2026-09-29"],
    ["", "Browser · Unknown OS · 2026-09-29"],
  ])("%s", (ua, expected) => {
    expect(buildInstanceName(ua, day)).toBe(expected);
  });
});
