import { PassThrough } from "node:stream";
import { symlinkSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { codeOf } from "@repo/workflow-core";
import type { LocalEngineConfig } from "@repo/local-engines";
import { downloadContentDisposition } from "./server/app";
import {
  DabangMcpServer,
  McpRegistryBridge,
  WorkspaceGuard,
  createLocalRuntimeApp,
  parseCliArgs,
  runMcpStdio,
  verifyOfflineProToken,
} from "../index";

const tempDirs: string[] = [];

async function makeTempDir(prefix = "dabang-rt-"): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  // Remove workspaces before their link targets instead of racing both removals.
  for (const dir of tempDirs.splice(0)) {
    await rm(dir, { recursive: true, force: true });
  }
});

function makeEngineConfig(homeDir: string): LocalEngineConfig {
  return {
    homeDir,
    enginesDir: path.join(homeDir, "engines"),
    modelsDir: path.join(homeDir, "models"),
    llmEndpoints: ["http://127.0.0.1:11434"],
  };
}

function makeMockMediaDeps() {
  const sampleSrt = [
    "1",
    "00:00:00,000 --> 00:00:02,000",
    "Hello Dabang Local",
    "",
  ].join("\n");

  return {
    ffmpeg: {
      findInPath: async () => "/usr/bin/ffmpeg",
      isExecutable: async () => true,
      spawn: async (_exe: string, argv: readonly string[]) => {
        if (argv.includes("-version")) {
          return { exitCode: 0, stdout: "ffmpeg version 7.1", stderr: "" };
        }
        const outPath = argv[argv.length - 1]!;
        await writeFile(outPath, "RIFFfakewav");
        return { exitCode: 0, stdout: "", stderr: "" };
      },
    },
    whisper: {
      findInPath: async () => "/usr/bin/whisper-cli",
      isExecutable: async () => true,
      spawn: async (
        _exe: string,
        argv: readonly string[],
        opts?: { onStderrLine?: (line: string) => void },
      ) => {
        if (argv.includes("--help")) {
          return { exitCode: 0, stdout: "whisper.cpp metal", stderr: "" };
        }
        const ofIdx = argv.indexOf("-of");
        const prefix = argv[ofIdx + 1]!;
        const isVtt = argv.includes("--output-vtt");
        opts?.onStderrLine?.(
          "whisper_print_progress_callback: progress =  50%",
        );
        await writeFile(
          `${prefix}.${isVtt ? "vtt" : "srt"}`,
          sampleSrt,
          "utf8",
        );
        return { exitCode: 0, stdout: "", stderr: "" };
      },
    },
    ollama: {
      fetchImpl: (async (url: string | URL) => {
        const s = String(url);
        if (s.endsWith("/api/tags")) {
          return new Response(
            JSON.stringify({ models: [{ name: "qwen2.5:7b" }] }),
            { status: 200 },
          );
        }
        if (s.endsWith("/v1/chat/completions")) {
          return new Response(
            JSON.stringify({
              choices: [{ message: { content: '{"1":"你好 Dabang Local"}' } }],
            }),
            { status: 200 },
          );
        }
        return new Response(null, { status: 404 });
      }) as unknown as typeof fetch,
    },
  };
}

