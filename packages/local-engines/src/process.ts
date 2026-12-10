import { spawn, type ChildProcess } from "node:child_process";
import { access, constants } from "node:fs/promises";
import path from "node:path";
import { failure } from "@repo/workflow-core";

export type SpawnSafeOptions = {
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  signal?: AbortSignal;
  killGraceMs?: number;
  timeoutMs?: number;
  stdin?: string;
  onStdoutLine?: (line: string) => void;
  onStderrLine?: (line: string) => void;
};

export type SpawnSafeResult = {
  exitCode: number;
  stdout: string;
  stderr: string;
};

const activeChildren = new Set<ChildProcess>();
let shutdownHookInstalled = false;

export function terminateActiveChildren(): void {
  for (const child of activeChildren) {
    try {
      child.kill("SIGTERM");
    } catch {
      // Ignore already-exited child.
    }
  }
}

function installShutdownHook(): void {
  if (shutdownHookInstalled) return;
  shutdownHookInstalled = true;
  process.once("exit", terminateActiveChildren);
}

function forwardLines(
  buffer: { rest: string },
  chunk: string,
  onLine?: (line: string) => void,
): void {
  if (!onLine) return;
  buffer.rest += chunk;
  const lines = buffer.rest.split(/\r?\n|\r/);
  buffer.rest = lines.pop() ?? "";
  for (const line of lines) {
    if (line.length > 0) onLine(line);
  }
}

/**
 * Spawns a native executable strictly via argv array (`shell: false`),
 * eliminating shell injection and guaranteeing child cleanup on AbortSignal.
 */
export function spawnSafe(
  executable: string,
  argv: readonly string[],
  options: SpawnSafeOptions = {},
): Promise<SpawnSafeResult> {
  if (process.platform === "win32" && /\.(cmd|bat)$/i.test(executable)) {
    return Promise.reject(
      new Error(
        "Windows .cmd/.bat scripts are not allowed; use a native .exe executable",
      ),
    );
  }
  if (options.signal?.aborted) {
    return Promise.reject(failure("cancelled"));
  }
  installShutdownHook();

  return new Promise<SpawnSafeResult>((resolve, reject) => {
    const child = spawn(executable, [...argv], {
      cwd: options.cwd,
      env: options.env ?? process.env,
      shell: false,
      stdio: [options.stdin !== undefined ? "pipe" : "ignore", "pipe", "pipe"],
      windowsHide: true,
    });

    if (options.stdin !== undefined && child.stdin) {
      child.stdin.write(options.stdin);
      child.stdin.end();
    }

    activeChildren.add(child);
    let stdout = "";
    let stderr = "";
    const outBuf = { rest: "" };
    const errBuf = { rest: "" };
    let aborted = false;
    let timedOut = false;
    let killTimer: ReturnType<typeof setTimeout> | null = null;
    let timeoutTimer: ReturnType<typeof setTimeout> | null = null;

    const cleanup = () => {
      activeChildren.delete(child);
      if (killTimer) {
        clearTimeout(killTimer);
        killTimer = null;
      }
      if (timeoutTimer) {
        clearTimeout(timeoutTimer);
        timeoutTimer = null;
      }
      options.signal?.removeEventListener("abort", onAbort);
    };

    const terminateChild = () => {
      try {
        child.kill("SIGTERM");
      } catch {
        // Child may already have exited.
      }
      const grace = options.killGraceMs ?? 3000;
      killTimer = setTimeout(() => {
        try {
          child.kill("SIGKILL");
        } catch {
          // Ignore.
        }
      }, grace);
      killTimer.unref?.();
    };

    const onAbort = () => {
      aborted = true;
      terminateChild();
    };

    if (options.timeoutMs && options.timeoutMs > 0) {
      timeoutTimer = setTimeout(() => {
        timedOut = true;
        terminateChild();
      }, options.timeoutMs);
      timeoutTimer.unref?.();
    }

    options.signal?.addEventListener("abort", onAbort, { once: true });

    child.stdout?.setEncoding("utf8");
    child.stdout?.on("data", (chunk: string) => {
      stdout += chunk;
      forwardLines(outBuf, chunk, options.onStdoutLine);
    });

    child.stderr?.setEncoding("utf8");
    child.stderr?.on("data", (chunk: string) => {
      stderr += chunk;
      forwardLines(errBuf, chunk, options.onStderrLine);
    });

    child.on("error", (err) => {
      cleanup();
      if (aborted) {
        reject(failure("cancelled"));
        return;
      }
      if ((err as NodeJS.ErrnoException).code === "ENOENT") {
        reject(failure("engine_missing"));
        return;
      }
      reject(failure("process_failed"));
    });

    child.on("close", (code) => {
      if (outBuf.rest) options.onStdoutLine?.(outBuf.rest);
      if (errBuf.rest) options.onStderrLine?.(errBuf.rest);
      cleanup();
      if (aborted || options.signal?.aborted) {
        reject(failure("cancelled"));
        return;
      }
      if (timedOut) {
        reject(failure("process_failed"));
        return;
      }
      resolve({ exitCode: code ?? -1, stdout, stderr });
    });
  });
}

export async function isExecutableFile(filePath: string): Promise<boolean> {
  try {
    await access(
      filePath,
      process.platform === "win32" ? constants.F_OK : constants.X_OK,
    );
    return true;
  } catch {
    return false;
  }
}

export async function findInPath(
  names: readonly string[],
  env: NodeJS.ProcessEnv = process.env,
): Promise<string | null> {
  const pathEnv = env.PATH ?? env.Path ?? "";
  const dirs = pathEnv.split(path.delimiter).filter(Boolean);
  const exts = process.platform === "win32" ? [".exe"] : [""];

  for (const dir of dirs) {
    for (const name of names) {
      for (const ext of exts) {
        const candidate = path.join(
          dir,
          ext && !name.toLowerCase().endsWith(ext.toLowerCase())
            ? `${name}${ext}`
            : name,
        );
        if (await isExecutableFile(candidate)) {
          return candidate;
        }
      }
    }
  }
  return null;
}
