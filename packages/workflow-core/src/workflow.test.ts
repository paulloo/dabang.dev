import { describe, expect, it } from "vitest";
import { z } from "zod";
import { defineCapability, type AnyCapability } from "./capability";
import { validateWorkflow, type Registry } from "./workflow";

const passthrough = <I extends "bytes" | "image", O extends "bytes" | "image">(
  id: string,
  input: I,
  output: O,
): AnyCapability =>
  defineCapability({
    id,
    input,
    output,
    optionsSchema: z.object({ n: z.number().min(0).describe("n") }),
    run: async (value) => value as never,
  });

const registry: Registry = new Map(
  [
    passthrough("a.decode", "bytes", "image"),
    passthrough("a.edit", "image", "image"),
    passthrough("a.encode", "image", "bytes"),
  ].map((c) => [c.id, c]),
);

const workflow = (steps: { capability: string; options: unknown }[]) => ({
  id: "w",
  version: 1,
  name: "W",
  steps,
});

const step = (capability: string, options: unknown = { n: 1 }) => ({
  capability,
  options,
});

describe("validateWorkflow", () => {
  it("accepts a well-typed chain and returns parsed options", () => {
    const result = validateWorkflow(
      workflow([step("a.decode"), step("a.edit"), step("a.encode")]),
      registry,
    );
    expect(result.ok && result.steps.map((s) => s.capability.id)).toEqual([
      "a.decode",
      "a.edit",
      "a.encode",
    ]);
  });

  it.each([
    ["not an object", null, null],
    ["no steps", workflow([]), null],
    [
      "wrong version",
      { ...workflow([step("a.decode"), step("a.encode")]), version: 2 },
      null,
    ],
    ["first step not bytes", workflow([step("a.edit"), step("a.encode")]), 0],
    ["broken chain", workflow([step("a.decode"), step("a.decode")]), 1],
    ["ends with image", workflow([step("a.decode"), step("a.edit")]), 1],
    [
      "bad options",
      workflow([step("a.decode", { n: -1 }), step("a.encode")]),
      0,
    ],
  ])("rejects %s as invalid_workflow", (_label, input, stepIndex) => {
    expect(validateWorkflow(input, registry)).toEqual({
      ok: false,
      code: "invalid_workflow",
      stepIndex,
    });
  });

  it("reports unknown capabilities with their index", () => {
    expect(
      validateWorkflow(workflow([step("a.decode"), step("nope")]), registry),
    ).toEqual({
      ok: false,
      code: "unknown_capability",
      stepIndex: 1,
    });
  });
});
