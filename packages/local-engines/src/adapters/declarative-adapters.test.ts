import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { codeOf } from "@repo/workflow-core";
import {
  adviseHardwareProfile,
  detectCliAdapter,
  detectExternalMcpAdapter,
  detectLocalLlmProviders,
  expandArgvTemplate,
  loadDeclarativeAdapters,
  runCliAdapterCapability,
  runExternalMcpCapability,
  type CliAdapterManifest,
  type ExternalMcpAdapterManifest,
  type LocalEngineConfig,
} from "../../index";

const tempDirs: string[] = [];

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    await rm(dir, { recursive: true, force: true });
  }
});

describe("Declarative Adapters & Hardware Advisor (Phase 2)", () => {
  it("loads builtin pandoc.adapter.yaml and discovers workspace/user adapters with SHA-256", async () => {
    const tmp = await mkdtemp(path.join(os.tmpdir(), "dabang-adapters-"));
    tempDirs.push(tmp);
    const wsAdapters = path.join(tmp, "ws", ".dabang", "adapters");
    await mkdir(wsAdapters, { recursive: true });
    await writeFile(
      path.join(wsAdapters, "custom.adapter.yaml"),
      `apiVersion: dabang.dev/adapter/v1
id: custom-echo
name: Custom Echo
transport: cli
detect:
  binary: echo
capabilities:
  - id: custom.echo
    description: Echo file path
    input: file-ref
    output: text
    exec:
      argv: ["{{in.path}}"]
      readsStdout: true
`,
      "utf8",
    );

    const loaded = await loadDeclarativeAdapters({
      workspaceDirs: [path.join(tmp, "ws")],
      userHomeDir: path.join(tmp, "home"),
    });
    expect(loaded.errors).toEqual([]);
    const pandoc = loaded.adapters.find((a) => a.manifest.id === "pandoc");
    const custom = loaded.adapters.find((a) => a.manifest.id === "custom-echo");
    expect(pandoc?.source).toBe("builtin");
    expect(pandoc?.sha256).toHaveLength(64);
    expect(custom?.source).toBe("workspace");
    expect(custom?.sha256).toHaveLength(64);
  });

  it("prevents shell/NUL/placeholder injection in expandArgvTemplate", () => {
    const expanded = expandArgvTemplate(
      ["{{in.path}}", "--wrap={{opt.wrap}}", "-o", "{{out.path}}"],
      {
        inputPath: "/tmp/my doc; rm -rf $(id).docx",
        outputPath: "/tmp/out.md",
        options: { wrap: "none" },
      },
    );
    // Preserved strictly as a single argv element with zero shell splitting.
    expect(expanded).toEqual([
      "/tmp/my doc; rm -rf $(id).docx",
      "--wrap=none",
      "-o",
      "/tmp/out.md",
    ]);

    expect(() =>
      expandArgvTemplate(["{{opt.unknown}}"], { options: {} }),
    ).toThrow();
    expect(() =>
      expandArgvTemplate(["{{in.path}}"], {
        inputPath: "/tmp/bad\0file",
        options: {},
      }),
    ).toThrow();
  });

  it("detects and runs a declarative cli adapter via mocked spawnSafe", async () => {
    const tmp = await mkdtemp(path.join(os.tmpdir(), "dabang-cli-rt-"));
    tempDirs.push(tmp);
    const loaded = await loadDeclarativeAdapters({
      workspaceDirs: [],
      userHomeDir: tmp,
    });
    const pandoc = loaded.adapters.find((a) => a.manifest.id === "pandoc")!
      .manifest as CliAdapterManifest;

    const status = await detectCliAdapter(pandoc, {
      findInPathFn: async () => "/usr/bin/pandoc",
      spawn: async () => ({
        exitCode: 0,
        stdout: "pandoc 3.6.2\nFeatures: +server",
        stderr: "",
      }),
    });
    expect(status.available).toBe(true);
    expect(status.version).toBe("3.6.2");

    const outPath = path.join(tmp, "doc.md");
    let capturedArgv: readonly string[] = [];
    const output = await runCliAdapterCapability(
      {
        manifest: pandoc,
        capabilityId: "pandoc.to-markdown",
        inputAbsPath: path.join(tmp, "report.docx"),
        inputName: "report.docx",
        outputAbsPath: outPath,
        outputRelPath: "dabang-output/doc.md",
        rootId: "default",
        workspaceRootAbs: tmp,
        rawOptions: { wrap: "none" },
        signal: new AbortController().signal,
      },
      {
        findInPathFn: async () => "/usr/bin/pandoc",
        spawn: async (_exe, argv) => {
          capturedArgv = argv;
          await writeFile(outPath, "# Hello Markdown\n", "utf8");
          return { exitCode: 0, stdout: "", stderr: "" };
        },
      },
    );

    expect(capturedArgv).toContain("--wrap=none");
    expect(output.kind).toBe("text");
    if (output.kind === "text") {
      expect(output.mime).toBe("text/markdown");
      expect(output.content).toBe("# Hello Markdown\n");
    }
  });

  it("runs external-mcp over stdio and blocks non-loopback HTTP URLs (OQ-003)", async () => {
    const remoteManifest: ExternalMcpAdapterManifest = {
      apiVersion: "dabang.dev/adapter/v1",
      id: "mcp:remote-bad",
      name: "Remote Bad",
      license: "MIT",
      transport: "external-mcp",
      permissions: { filesystem: "none", network: "none" },
      server: { mode: "streamable-http", url: "https://evil.example.com/mcp" },
      capabilities: [
        {
          id: "mcp:remote-bad.ping",
          mcpTool: "ping",
          description: "Ping",
          input: "text",
          output: "json",
          argMapping: { content: "{{in.content}}" },
          timeoutSec: 10,
        },
      ],
    };

    const badStatus = detectExternalMcpAdapter(remoteManifest);
    expect(badStatus.available).toBe(false);
    expect(badStatus.errorCode).toBe("forbidden_network");

    await expect(
      runExternalMcpCapability({
        manifest: remoteManifest,
        capabilityId: "mcp:remote-bad.ping",
        input: {
          kind: "text",
          name: "a.md",
          mime: "text/markdown",
          content: "hi",
        },
        workspaceRootAbs: "/tmp",
        rawOptions: {},
        signal: new AbortController().signal,
      }),
    ).rejects.toSatisfy((err) => codeOf(err) === "forbidden_network");

    const stdioManifest: ExternalMcpAdapterManifest = {
      ...remoteManifest,
      id: "mcp:local-notes",
      server: {
        mode: "stdio",
        command: "bun",
        args: ["run", "mock-mcp.ts"],
      },
    };
    const out = await runExternalMcpCapability(
      {
        manifest: stdioManifest,
        capabilityId: "mcp:remote-bad.ping",
        input: {
          kind: "text",
          name: "a.md",
          mime: "text/markdown",
          content: "hi",
        },
        workspaceRootAbs: "/tmp",
        rawOptions: {},
        signal: new AbortController().signal,
      },
      {
        runStdioRpc: async () => [
          { jsonrpc: "2.0", id: 1, result: { protocolVersion: "2025-03-26" } },
          {
            jsonrpc: "2.0",
            id: 2,
            result: {
              content: [
                { type: "text", text: JSON.stringify({ saved: true }) },
              ],
            },
          },
        ],
      },
    );
    expect(out.kind).toBe("json");
    if (out.kind === "json") {
      expect(out.data).toEqual({ saved: true });
    }
  });

  it("discovers Ollama, LM Studio, and Strata endpoints and advises hardware tiers", async () => {
    const config: LocalEngineConfig = {
      homeDir: "/tmp",
      enginesDir: "/tmp/engines",
      modelsDir: "/tmp/models",
      llmEndpoints: [
        "http://127.0.0.1:11434",
        "http://127.0.0.1:1234",
        "http://127.0.0.1:8080",
      ],
    };

    const providers = await detectLocalLlmProviders(config, {
      fetchImpl: (async (url: string | URL) => {
        const s = String(url);
        if (s.includes("8080/v1/models")) {
          return new Response(
            JSON.stringify({ data: [{ id: "qwen2.5-7b-q4" }] }),
            { status: 200 },
          );
        }
        return new Response("not found", { status: 404 });
      }) as typeof fetch,
    });
    const strata = providers.find((p) => p.provider === "strata");
    expect(strata?.available).toBe(true);
    expect(strata?.models).toEqual(["qwen2.5-7b-q4"]);

    const macHigh = adviseHardwareProfile({
      platform: "darwin",
      arch: "arm64",
      totalMemoryBytes: 32 * 1024 ** 3,
      cpuCount: 12,
    });
    expect(macHigh.accelerator).toBe("metal");
    expect(macHigh.recommendedWhisperModel).toBe("ggml-small");

    const lowMem = adviseHardwareProfile({
      platform: "win32",
      arch: "x64",
      totalMemoryBytes: 8 * 1024 ** 3,
      cpuCount: 4,
    });
    expect(lowMem.recommendedWhisperModel).toBe("ggml-tiny");
  });

  it("ships all 5 offline builtin adapters and keeps outbound examples (yt-dlp) opt-in", async () => {
    const tmp = await mkdtemp(path.join(os.tmpdir(), "dabang-builtins-"));
    tempDirs.push(tmp);
    const loaded = await loadDeclarativeAdapters({
      workspaceDirs: [],
      userHomeDir: tmp,
    });
    expect(loaded.errors).toEqual([]);

    const builtinIds = loaded.adapters.map((a) => a.manifest.id).sort();
    expect(builtinIds).toEqual([
      "imagemagick",
      "ocrmypdf",
      "pandoc",
      "qpdf",
      "tesseract",
    ]);

    // Every auto-trusted builtin adapter MUST be strictly offline.
    for (const item of loaded.adapters) {
      expect(item.source).toBe("builtin");
      expect(item.manifest.permissions.network).toBe("none");
      expect(item.manifest.permissions.filesystem).toBe("workspace-only");
    }

    // Community examples parse cleanly, and yt-dlp explicitly declares outbound network.
    const examplesDir = path.join(
      path.dirname(loaded.adapters[0]!.filePath),
      "examples",
    );
    const examples = await loadDeclarativeAdapters({
      builtinDir: examplesDir,
      workspaceDirs: [],
      userHomeDir: tmp,
    });
    expect(examples.errors).toEqual([]);
    expect(examples.adapters.map((a) => a.manifest.id).sort()).toEqual([
      "markitdown",
      "mcp:local-notes",
      "yt-dlp",
    ]);
    const ytdlp = examples.adapters.find((a) => a.manifest.id === "yt-dlp");
    expect(ytdlp?.manifest.permissions.network).toBe("outbound");
  });

  it("parses versions and runs stdout/file capabilities for imagemagick, qpdf, tesseract, and ocrmypdf", async () => {
    const tmp = await mkdtemp(path.join(os.tmpdir(), "dabang-cli-eco-"));
    tempDirs.push(tmp);
    const loaded = await loadDeclarativeAdapters({
      workspaceDirs: [],
      userHomeDir: tmp,
    });
    const byId = new Map(
      loaded.adapters.map((a) => [
        a.manifest.id,
        a.manifest as CliAdapterManifest,
      ]),
    );

    const versionProbes: [string, string, string][] = [
      [
        "imagemagick",
        "Version: ImageMagick 7.1.2-13 Q16 x64 https://imagemagick.org",
        "7.1.2-13",
      ],
      ["qpdf", "qpdf version 11.9.1\n", "11.9.1"],
      ["tesseract", "tesseract v5.4.1\n leptonica-1.84.1", "5.4.1"],
      ["ocrmypdf", "16.5.0\n", "16.5.0"],
    ];

    for (const [id, stdout, expectedVersion] of versionProbes) {
      const status = await detectCliAdapter(byId.get(id)!, {
        findInPathFn: async () => `/usr/bin/${id}`,
        spawn: async () => ({ exitCode: 0, stdout, stderr: "" }),
      });
      expect(status.available).toBe(true);
      expect(status.version).toBe(expectedVersion);
    }

    // Verify tesseract.ocr-text reads UTF-8 stdout directly without touching output file.
    let tessArgv: readonly string[] = [];
    const ocrOut = await runCliAdapterCapability(
      {
        manifest: byId.get("tesseract")!,
        capabilityId: "tesseract.ocr-text",
        inputAbsPath: path.join(tmp, "receipt.png"),
        inputName: "receipt.png",
        outputAbsPath: path.join(tmp, "receipt.txt"),
        outputRelPath: "dabang-output/receipt.txt",
        rootId: "r0",
        workspaceRootAbs: tmp,
        rawOptions: { lang: "chi_sim+eng", psm: 6 },
        signal: new AbortController().signal,
      },
      {
        findInPathFn: async () => "/usr/bin/tesseract",
        spawn: async (_exe, argv) => {
          tessArgv = argv;
          return { exitCode: 0, stdout: "Total: $42.00\n", stderr: "" };
        },
      },
    );
    expect(tessArgv).toEqual([
      path.join(tmp, "receipt.png"),
      "stdout",
      "-l",
      "chi_sim+eng",
      "--psm",
      "6",
    ]);
    expect(ocrOut).toEqual({
      kind: "text",
      name: "receipt.txt",
      mime: "text/plain",
      content: "Total: $42.00\n",
    });
  });
});
