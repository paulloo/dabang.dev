import path from "node:path";

export type CliCommand =
  | "serve"
  | "mcp"
  | "doctor"
  | "exec"
  | "pdf"
  | "image"
  | "kit"
  | "validate"
  | "plan"
  | "run"
  | "trust"
  | "adapters"
  | "skill"
  | "recipes"
  | "watch"
  | "automations"
  | "license"
  | "help";

export type RuntimeCliConfig = {
  command: CliCommand;
  /** First positional argument (e.g. recipe path, adapter id, or `list` sub-verb). */
  positional: string[];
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
  inputs: string[];
  outputSubdir?: string;
  params: Record<string, string | number | boolean>;
  approveDestructive: boolean;
  revoke: boolean;
  list: boolean;
  agent?: string;
  targetDir?: string;
  token?: string;
  tags: string[];
  dryRun: boolean;
  file?: string;
  sha256?: string;
  strategy?: "skip" | "overwrite";
  subdir?: string;
  recursive: boolean;
};

const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "::1"]);

export function isLoopbackHost(host: string): boolean {
  return LOOPBACK_HOSTS.has(host.trim().toLowerCase());
}

function parseTypedValue(valRaw: string): string | number | boolean {
  if (valRaw === "true") return true;
  if (valRaw === "false") return false;
  if (/^-?\d+(?:\.\d+)?$/.test(valRaw)) return Number(valRaw);
  return valRaw;
}

function kebabToCamel(key: string): string {
  return key.replace(/-([a-zA-Z0-9])/g, (_, ch: string) => ch.toUpperCase());
}

function parseParamPair(raw: string): [string, string | number | boolean] {
  const eq = raw.indexOf("=");
  if (eq <= 0) {
    throw new Error(`Invalid --param "${raw}": expected key=value.`);
  }
  const key = raw.slice(0, eq).trim();
  const valRaw = raw.slice(eq + 1);
  return [key, parseTypedValue(valRaw)];
}

const VALID_COMMANDS = new Set<string>([
  "serve",
  "mcp",
  "doctor",
  "exec",
  "pdf",
  "image",
  "kit",
  "validate",
  "plan",
  "run",
  "trust",
  "adapters",
  "skill",
  "recipes",
  "watch",
  "automations",
  "license",
  "help",
]);

export function parseCliArgs(
  argv: readonly string[],
  env: NodeJS.ProcessEnv = process.env,
): RuntimeCliConfig {
  const args = [...argv];
  let command: CliCommand = "serve";
  if (args[0] === "--help" || args[0] === "-h") {
    args.shift();
    command = "help";
  } else if (args[0] && VALID_COMMANDS.has(args[0])) {
    command = args.shift() as CliCommand;
  }

  const positional: string[] = [];
  const dirs: string[] = [];
  const inputs: string[] = [];
  const params: Record<string, string | number | boolean> = {};
  let host = env.DABANG_HOST?.trim() || "127.0.0.1";
  let port = Number(env.DABANG_PORT || 4173);
  let authToken = env.DABANG_AUTH_TOKEN?.trim() || undefined;
  let noOpen = false;
  let presetsPath = env.DABANG_PRESETS_PATH?.trim() || undefined;
  let studioDistDir = env.DABANG_STUDIO_DIST?.trim() || undefined;
  let devProxy = env.DABANG_DEV_PROXY?.trim() || undefined;
  let concurrency = Number(env.DABANG_CONCURRENCY || 1);
  let json = false;
  let outputSubdir: string | undefined;
  let approveDestructive = false;
  let revoke = false;
  let list = false;
  let agent: string | undefined;
  let targetDir: string | undefined;
  let token: string | undefined;
  const tags: string[] = [];
  let dryRun = false;
  let file: string | undefined;
  let sha256: string | undefined;
  let strategy: "skip" | "overwrite" | undefined;
  let subdir: string | undefined;
  let recursive = false;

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
    } else if (flag === "--input" || flag === "-i") {
      inputs.push(next());
    } else if (flag === "--out" || flag === "-o") {
      outputSubdir = next();
    } else if (flag === "--param" || flag === "--opt" || flag === "--option") {
      const [k, v] = parseParamPair(next());
      params[k] = v;
    } else if (flag === "--approve-destructive") {
      approveDestructive = true;
    } else if (flag === "--revoke") {
      revoke = true;
    } else if (flag === "--list") {
      list = true;
    } else if (flag === "--agent") {
      agent = next();
    } else if (flag === "--target") {
      targetDir = path.resolve(next());
    } else if (flag === "--token") {
      token = next();
    } else if (flag === "--tag") {
      tags.push(next());
    } else if (flag === "--dry-run") {
      dryRun = true;
    } else if (flag === "--file" || flag === "-f") {
      file = path.resolve(next());
    } else if (flag === "--sha256") {
      sha256 = next();
    } else if (flag === "--strategy") {
      const val = next();
      if (val !== "skip" && val !== "overwrite") {
        throw new Error(
          `Invalid --strategy "${val}": expected skip or overwrite.`,
        );
      }
      strategy = val;
    } else if (flag === "--subdir") {
      subdir = next();
    } else if (flag === "--recursive" || flag === "-r") {
      recursive = true;
    } else if (flag === "--help" || flag === "-h") {
      command = "help";
    } else if (
      flag.startsWith("--") &&
      (command === "exec" || command === "pdf" || command === "image")
    ) {
      const rawFlag = flag.slice(2);
      const eq = rawFlag.indexOf("=");
      if (eq > 0) {
        const key = kebabToCamel(rawFlag.slice(0, eq));
        params[key] = parseTypedValue(rawFlag.slice(eq + 1));
      } else {
        const key = kebabToCamel(rawFlag);
        const peek = args[i + 1];
        if (peek !== undefined && !peek.startsWith("--")) {
          params[key] = parseTypedValue(args[++i]!);
        } else {
          params[key] = true;
        }
      }
    } else if (!flag.startsWith("-")) {
      positional.push(flag);
    }
  }

  if (dirs.length === 0 && env.DABANG_WORKSPACE_DIR?.trim()) {
    dirs.push(path.resolve(env.DABANG_WORKSPACE_DIR.trim()));
  }
  if (
    dirs.length === 0 &&
    command !== "doctor" &&
    command !== "help" &&
    command !== "trust" &&
    command !== "skill" &&
    command !== "license" &&
    command !== "kit" &&
    command !== "recipes"
  ) {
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
    positional,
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
    inputs,
    outputSubdir,
    params,
    approveDestructive,
    revoke,
    list,
    agent,
    targetDir,
    token,
    tags,
    dryRun,
    file,
    sha256,
    strategy,
    subdir,
    recursive,
  };
}
