import path from "node:path";

export type CliCommand = "serve" | "mcp" | "doctor" | "help";

export type RuntimeCliConfig = {
  command: CliCommand;
  dirs: string[];
  host: string;
  port: number;
  authToken?: string;
  noOpen: boolean;
  presetsPath?: string;
  studioDistDir?: string;
  devProxy?: string;
  concurrency: number;
  json: boolean;
};

const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "::1"]);

export function isLoopbackHost(host: string): boolean {
  return LOOPBACK_HOSTS.has(host.trim().toLowerCase());
}

export function parseCliArgs(
  argv: readonly string[],
  env: NodeJS.ProcessEnv = process.env,
): RuntimeCliConfig {
  const args = [...argv];
  let command: CliCommand = "serve";
  if (
    args[0] === "serve" ||
    args[0] === "mcp" ||
    args[0] === "doctor" ||
    args[0] === "help" ||
    args[0] === "--help" ||
    args[0] === "-h"
  ) {
    const first = args.shift()!;
    command =
      first === "--help" || first === "-h" ? "help" : (first as CliCommand);
  }

  const dirs: string[] = [];
  let host = env.DABANG_HOST?.trim() || "127.0.0.1";
  let port = Number(env.DABANG_PORT || 4173);
  let authToken = env.DABANG_AUTH_TOKEN?.trim() || undefined;
  let noOpen = false;
  let presetsPath = env.DABANG_PRESETS_PATH?.trim() || undefined;
  let studioDistDir = env.DABANG_STUDIO_DIST?.trim() || undefined;
  let devProxy = env.DABANG_DEV_PROXY?.trim() || undefined;
  let concurrency = Number(env.DABANG_CONCURRENCY || 1);
  let json = false;

  for (let i = 0; i < args.length; i++) {
    const flag = args[i]!;
    const next = () => {
      const value = args[++i];
      if (!value) throw new Error(`Missing value for ${flag}`);
      return value;
    };
    if (flag === "--dir" || flag === "-d") {
      dirs.push(path.resolve(next()));
    } else if (flag === "--host") {
      host = next();
    } else if (flag === "--port" || flag === "-p") {
      port = Number(next());
    } else if (flag === "--auth-token") {
      authToken = next();
    } else if (flag === "--no-open") {
      noOpen = true;
    } else if (flag === "--presets") {
      presetsPath = path.resolve(next());
    } else if (flag === "--studio-dist") {
      studioDistDir = path.resolve(next());
    } else if (flag === "--dev-proxy") {
      devProxy = next();
    } else if (flag === "--concurrency") {
      concurrency = Math.max(1, Math.floor(Number(next())));
    } else if (flag === "--json") {
      json = true;
    } else if (flag === "--help" || flag === "-h") {
      command = "help";
    }
  }

  if (dirs.length === 0 && env.DABANG_WORKSPACE_DIR?.trim()) {
    dirs.push(path.resolve(env.DABANG_WORKSPACE_DIR.trim()));
  }
  if (dirs.length === 0 && command !== "doctor" && command !== "help") {
    dirs.push(process.cwd());
  }

  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error(`Invalid port: ${port}`);
  }

  // NFR-002: Non-loopback binding MUST require an explicit auth token.
  if (command === "serve" && !isLoopbackHost(host) && !authToken) {
    throw new Error(
      `Security error: binding to non-loopback host "${host}" requires --auth-token or DABANG_AUTH_TOKEN.`,
    );
  }

  return {
    command,
    dirs,
    host,
    port,
    authToken,
    noOpen,
    presetsPath,
    studioDistDir,
    devProxy,
    concurrency:
      Number.isFinite(concurrency) && concurrency >= 1 ? concurrency : 1,
    json,
  };
}