describe("CLI security & WorkspaceGuard", () => {
  it("rejects drive-relative and alternate data stream paths for reads and writes", async () => {
    const guard = await WorkspaceGuard.create([await makeTempDir()]);
    for (const rel of [
      "C:foo",
      "c:foo",
      "file.txt:ads",
      "nested/file.txt:ads",
    ]) {
      await expect(guard.resolveRead(rel)).rejects.toThrow(
        "wf:path_outside_workspace",
      );
      await expect(guard.resolveWrite(rel)).rejects.toThrow(
        "wf:path_outside_workspace",
      );
    }
  });

  it("refuses binding to non-loopback host without explicit auth token", () => {
    expect(() =>
      parseCliArgs(["serve", "--host", "0.0.0.0", "--dir", "/tmp"], {}),
    ).toThrow(/requires --auth-token/i);

    const ok = parseCliArgs(
      [
        "serve",
        "--host",
        "0.0.0.0",
        "--auth-token",
        "secret123",
        "--dir",
        "/tmp",
      ],
      {},
    );
    expect(ok.host).toBe("0.0.0.0");
    expect(ok.authToken).toBe("secret123");
  });

  it("blocks path traversal, absolute paths, null bytes, and symlink escapes", async () => {
    const wsDir = await makeTempDir("dabang-ws-");
    const outsideDir = await makeTempDir("dabang-out-");
    await writeFile(path.join(wsDir, "ok.mp4"), "video");
    await writeFile(path.join(outsideDir, "secret.txt"), "top-secret");
    // Directory junctions exercise real escape detection without Windows symlink privileges.
    // Finish fixture creation before assertions or cleanup can run.
    symlinkSync(
      outsideDir,
      path.join(wsDir, "escape-dir"),
      process.platform === "win32" ? "junction" : "dir",
    );

    const guard = await WorkspaceGuard.create([wsDir]);

    const ok = await guard.resolveRead("ok.mp4");
    expect(ok.relPath).toBe("ok.mp4");

    for (const bad of [
      "../secret.txt",
      "/etc/passwd",
      "ok.mp4\0.txt",
      "escape-dir/secret.txt",
    ]) {
      let caught: unknown;
      try {
        await guard.resolveRead(bad);
      } catch (err) {
        caught = err;
      }
      expect(codeOf(caught), `should block ${bad}`).toBe(
        "path_outside_workspace",
      );
    }

    let writeCaught: unknown;
    try {
      await guard.resolveWrite("escape-dir/pwned.txt");
    } catch (err) {
      writeCaught = err;
    }
    expect(codeOf(writeCaught)).toBe("path_outside_workspace");

    // Listing should hide symlink escapes outside root.
    const listed = await guard.listFiles();
    expect(listed.map((f) => f.name)).toEqual(["ok.mp4"]);
  });

  it("blocks file symlink escapes when symlink creation is permitted", async (context) => {
    const wsDir = await makeTempDir("dabang-ws-");
    const outsideDir = await makeTempDir("dabang-out-");
    await writeFile(path.join(outsideDir, "secret.txt"), "top-secret");
    try {
      symlinkSync(
        path.join(outsideDir, "secret.txt"),
        path.join(wsDir, "escape-link.txt"),
        "file",
      );
    } catch (err) {
      if (
        process.platform === "win32" &&
        (err as NodeJS.ErrnoException).code === "EPERM"
      ) {
        context.skip(
          "Windows file symlinks require Administrator or Developer Mode privileges",
        );
      }
      throw err;
    }

    const guard = await WorkspaceGuard.create([wsDir]);
    for (const resolve of [
      () => guard.resolveRead("escape-link.txt"),
      () => guard.resolveWrite("escape-link.txt"),
    ]) {
      await expect(resolve()).rejects.toSatisfy(
        (err: unknown) => codeOf(err) === "path_outside_workspace",
      );
    }
    expect(await guard.listFiles()).toEqual([]);
  });
});

