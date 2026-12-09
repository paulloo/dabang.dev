import { getMessages, type Locale } from "@repo/i18n";
import {
  encodeOptionsSchema,
  fitOptionsSchema,
  resizeOptionsSchema,
  type ImageFormat,
  type WorkflowStep,
} from "@repo/workflow-core";
import {
  workflowMessages,
  type WorkflowCapabilityId,
  type WorkflowMessages,
} from "./messages";

const FORMAT_LABELS: Record<ImageFormat, string> = {
  jpeg: "JPEG",
  png: "PNG",
  webp: "WebP",
};

function formatColor(background: string, m: WorkflowMessages): string {
  if (background === "transparent") return m.stepDetails.transparent;
  if (background.toLowerCase() === "#ffffff") return m.stepDetails.white;
  return background;
}

function formatLimit(maxBytes: number, m: WorkflowMessages): string {
  if (maxBytes >= 1_000_000) {
    return m.stepDetails.maxMb((maxBytes / 1_000_000).toFixed(1));
  }
  return m.stepDetails.maxKb(Math.round(maxBytes / 1000));
}

function describeFit(options: unknown, m: WorkflowMessages): string {
  const parsed = fitOptionsSchema.safeParse(options);
  if (!parsed.success) return "";
  const { aspect, mode, background, marginPct } = parsed.data;
  if (mode === "cover") return `${aspect} · ${m.stepDetails.crop}`;
  const parts = [
    aspect,
    marginPct > 0 ? m.stepDetails.margin(marginPct) : null,
    formatColor(background, m),
  ].filter((part): part is string => part !== null);
  return parts.join(" · ");
}

function describeResize(options: unknown, m: WorkflowMessages): string {
  const parsed = resizeOptionsSchema.safeParse(options);
  if (!parsed.success) return "";
  return m.stepDetails.longSide(parsed.data.longSide);
}

function describeEncode(options: unknown, m: WorkflowMessages): string {
  const parsed = encodeOptionsSchema.safeParse(options);
  if (!parsed.success) return "";
  const { format, quality, maxBytes } = parsed.data;
  const parts = [FORMAT_LABELS[format]];
  if (format !== "png") {
    parts.push(m.stepDetails.quality(Math.round(quality * 100)));
  }
  if (maxBytes !== undefined) {
    parts.push(formatLimit(maxBytes, m));
  }
  return parts.join(" · ");
}

/**
 * Formats a workflow step into a localized capability title and parameter summary.
 * Unknown capability ids fall back to the raw id with an empty detail string.
 */
export function describeStep(
  step: WorkflowStep,
  locale: Locale,
): { name: string; detail: string } {
  const m = getMessages(workflowMessages, locale);
  const stepNames: Record<string, string> = m.stepNames;
  const name = stepNames[step.capability] ?? step.capability;
  const capability = step.capability as WorkflowCapabilityId;

  if (capability === "image.fit")
    return { name, detail: describeFit(step.options, m) };
  if (capability === "image.resize") {
    return { name, detail: describeResize(step.options, m) };
  }
  if (capability === "image.encode") {
    return { name, detail: describeEncode(step.options, m) };
  }
  return { name, detail: "" };
}
