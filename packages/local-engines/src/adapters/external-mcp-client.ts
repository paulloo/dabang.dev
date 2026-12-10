import { failure, type AnyValue } from "@repo/workflow-core";
import { spawnSafe } from "../process";
import type { EngineStatus } from "../types";
import {
  compileDeclarativeOptionsSchema,
  isLoopbackUrl,
  type ExternalMcpAdapterManifest,
} from "./manifest-schema";
import { expandArgvTemplate, expandStringMapTemplate } from "./template-argv";

export type ExternalMcpDeps = {
  fetchImpl?: typeof fetch;
  /** Optional custom stdio runner for deterministic unit tests. */
  runStdioRpc?: (args: {
    command: string;
    argv: string[];
    requests: readonly Record<string, unknown>[];
    signal: AbortSignal;
    timeoutMs: number;
  }) => Promise<Record<string, unknown>[]>;
};

export function detectExternalMcpAdapter(
  manifest: ExternalMcpAdapterManifest,
): EngineStatus {
  if (
    manifest.server.mode === "streamable-http" &&
    !isLoopbackUrl(manifest.server.url)
  ) {
    return {
      id: manifest.id,
      kind: "service",
      available: false,
      source: "missing",
      endpoint: manifest.server.url,
      installable: false,
      license: manifest.license,
      errorCode: "forbidden_network",
      installHint:
        "External MCP HTTP servers must bind to localhost/127.0.0.1 (OQ-003).",
    };
  }

  return {
    id: manifest.id,
    kind: "service",
    available: true,
    source: "local-service",
    endpoint:
      manifest.server.mode === "streamable-http"
        ? manifest.server.url
        : `stdio:${manifest.server.command}`,
    installable: false,
    license: manifest.license,
  };
}

async function defaultStdioRpc(args: {
  command: string;
  argv: string[];
  requests: readonly Record<string, unknown>[];
  signal: AbortSignal;
  timeoutMs: number;
}): Promise<Record<string, unknown>[]> {
  const payload = `${args.requests.map((r) => JSON.stringify(r)).join("\n")}\n`;
  const proc = await spawnSafe(args.command, args.argv, {
    signal: args.signal,
    timeoutMs: args.timeoutMs,
    stdin: payload,
  });
  if (proc.exitCode !== 0 && !proc.stdout.trim()) {
    throw failure("external_mcp_failed");
  }
  const responses: Record<string, unknown>[] = [];
  for (const line of proc.stdout.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      const parsed = JSON.parse(trimmed) as Record<string, unknown>;
      if (parsed && typeof parsed === "object") {
        responses.push(parsed);
      }
    } catch {
      // Ignore non-JSON lines if any.
    }
  }
  return responses;
}

export type RunExternalMcpArgs = {
  manifest: ExternalMcpAdapterManifest;
  capabilityId: string;
  input: AnyValue;
  workspaceRootAbs: string;
  rawOptions: Record<string, unknown>;
  signal: AbortSignal;
};

export async function runExternalMcpCapability(
  args: RunExternalMcpArgs,
  deps: ExternalMcpDeps = {},
): Promise<AnyValue> {
  const cap = args.manifest.capabilities.find(
    (c) => c.id === args.capabilityId,
  );
  if (!cap) throw failure("unknown_capability");

  const optSchema = compileDeclarativeOptionsSchema(cap.optionsSchema);
  const parsedOpts = optSchema.safeParse(args.rawOptions);
  if (!parsedOpts.success) throw failure("invalid_options");

  const inputPath =
    args.input.kind === "file-ref" ? args.input.relPath : undefined;
  const inputName = "name" in args.input ? args.input.name : "input";
  const inputContent =
    args.input.kind === "text" || args.input.kind === "subtitles"
      ? args.input.content
      : args.input.kind === "json"
        ? JSON.stringify(args.input.data)
        : undefined;

  const toolArgs = expandStringMapTemplate(cap.argMapping, {
    inputPath,
    inputName,
    inputContent,
    workspaceRoot: args.workspaceRootAbs,
    options: parsedOpts.data,
  });

  const initReq = {
    jsonrpc: "2.0",
    id: 1,
    method: "initialize",
    params: {
      protocolVersion: "2025-03-26",
      clientInfo: { name: "dabang-local-harness", version: "0.2.0" },
      capabilities: {},
    },
  };
  const callReq = {
    jsonrpc: "2.0",
    id: 2,
    method: "tools/call",
    params: {
      name: cap.mcpTool,
      arguments: toolArgs,
    },
  };

  let callResponse: Record<string, unknown> | undefined;

  if (args.manifest.server.mode === "streamable-http") {
    if (!isLoopbackUrl(args.manifest.server.url)) {
      throw failure("forbidden_network");
    }
    const fetchFn = deps.fetchImpl ?? fetch;
    const res = await fetchFn(args.manifest.server.url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(callReq),
      signal: args.signal,
      redirect: "error",
    });
    if (!res.ok) throw failure("external_mcp_failed");
    callResponse = (await res.json()) as Record<string, unknown>;
  } else {
    const argv = expandArgvTemplate(args.manifest.server.args, {
      workspaceRoot: args.workspaceRootAbs,
      options: parsedOpts.data,
    });
    const runRpc = deps.runStdioRpc ?? defaultStdioRpc;
    const responses = await runRpc({
      command: args.manifest.server.command,
      argv,
      requests: [initReq, callReq],
      signal: args.signal,
      timeoutMs: cap.timeoutSec * 1000,
    });
    callResponse = responses.find((r) => r.id === 2);
  }

  if (!callResponse || callResponse.error) {
    throw failure("external_mcp_failed");
  }
  const result = callResponse.result as
    | { content?: { type: string; text?: string }[]; isError?: boolean }
    | undefined;
  if (!result || result.isError) {
    throw failure("external_mcp_failed");
  }
  const textOut =
    result.content
      ?.filter((c) => c.type === "text" && typeof c.text === "string")
      .map((c) => c.text!)
      .join("\n") ?? "";

  if (cap.output === "text") {
    return {
      kind: "text",
      name: `${cap.mcpTool}.md`,
      mime: cap.outputMime === "text/markdown" ? "text/markdown" : "text/plain",
      content: textOut,
    };
  }

  let parsedJson: unknown = { text: textOut };
  try {
    parsedJson = JSON.parse(textOut);
  } catch {
    // Wrap plain text response cleanly as JSON payload.
  }
  return {
    kind: "json",
    name: `${cap.mcpTool}.json`,
    data: parsedJson,
  };
}
