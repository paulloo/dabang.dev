import { failure } from "@repo/workflow-core";

export type ArgvTemplateContext = {
  inputPath?: string;
  inputName?: string;
  inputContent?: string;
  namedInputs?: Readonly<
    Record<string, { path?: string; name?: string; content?: string }>
  >;
  outputPath?: string;
  workspaceRoot?: string;
  options: Readonly<Record<string, unknown>>;
};

const PLACEHOLDER_RE = /\{\{([a-zA-Z0-9._-]+)\}\}/g;

function resolvePlaceholder(token: string, ctx: ArgvTemplateContext): string {
  if (token === "in.path") {
    if (!ctx.inputPath) throw failure("invalid_options");
    return ctx.inputPath;
  }
  if (token === "in.name") {
    if (!ctx.inputName) throw failure("invalid_options");
    return ctx.inputName;
  }
  if (token === "in.content") {
    if (ctx.inputContent === undefined) throw failure("invalid_options");
    return ctx.inputContent;
  }
  if (token === "out.path") {
    if (!ctx.outputPath) throw failure("invalid_options");
    return ctx.outputPath;
  }
  if (token === "workspace.root") {
    if (!ctx.workspaceRoot) throw failure("path_outside_workspace");
    return ctx.workspaceRoot;
  }
  if (token.startsWith("in.")) {
    const parts = token.slice(3).split(".");
    if (parts.length === 2) {
      const [slot, prop] = parts;
      const entry = slot ? ctx.namedInputs?.[slot] : undefined;
      if (prop === "path" && entry?.path) return entry.path;
      if (prop === "name" && entry?.name) return entry.name;
      if (prop === "content" && entry?.content !== undefined) {
        return entry.content;
      }
    }
    throw failure("invalid_options");
  }
  if (token.startsWith("opt.")) {
    const key = token.slice(4);
    if (!Object.prototype.hasOwnProperty.call(ctx.options, key)) {
      throw failure("invalid_options");
    }
    const raw = ctx.options[key];
    if (
      typeof raw !== "string" &&
      typeof raw !== "number" &&
      typeof raw !== "boolean"
    ) {
      throw failure("invalid_options");
    }
    return String(raw);
  }
  throw failure("invalid_options");
}

/**
 * Safely expands an argv template array element-by-element without shell parsing or whitespace splitting.
 * Rejects NUL bytes and undeclared placeholders.
 */
export function expandArgvTemplate(
  template: readonly string[],
  ctx: ArgvTemplateContext,
): string[] {
  const expanded: string[] = [];
  for (const elem of template) {
    if (elem.includes("\0")) throw failure("invalid_options");
    const rendered = elem.replace(PLACEHOLDER_RE, (_full, key: string) => {
      const val = resolvePlaceholder(key, ctx);
      if (val.includes("\0")) throw failure("invalid_options");
      return val;
    });
    // Ensure no unclosed/malformed handlebars survived.
    if (rendered.includes("{{") || rendered.includes("}}")) {
      throw failure("invalid_options");
    }
    expanded.push(rendered);
  }
  return expanded;
}

/** Expands a flat string-valued map (e.g. external-mcp argMapping) with the same strict rules. */
export function expandStringMapTemplate(
  mapping: Readonly<Record<string, string>>,
  ctx: ArgvTemplateContext,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, tmpl] of Object.entries(mapping)) {
    const [val] = expandArgvTemplate([tmpl], ctx);
    out[k] = val ?? "";
  }
  return out;
}
