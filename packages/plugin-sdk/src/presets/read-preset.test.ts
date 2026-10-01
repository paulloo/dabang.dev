import { describe, expect, it } from "vitest";
import { z } from "zod";
import { readPresetOptions } from "./read-preset";

const schema = z.object({ width: z.number().int().min(1) });

describe("readPresetOptions", () => {
  it("returns parsed options for the current version", () => {
    expect(readPresetOptions({ options: { width: 5 }, optionsVersion: 2 }, schema, 2)).toEqual({ width: 5 });
  });
  it("returns null for invalid options", () => {
    expect(readPresetOptions({ options: { width: -1 }, optionsVersion: 2 }, schema, 2)).toBeNull();
  });
  it("migrates older versions", () => {
    const migrate = (old: unknown) => ({ width: (old as { w: number }).w });
    expect(readPresetOptions({ options: { w: 7 }, optionsVersion: 1 }, schema, 2, migrate)).toEqual({ width: 7 });
  });
  it("returns null for newer versions or no migrate", () => {
    expect(readPresetOptions({ options: { width: 1 }, optionsVersion: 3 }, schema, 2, (o) => o)).toBeNull();
    expect(readPresetOptions({ options: { width: 1 }, optionsVersion: 1 }, schema, 2)).toBeNull();
  });
  it("returns null when migrate throws", () => {
    expect(readPresetOptions({ options: {}, optionsVersion: 1 }, schema, 2, () => { throw new Error("x"); })).toBeNull();
  });
});