describe("Hono HTTP/SSE API & security middleware", () => {
  it("sanitizes download filenames and prevents MIME sniffing", async () => {
    const unsafe = 'a"\\\r\n\0\x7f文件.txt';
    const disposition = downloadContentDisposition(unsafe);
    expect(disposition).toBe(
      `attachment; filename="a.txt"; filename*=UTF-8''${encodeURIComponent(unsafe)}`,
    );
    expect(downloadContentDisposition("'()*")).toContain(
      "filename*=UTF-8''%27%28%29%2A",
    );
    const wsDir = await makeTempDir();
    const name = "文件 name.txt";
    await writeFile(path.join(wsDir, name), "download");
    const bundle = createLocalRuntimeApp({
      workspace: await WorkspaceGuard.create([wsDir]),
      engineConfig: makeEngineConfig(await makeTempDir()),
      host: "127.0.0.1",
      port: 4173,
      authToken: "download-token",
      deps: makeMockMediaDeps(),
    });
    const response = await bundle.app.request(
      `http://127.0.0.1:4173/api/v1/workspace/download?path=${encodeURIComponent(name)}`,
      {
        headers: {
          host: "127.0.0.1:4173",
          authorization: "Bearer download-token",
        },
      },
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(response.headers.get("content-disposition")).toBe(
      downloadContentDisposition(name),
    );
    expect(await response.text()).toBe("download");
  });

  it("enforces bearer token, Host header, and Origin allowlist", async () => {
    const wsDir = await makeTempDir();
    const homeDir = await makeTempDir();
    const studioDist = await makeTempDir();
    await writeFile(
      path.join(studioDist, "index.html"),
      "<html><head><title>Studio</title></head><body>ok</body></html>",
    );

    const guard = await WorkspaceGuard.create([wsDir]);
    const bundle = createLocalRuntimeApp({
      workspace: guard,
      engineConfig: makeEngineConfig(homeDir),
      host: "127.0.0.1",
      port: 4173,
      authToken: "test-session-token",
      studioDistDir: studioDist,
      deps: makeMockMediaDeps(),
    });

    // Missing token -> 401
    const noAuth = await bundle.app.request(
      "http://127.0.0.1:4173/api/v1/runtime/info",
      { headers: { host: "127.0.0.1:4173" } },
    );
    expect(noAuth.status).toBe(401);

    // DNS rebinding Host -> 403
    const badHost = await bundle.app.request(
      "http://127.0.0.1:4173/api/v1/runtime/info",
      {
        headers: {
          host: "evil.attacker.com",
          authorization: "Bearer test-session-token",
        },
      },
    );
    expect(badHost.status).toBe(403);

    // Cross-origin -> 403
    const badOrigin = await bundle.app.request(
      "http://127.0.0.1:4173/api/v1/runtime/info",
      {
        headers: {
          host: "127.0.0.1:4173",
          origin: "https://evil.example",
          authorization: "Bearer test-session-token",
        },
      },
    );
    expect(badOrigin.status).toBe(403);

    // Valid auth -> 200
    const ok = await bundle.app.request(
      "http://127.0.0.1:4173/api/v1/runtime/info",
      {
        headers: {
          host: "127.0.0.1:4173",
          authorization: "Bearer test-session-token",
        },
      },
    );
    expect(ok.status).toBe(200);
    const info = (await ok.json()) as { mode: string; roots: unknown[] };
    expect(info.mode).toBe("native-local");
    expect(info.roots).toHaveLength(1);

    // Studio index.html gets local-runtime meta tag injected
    const htmlRes = await bundle.app.request("http://127.0.0.1:4173/");
    expect(htmlRes.status).toBe(200);
    expect(await htmlRes.text()).toContain(
      '<meta name="dabang-runtime" content="local">',
    );
  });

  it("runs video-subtitles-translate end-to-end via /api/v1/jobs and streams SSE events", async () => {
    const wsDir = await makeTempDir();
    const homeDir = await makeTempDir();
    await writeFile(path.join(wsDir, "clip.mp4"), "fake-mp4");
    const modelsDir = path.join(homeDir, "models", "whisper");
    await mkdir(modelsDir, { recursive: true });
    await writeFile(path.join(modelsDir, "ggml-small.bin"), "fake-model");

    const guard = await WorkspaceGuard.create([wsDir]);
    const bundle = createLocalRuntimeApp({
      workspace: guard,
      engineConfig: makeEngineConfig(homeDir),
      host: "127.0.0.1",
      port: 4173,
      authToken: "tok",
      deps: makeMockMediaDeps(),
    });

    const createRes = await bundle.app.request(
      "http://127.0.0.1:4173/api/v1/jobs",
      {
        method: "POST",
        headers: {
          host: "127.0.0.1:4173",
          authorization: "Bearer tok",
          "content-type": "application/json",
        },
        body: JSON.stringify({
          targetType: "template",
          targetId: "video-subtitles-translate",
          inputs: [{ relPath: "clip.mp4" }],
          options: { targetLanguage: "Simplified Chinese", bilingual: true },
        }),
      },
    );
    expect(createRes.status).toBe(202);
    const { jobId } = (await createRes.json()) as { jobId: string };

    const sseRes = await bundle.app.request(
      `http://127.0.0.1:4173/api/v1/jobs/${jobId}/events?token=tok`,
      { headers: { host: "127.0.0.1:4173" } },
    );
    expect(sseRes.status).toBe(200);
    const sseBody = await sseRes.text();
    expect(sseBody).toContain("event: item-done");
    expect(sseBody).toContain("event: job-done");

    const translatedFile = path.join(
      wsDir,
      "dabang-output",
      jobId,
      "clip.translated.srt",
    );
    const content = await readFile(translatedFile, "utf8");
    expect(content).toContain("Hello Dabang Local\n你好 Dabang Local");
  });
});

describe("Built-in MCP Server (stdio & Streamable HTTP)", () => {
  it("lists tools with JSON Schema, runs OQ-003 image optimize & media template, and blocks traversal", async () => {
    const wsDir = await makeTempDir();
    const homeDir = await makeTempDir();
    const png1x1 = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
      "base64",
    );
    await writeFile(path.join(wsDir, "sample.png"), png1x1);

    const guard = await WorkspaceGuard.create([wsDir]);
    const bundle = createLocalRuntimeApp({
      workspace: guard,
      engineConfig: makeEngineConfig(homeDir),
      host: "127.0.0.1",
      port: 4173,
      authToken: "mcp-tok",
      deps: makeMockMediaDeps(),
    });

    // 1) Streamable HTTP /mcp tools/list
    const listRes = await bundle.app.request("http://127.0.0.1:4173/mcp", {
      method: "POST",
      headers: {
        host: "127.0.0.1:4173",
        authorization: "Bearer mcp-tok",
        "content-type": "application/json",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    });
    expect(listRes.status).toBe(200);
    const listJson = (await listRes.json()) as {
      result: { tools: { name: string }[] };
    };
    const toolNames = listJson.result.tools.map((t) => t.name);
    expect(toolNames).toContain("dabang_list_workspace_files");
    expect(toolNames).toContain("dabang_image_optimize_wasm");
    expect(toolNames).toContain("dabang_image_strip_exif");
    expect(toolNames).toContain("workflow_video_subtitles_translate");

    // 2) Stdio MCP round-trip: initialize + image optimize + path traversal block
    const bridge = new McpRegistryBridge(
      guard,
      makeEngineConfig(homeDir),
      new Map(),
      makeMockMediaDeps(),
    );
    const mcpServer = new DabangMcpServer(bridge);

    const stdin = new PassThrough();
    const stdout = new PassThrough();
    const stderr = new PassThrough();
    let stdoutText = "";
    stdout.on("data", (chunk) => {
      stdoutText += String(chunk);
    });

    const done = runMcpStdio(mcpServer, {
      input: stdin,
      output: stdout,
      err: stderr,
    });

    stdin.write(
      `${JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize" })}\n`,
    );
    stdin.write(
      `${JSON.stringify({
        jsonrpc: "2.0",
        id: 2,
        method: "tools/call",
        params: {
          name: "dabang_image_optimize_wasm",
          arguments: { inputPath: "sample.png", targetWidth: 64, quality: 80 },
        },
      })}\n`,
    );
    stdin.write(
      `${JSON.stringify({
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: {
          name: "dabang_image_strip_exif",
          arguments: { inputPath: "../../etc/passwd" },
        },
      })}\n`,
    );
    stdin.end();
    await done;

    const lines = stdoutText
      .trim()
      .split("\n")
      .map(
        (line) =>
          JSON.parse(line) as {
            id: number;
            result?: { isError?: boolean; content?: { text: string }[] };
          },
      );

    expect(lines).toHaveLength(3);
    expect(lines[0]?.id).toBe(1);

    const optPayload = JSON.parse(lines[1]!.result!.content![0]!.text) as {
      ok: boolean;
      outputs: { relPath: string }[];
    };
    expect(optPayload.ok).toBe(true);
    expect(optPayload.outputs[0]?.relPath).toMatch(/sample\.webp$/);

    expect(lines[2]?.result?.isError).toBe(true);
    expect(lines[2]?.result?.content?.[0]?.text).toContain(
      "path_outside_workspace",
    );
  });
});

describe("Offline ES256 Pro license verification (017 compatible)", () => {
  it("verifies a valid P-256 ES256 token offline and rejects tampered tokens", async () => {
    const keyPair = await crypto.subtle.generateKey(
      { name: "ECDSA", namedCurve: "P-256" },
      true,
      ["sign", "verify"],
    );
    const pubJwk = await crypto.subtle.exportKey("jwk", keyPair.publicKey);
    const header = Buffer.from(
      JSON.stringify({ alg: "ES256", kid: "k1" }),
    ).toString("base64url");
    const payload = Buffer.from(
      JSON.stringify({
        v: 1,
        key: "DB-PRO-TEST",
        instanceId: "local-1",
        productId: "pro",
        mode: "prod",
        iat: 1700000000,
      }),
    ).toString("base64url");
    const sigBuf = await crypto.subtle.sign(
      { name: "ECDSA", hash: "SHA-256" },
      keyPair.privateKey,
      new TextEncoder().encode(`${header}.${payload}`),
    );
    const token = `${header}.${payload}.${Buffer.from(sigBuf).toString("base64url")}`;

    const verified = await verifyOfflineProToken(
      token,
      [{ ...pubJwk, kid: "k1" }],
      "prod",
    );
    expect(verified).toMatchObject({
      tier: "pro",
      mode: "prod",
      instanceId: "local-1",
    });

    const tampered = await verifyOfflineProToken(
      `${token}x`,
      [{ ...pubJwk, kid: "k1" }],
      "prod",
    );
    expect(tampered.tier).toBe("free");
  });
});

describe("Background EngineDownloadManager & Streaming /api/v1/llm/chat", () => {
  it("runs model download asynchronously (202), reports activeDownloads, and cancels only on explicit cancel", async () => {
    const wsDir = await makeTempDir();
    const homeDir = await makeTempDir();
    const guard = await WorkspaceGuard.create([wsDir]);

    // Simulate a slow stream that stays open until aborted.
    let aborted = false;
    let resolveStarted!: () => void;
    const fetchStarted = new Promise<void>((r) => {
      resolveStarted = r;
    });
    const slowFetch = (async (_url: string | URL, init?: RequestInit) => {
      resolveStarted();
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new Uint8Array(1024));
          init?.signal?.addEventListener("abort", () => {
            aborted = true;
            try {
              controller.error(new DOMException("Aborted", "AbortError"));
            } catch {
              // ignore
            }
          });
        },
      });
      return new Response(stream, {
        status: 200,
        headers: { "content-length": "4096" },
      });
    }) as unknown as typeof fetch;

    const bundle = createLocalRuntimeApp({
      workspace: guard,
      engineConfig: makeEngineConfig(homeDir),
      host: "127.0.0.1",
      port: 4173,
      authToken: "dl-tok",
      deps: {
        ...makeMockMediaDeps(),
        whisper: {
          ...makeMockMediaDeps().whisper,
          fetchImpl: slowFetch,
        },
      },
    });

    const startRes = await bundle.app.request(
      "http://127.0.0.1:4173/api/v1/engines/whisper-cpp/install",
      {
        method: "POST",
        headers: {
          host: "127.0.0.1:4173",
          authorization: "Bearer dl-tok",
          "content-type": "application/json",
        },
        body: JSON.stringify({ assetId: "ggml-tiny" }),
      },
    );
    expect(startRes.status).toBe(202);
    await fetchStarted;

    // Even after POST response completes, download remains active in GET /api/v1/engines.
    const enginesRes = await bundle.app.request(
      "http://127.0.0.1:4173/api/v1/engines",
      {
        headers: {
          host: "127.0.0.1:4173",
          authorization: "Bearer dl-tok",
        },
      },
    );
    const enginesJson = (await enginesRes.json()) as {
      activeDownloads: { assetId: string; status: string }[];
    };
    expect(
      enginesJson.activeDownloads.find((d) => d.assetId === "ggml-tiny")
        ?.status,
    ).toBe("downloading");
    expect(aborted).toBe(false);

    // Explicit cancel aborts the download.
    const cancelRes = await bundle.app.request(
      "http://127.0.0.1:4173/api/v1/engines/downloads/ggml-tiny/cancel",
      {
        method: "POST",
        headers: {
          host: "127.0.0.1:4173",
          authorization: "Bearer dl-tok",
        },
      },
    );
    expect(cancelRes.status).toBe(200);
    await bundle.downloads.waitFor("ggml-tiny");
    expect(aborted).toBe(true);
    expect(bundle.downloads.get("ggml-tiny")?.status).toBe("cancelled");
  });

  it("streams local Ollama chat completions over SSE and blocks non-allowlisted endpoints", async () => {
    const wsDir = await makeTempDir();
    const homeDir = await makeTempDir();
    const guard = await WorkspaceGuard.create([wsDir]);

    const streamingFetch = (async (url: string | URL) => {
      const s = String(url);
      if (s.endsWith("/api/tags")) {
        return new Response(
          JSON.stringify({ models: [{ name: "qwen2.5:7b" }] }),
          { status: 200 },
        );
      }
      if (s.endsWith("/v1/chat/completions")) {
        const sse = [
          'data: {"choices":[{"delta":{"content":"Hello "}}]}\n\n',
          'data: {"choices":[{"delta":{"content":"Ollama!"}}]}\n\n',
          "data: [DONE]\n\n",
        ].join("");
        return new Response(sse, {
          status: 200,
          headers: { "content-type": "text/event-stream" },
        });
      }
      return new Response(null, { status: 404 });
    }) as unknown as typeof fetch;

    const bundle = createLocalRuntimeApp({
      workspace: guard,
      engineConfig: makeEngineConfig(homeDir),
      host: "127.0.0.1",
      port: 4173,
      authToken: "chat-tok",
      deps: {
        ...makeMockMediaDeps(),
        ollama: { fetchImpl: streamingFetch },
      },
    });

    // Reject SSRF external endpoint
    const blocked = await bundle.app.request(
      "http://127.0.0.1:4173/api/v1/llm/chat",
      {
        method: "POST",
        headers: {
          host: "127.0.0.1:4173",
          authorization: "Bearer chat-tok",
          "content-type": "application/json",
        },
        body: JSON.stringify({
          model: "qwen2.5:7b",
          endpoint: "https://evil.example.com",
          messages: [{ role: "user", content: "hi" }],
        }),
      },
    );
    expect(blocked.status).toBe(403);

    // Valid local Ollama stream
    const okRes = await bundle.app.request(
      "http://127.0.0.1:4173/api/v1/llm/chat",
      {
        method: "POST",
        headers: {
          host: "127.0.0.1:4173",
          authorization: "Bearer chat-tok",
          "content-type": "application/json",
        },
        body: JSON.stringify({
          model: "qwen2.5:7b",
          messages: [{ role: "user", content: "hi" }],
        }),
      },
    );
    expect(okRes.status).toBe(200);
    const text = await okRes.text();
    expect(text).toContain('"delta":"Hello "');
    expect(text).toContain('"delta":"Ollama!"');
    expect(text).toContain('"done":true');
  });
});
