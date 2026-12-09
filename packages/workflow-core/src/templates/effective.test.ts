import { describe, expect, it } from "vitest";
import { capabilityRegistry } from "../registry";
import { validateWorkflow } from "../workflow";
import { effectiveWorkflow } from "./effective";
import { findTemplate } from "./index";

describe("effectiveWorkflow", () => {
  const amazon = findTemplate("amazon-main")!;

  it("inserts background removal right after decode when toggled on", () => {
    const wf = effectiveWorkflow(amazon, { removeBackground: true });
    expect(wf.steps.map((s) => s.capability)).toEqual([
      "image.decode",
      "image.remove-background",
      "image.fit",
      "image.resize",
      "image.encode",
    ]);
    expect(validateWorkflow(wf, capabilityRegistry).ok).toBe(true);
  });

  it("returns the template workflow unchanged when off", () => {
    expect(effectiveWorkflow(amazon, { removeBackground: false })).toBe(
      amazon.workflow,
    );
  });

  it("ignores the toggle for templates without support", () => {
    const youtube = findTemplate("youtube-thumbnail")!;
    expect(effectiveWorkflow(youtube, { removeBackground: true })).toBe(
      youtube.workflow,
    );
  });

  it("does not mutate the template", () => {
    const before = JSON.stringify(amazon.workflow);
    effectiveWorkflow(amazon, { removeBackground: true });
    expect(JSON.stringify(amazon.workflow)).toBe(before);
  });
});
