import readline from "node:readline";
import type { DabangMcpServer } from "./server";

/**
 * Runs newline-delimited JSON-RPC 2.0 MCP over stdin/stdout.
 * All diagnostics MUST go to stderr so stdout stays strictly protocol-clean.
 */
export function runMcpStdio(
  server: DabangMcpServer,
  io: {
    input?: NodeJS.ReadableStream;
    output?: NodeJS.WritableStream;
    err?: NodeJS.WritableStream;
  } = {},
): Promise<void> {
  const input = io.input ?? process.stdin;
  const output = io.output ?? process.stdout;
  const err = io.err ?? process.stderr;

  return new Promise<void>((resolve) => {
    const rl = readline.createInterface({ input, crlfDelay: Infinity });
    let chain = Promise.resolve();

    rl.on("line", (line) => {
      const trimmed = line.trim();
      if (!trimmed) return;
      chain = chain.then(async () => {
        let parsed: unknown;
        try {
          parsed = JSON.parse(trimmed);
        } catch {
          const resp = {
            jsonrpc: "2.0",
            id: null,
            error: { code: -32700, message: "Parse error" },
          };
          output.write(`${JSON.stringify(resp)}\n`);
          return;
        }
        try {
          const response = await server.handleMessage(parsed);
          if (response) {
            output.write(`${JSON.stringify(response)}\n`);
          }
        } catch (e) {
          err.write(`[dabang-local mcp] internal error: ${String(e)}\n`);
        }
      });
    });

    rl.on("close", async () => {
      await chain;
      resolve();
    });
  });
}
