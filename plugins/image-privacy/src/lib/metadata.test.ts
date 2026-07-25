import { describe, expect, it } from "vitest";
import { toReport } from "./metadata";

describe("toReport", () => {
  it("flags GPS as the highest risk", () => {
    const r = toReport({
      latitude: 51.5,
      longitude: -0.12,
      Make: "Apple",
      Model: "iPhone 15 Pro",
      DateTimeOriginal: "2026:01:02 03:04:05",
    });
    expect(r.readable).toBe(true);
    expect(r.hasGps).toBe(true);
    expect(r.gps).toEqual({ lat: 51.5, lng: -0.12 });
    expect(r.camera).toBe("Apple iPhone 15 Pro");
    expect(r.riskLevel).toBe("gps");
    expect(r.tagCount).toBeGreaterThan(0);
  });

  it("classifies camera/time-only metadata as fingerprint", () => {
    const r = toReport({ Make: "Canon", Model: "EOS R5" });
    expect(r.hasGps).toBe(false);
    expect(r.riskLevel).toBe("fingerprint");
  });

  it("classifies empty metadata as clean", () => {
    const r = toReport({});
    expect(r.tagCount).toBe(0);
    expect(r.riskLevel).toBe("clean");
    expect(r.readable).toBe(true);
  });

  it("marks null (unreadable) input as not readable", () => {
    const r = toReport(null);
    expect(r.readable).toBe(false);
    expect(r.hasGps).toBe(false);
    expect(r.tagCount).toBe(0);
  });
});
