import type { McpRegistryBridge } from "./registry-bridge";

export type JsonRpcRequest = {
  jsonrpc: "2.0";
  id?: string | number | null;
  method: string;
  params?: Record<string, unknown>;
};

export type JsonRpcResponse = {
  jsonrpc: "2.0";
  id: string | number | null;
  result?: unknown;
  error?: { code: number; message: string; data?: unknown };
};

export const MCP_PROTOCOL_VERSION = "2025-03-26";

export class DabangMcpServer {
  constructor(
    private readonly bridge: McpRegistryBridge,
    private readonly serverInfo = {
      name: "dabang",
      version: "0.2.0",
    },
  ) {}

  async handleMessage(
    raw: unknown,
    signal?: AbortSignal,
  ): Promise<JsonRpcResponse | null> {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      return {
        jsonrpc: "2.0",
        id: null,
        error: { code: -32600, message: "Invalid Request" },
      };
    }

    const req = raw as Partial<JsonRpcRequest>;
    const hasId = req.id !== undefined;
    const id = req.id ?? null;

    if (req.jsonrpc !== "2.0" || typeof req.method !== "string") {
      return {
        jsonrpc: "2.0",
        id,
        error: { code: -32600, message: "Invalid Request" },
      };
    }

    if (
      req.method === "notifications/initialized" ||
      req.method.startsWith("notifications/")
    ) {
      return null;
    }

    if (req.method === "initialize") {
      return {
        jsonrpc: "2.0",
        id,
        result: {
          protocolVersion: MCP_PROTOCOL_VERSION,
          capabilities: { tools: {} },
          serverInfo: this.serverInfo,
        },
      };
    }

    if (req.method === "ping") {
      return { jsonrpc: "2.0", id, result: {} };
    }

    if (req.method === "tools/list") {
      const tools =
        typeof this.bridge.listToolsAsync === "function"
          ? await this.bridge.listToolsAsync()
          : this.bridge.listTools();
      return {
        jsonrpc: "2.0",
        id,
        result: { tools },
      };
    }

    if (req.method === "tools/call") {
      const params = req.params ?? {};
      const toolName = typeof params.name === "string" ? params.name : "";
      const args =
        params.arguments && typeof params.arguments === "object"
          ? (params.arguments as Record<string, unknown>)
          : {};
      if (!toolName) {
        return {
          jsonrpc: "2.0",
          id,
          error: { code: -32602, message: "Missing tool name" },
        };
      }
      const result = await this.bridge.callTool(toolName, args, signal);
      return { jsonrpc: "2.0", id, result };
    }

    if (!hasId) return null;
    return {
      jsonrpc: "2.0",
      id,
      error: { code: -32601, message: `Method not found: ${req.method}` },
    };
  }
}
