import { createHash } from "node:crypto";
import * as fs from "node:fs/promises";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { codeOf } from "@repo/workflow-core";
import {
  NATIVE_CAPABILITY_DESCRIPTORS,
  detectFfmpeg,
  detectOllamaCompat,
  detectWhisperCpp,
  downloadVerifiedAsset,
  escapeFfmpegSubtitlesFilterPath,
  extractAudioWithFfmpeg,
  findInPath,
  formatSubtitles,
  isAllowlistedLlmEndpoint,
  loadLocalEngineConfig,
  muxSubtitlesWithFfmpeg,
  optimizeImageToWebpNative,
  parseBatchTranslationJson,
  parseSubtitles,
  spawnSafe,
  stripImageMetadataNative,
  summarizeTranscriptLocal,
  transcodeWithFfmpeg,
  transcribeWithWhisper,
  translateSubtitlesLocal,
  type LocalEngineConfig,
  type ManagedAssetSpec,
} from "../index";

vi.mock("node:fs/promises", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs/promises")>();
  return { ...actual, realpath: vi.fn(actual.realpath) };
});

const tempDirs: string[] = [];

async function makeTempDir(): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), "dabang-engines-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  await Promise.all(
    tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })),
  );
});

function baseConfig(homeDir: string): LocalEngineConfig {
  return {
    homeDir,
    enginesDir: path.join(homeDir, "engines"),
    modelsDir: path.join(homeDir, "models"),
    llmEndpoints: ["http://127.0.0.1:11434", "http://127.0.0.1:1234"],
  };
}

describe("spawnSafe & process safety", () => {
  it.runIf(process.platform === "win32")(
    "rejects explicit Windows batch scripts regardless of case",
    async () => {
      for (const executable of [
        "tool.cmd",
        "tool.CMD",
        "tool.bat",
        "tool.BaT",
      ]) {
        await expect(
          spawnSafe(executable, ["& echo injected"]),
        ).rejects.toThrow("Windows .cmd/.bat scripts are not allowed");
      }
    },
  );

  it.runIf(process.platform === "win32")(
    "ignores PATHEXT scripts and resolves only exe files",
    async () => {
      const scripts = await makeTempDir();
      const binaries = await makeTempDir();
      for (const ext of ["cmd", "bat", "com", "vbs"]) {
        await writeFile(path.join(scripts, `tool.${ext}`), "");
      }
      const env = { PATH: scripts, PATHEXT: ".CMD;.BAT;.COM;.VBS" };
      expect(await findInPath(["tool"], env)).toBeNull();
      const exe = path.join(binaries, "tool.exe");
      await writeFile(exe, "");
      expect(
        await findInPath(["tool"], {
          ...env,
          PATH: [scripts, binaries].join(path.delimiter),
        }),
      ).toBe(exe);
      expect(await findInPath(["tool.EXE"], { PATH: binaries })).toBe(
        path.join(binaries, "tool.EXE"),
      );
    },
  );

  it("passes special characters literally via argv without shell interpretation", async () => {
    const marker = "hello; echo INJECTED $(whoami)";
    const res = await spawnSafe(process.execPath, [
      "-e",
      "console.log(process.argv[1])",
      marker,
    ]);
    expect(res.exitCode).toBe(0);
    expect(res.stdout.trim()).toBe(marker);
  });

  it("terminates running child processes when AbortSignal fires", async () => {
    const controller = new AbortController();
    const promise = spawnSafe(
      process.execPath,
      ["-e", "setInterval(() => {}, 1000)"],
      { signal: controller.signal, killGraceMs: 200 },
    );
    setTimeout(() => controller.abort(), 60);
    await expect(promise).rejects.toThrow("wf:cancelled");
  });
});

describe("downloadVerifiedAsset", () => {
  it.each(["stream", "header"] as const)(
    "rejects an oversized %s and cancels its body without leaving partial files",
    async (mode) => {
      const dir = await makeTempDir();
      const sizeBytes = 100;
      const cap = sizeBytes + 1024 * 1024;
      let cancelled = false;
      let redirects: RequestRedirect | undefined;
      const body = new ReadableStream<Uint8Array>({
        start(stream) {
          stream.enqueue(new Uint8Array(64));
          stream.enqueue(new Uint8Array(cap));
        },
        cancel() {
          cancelled = true;
        },
      });
      await expect(
        downloadVerifiedAsset(
          {
            id: "oversized",
            label: "Oversized",
            kind: "model",
            url: "https://example.invalid/model.bin",
            filename: "model.bin",
            sha256: "0".repeat(64),
            sizeBytes,
            license: "MIT",
          },
          {
            destDir: dir,
            fetchImpl: (async (_url: unknown, init?: RequestInit) => {
              redirects = init?.redirect;
              return new Response(body, {
                headers:
                  mode === "header"
                    ? { "content-length": String(cap + 1) }
                    : {},
              });
            }) as unknown as typeof fetch,
          },
        ),
      ).rejects.toThrow("wf:size_limit_unreachable");
      expect(redirects).toBe("follow");
      expect(cancelled).toBe(true);
      expect(await readdir(dir)).toEqual([]);
    },
  );

  it("closes the file before removing a cancelled download", async () => {
    const dir = await makeTempDir();
    const controller = new AbortController();
    const spec: ManagedAssetSpec = {
      id: "cancelled-model",
      label: "Cancelled",
      kind: "model",
      url: "https://example.invalid/cancelled.bin",
      sha256: "0".repeat(64),
      sizeBytes: 4096,
      filename: "cancelled.bin",
      license: "MIT",
    };
    const body = new ReadableStream<Uint8Array>({
      start(stream) {
        stream.enqueue(new Uint8Array(1024));
      },
    });

    await expect(
      downloadVerifiedAsset(spec, {
        destDir: dir,
        signal: controller.signal,
        fetchImpl: (async () => new Response(body)) as unknown as typeof fetch,
        onProgress: () => controller.abort(),
      }),
    ).rejects.toThrow("wf:cancelled");
    expect(await readdir(dir)).toEqual([]);
  });

  it("writes target file atomically when SHA-256 matches", async () => {
    const dir = await makeTempDir();
    const payload = new TextEncoder().encode("dabang-verified-binary");
    const sha256 = createHash("sha256").update(payload).digest("hex");
    const spec: ManagedAssetSpec = {
      id: "test-model",
      label: "Test",
      kind: "model",
      url: "https://example.invalid/model.bin",
      sha256,
      sizeBytes: payload.byteLength,
      filename: "ggml-test.bin",
      license: "MIT",
    };

    const stages: string[] = [];
    const target = await downloadVerifiedAsset(spec, {
      destDir: dir,
      fetchImpl: (async () =>
        new Response(payload, {
          status: 200,
          headers: { "content-length": String(payload.byteLength) },
        })) as unknown as typeof fetch,
      onProgress: (p) => stages.push(p.stage),
    });

    expect(target).toBe(path.join(dir, "ggml-test.bin"));
    expect(await readFile(target, "utf8")).toBe("dabang-verified-binary");
    expect(stages).toContain("verifying");
    expect(stages.at(-1)).toBe("done");
  });

  it("deletes partial file and throws checksum_mismatch on corrupted download", async () => {
    const dir = await makeTempDir();
    const payload = new TextEncoder().encode("tampered-bytes");
    const spec: ManagedAssetSpec = {
      id: "bad-model",
      label: "Bad",
      kind: "model",
      url: "https://example.invalid/bad.bin",
      sha256: "0".repeat(64),
      sizeBytes: payload.byteLength,
      filename: "ggml-bad.bin",
      license: "MIT",
    };

    let caught: unknown;
    try {
      await downloadVerifiedAsset(spec, {
        destDir: dir,
        fetchImpl: (async () =>
          new Response(payload, { status: 200 })) as unknown as typeof fetch,
      });
    } catch (err) {
      caught = err;
    }
    expect(codeOf(caught)).toBe("checksum_mismatch");
    expect(await readdir(dir)).toEqual([]);
  });
});

describe("subtitles & ollama-compat translation", () => {
  const sampleSrt = [
    "1",
    "00:00:00,000 --> 00:00:02,000",
    "Hello world",
    "",
    "2",
    "00:00:02,500 --> 00:00:05,000",
    "Local first tools",
    "",
  ].join("\n");

  it("parses and round-trips SRT and VTT timestamps cleanly", () => {
    const cues = parseSubtitles(sampleSrt);
    expect(cues).toHaveLength(2);
    expect(cues[0]?.text).toBe("Hello world");
    expect(formatSubtitles(cues, "vtt")).toContain("WEBVTT");
    expect(formatSubtitles(cues, "vtt")).toContain(
      "00:00:00.000 --> 00:00:02.000",
    );
  });

  it("rejects partial JSON translations and falls back by splitting batches", async () => {
    const dir = await makeTempDir();
    const cfg = baseConfig(dir);
    let calls = 0;

    const mockFetch = (async (input: string | URL) => {
      const url = String(input);
      if (url.endsWith("/api/tags")) {
        return new Response(
          JSON.stringify({ models: [{ name: "qwen2.5:7b" }] }),
          {
            status: 200,
          },
        );
      }
      calls++;
      if (calls === 1) {
        // First batch call intentionally malformed to trigger split fallback.
        return new Response(
          JSON.stringify({ choices: [{ message: { content: "not json" } }] }),
          { status: 200 },
        );
      }
      if (calls === 2) {
        return new Response(
          JSON.stringify({
            choices: [
              { message: { content: '```json\n{"1":"你好世界"}\n```' } },
            ],
          }),
          { status: 200 },
        );
      }
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: '{"2":"本地优先工具"}' } }],
        }),
        { status: 200 },
      );
    }) as unknown as typeof fetch;

    const translated = await translateSubtitlesLocal(
      cfg,
      {
        subtitles: sampleSrt,
        format: "srt",
        targetLanguage: "Simplified Chinese",
        bilingual: true,
        batchSize: 2,
      },
      { fetchImpl: mockFetch },
    );

    expect(calls).toBe(3);
    expect(translated).toContain("00:00:00,000 --> 00:00:02,000");
    expect(translated).toContain("Hello world\n你好世界");
    expect(translated).toContain("Local first tools\n本地优先工具");
  });

  it("enforces localhost allowlist for LLM endpoints and detects LM Studio /v1/models", async () => {
    const dir = await makeTempDir();
    const cfg = await loadLocalEngineConfig({ homeDir: dir }, {});
    expect(isAllowlistedLlmEndpoint("http://127.0.0.1:11434", cfg)).toBe(true);
    expect(isAllowlistedLlmEndpoint("http://169.254.169.254", cfg)).toBe(false);
    // Arbitrary loopback services are NOT reachable (local SSRF guard).
    expect(isAllowlistedLlmEndpoint("http://127.0.0.1:6379", cfg)).toBe(false);
    expect(isAllowlistedLlmEndpoint("http://localhost:9200", cfg)).toBe(false);

    const status = await detectOllamaCompat(cfg, {
      fetchImpl: (async (url: string | URL) => {
        if (String(url) === "http://127.0.0.1:1234/v1/models") {
          return new Response(
            JSON.stringify({ data: [{ id: "llama-3.2-3b" }] }),
            { status: 200 },
          );
        }
        return new Response(null, { status: 503 });
      }) as unknown as typeof fetch,
    });

    expect(status.available).toBe(true);
    expect(status.endpoint).toBe("http://127.0.0.1:1234");
    expect(status.models).toEqual(["llama-3.2-3b"]);

    const summary = await summarizeTranscriptLocal(
      cfg,
      { subtitles: sampleSrt, style: "meeting-notes" },
      {
        fetchImpl: (async (url: string | URL) => {
          if (String(url).endsWith("/v1/models")) {
            return new Response(
              JSON.stringify({ data: [{ id: "llama-3.2-3b" }] }),
              { status: 200 },
            );
          }
          if (String(url).endsWith("/v1/chat/completions")) {
            return new Response(
              JSON.stringify({
                choices: [{ message: { content: "## Overview\nDone." } }],
              }),
              { status: 200 },
            );
          }
          return new Response(null, { status: 404 });
        }) as unknown as typeof fetch,
      },
    );
    expect(summary).toContain("## Overview");
    expect(parseBatchTranslationJson('{"1":"ok"}', [1, 2])).toBeNull();
  });
});

describe("ffmpeg & whisper-cpp adapters", () => {
  it("restricts protocols before every FFmpeg input while preserving subtitle filters", async () => {
    const cfg = baseConfig(await makeTempDir());
    const captured: string[][] = [];
    const deps = {
      findInPath: async () => "ffmpeg",
      spawn: async (_exe: string, argv: readonly string[]) => {
        captured.push([...argv]);
        return { exitCode: 0, stdout: "", stderr: "" };
      },
    };
    await extractAudioWithFfmpeg(
      cfg,
      { inputPath: "input.mp4", outputPath: "out.wav" },
      deps,
    );
    await transcodeWithFfmpeg(
      cfg,
      { inputPath: "input.mp4", outputPath: "out.mp4" },
      deps,
    );
    for (const mode of ["soft", "burn"] as const) {
      await muxSubtitlesWithFfmpeg(
        cfg,
        {
          videoPath: "input.mp4",
          subtitlesPath: "D:\\media\\captions.srt",
          outputPath: "out.mp4",
          mode,
        },
        deps,
      );
    }
    expect(captured).toHaveLength(4);
    for (const argv of captured) {
      expect(argv).toContain("-i");
      for (const [idx, arg] of argv.entries()) {
        if (arg === "-i") {
          expect(argv.slice(idx - 3, idx)).toEqual([
            "-nostdin",
            "-protocol_whitelist",
            "file,pipe,data",
          ]);
        }
      }
    }
    expect(captured[3]).toContain("subtitles='D\\:/media/captions.srt'");
  });

  it("quotes apostrophes and filtergraph separators in burn-in subtitle paths", async () => {
    const cfg = baseConfig(await makeTempDir());
    let vf = "";
    await muxSubtitlesWithFfmpeg(
      cfg,
      {
        videoPath: "in.mp4",
        subtitlesPath: "/tmp/Bob's clip, part [1];x.srt",
        outputPath: "out.mp4",
        mode: "burn",
      },
      {
        findInPath: async () => "ffmpeg",
        spawn: async (_exe: string, argv: readonly string[]) => {
          vf = argv[argv.indexOf("-vf") + 1] ?? "";
          return { exitCode: 0, stdout: "", stderr: "" };
        },
      },
    );
    expect(vf).toBe("subtitles='/tmp/Bob\\'\\''s clip, part [1];x.srt'");
  });

  it.each([
    "",
    "../../evil.bin",
    "..",
    "ggml..bin",
    "sub/model",
    "sub\\model",
    "C:evil",
    "ggml\0.bin",
  ])("rejects unsafe Whisper model %j before spawning", async (model) => {
    await expect(
      transcribeWithWhisper(baseConfig(await makeTempDir()), {
        model,
        audioPath: "audio.wav",
        outputPrefix: "out",
        format: "srt",
      }),
    ).rejects.toThrow("wf:path_outside_workspace");
  });

  it("rejects a Whisper model whose canonical path escapes the model directory", async () => {
    const dir = await makeTempDir();
    const cfg = baseConfig(dir);
    const models = path.join(cfg.modelsDir, "whisper");
    const outside = path.join(dir, "outside");
    const canonical = vi
      .mocked(fs.realpath)
      .mockResolvedValueOnce(models)
      .mockResolvedValueOnce(outside);
    try {
      await expect(
        transcribeWithWhisper(cfg, {
          model: "ggml-escape",
          audioPath: "audio.wav",
          outputPrefix: "out",
          format: "srt",
        }),
      ).rejects.toThrow("wf:path_outside_workspace");
      expect(canonical).toHaveBeenNthCalledWith(1, models);
      expect(canonical).toHaveBeenNthCalledWith(
        2,
        path.join(models, "ggml-escape.bin"),
      );
    } finally {
      canonical.mockRestore();
    }
  });

  it("detects ffmpeg and extracts audio with argv array and progress", async () => {
    const dir = await makeTempDir();
    const cfg = baseConfig(dir);
    let capturedArgv: readonly string[] = [];
    const progressValues: number[] = [];

    const mockDeps = {
      findInPath: async () => "/usr/bin/ffmpeg",
      isExecutable: async () => true,
      spawn: async (
        _exe: string,
        argv: readonly string[],
        opts?: { onStderrLine?: (line: string) => void },
      ) => {
        capturedArgv = argv;
        if (argv.includes("-version")) {
          return { exitCode: 0, stdout: "ffmpeg version 7.0.1", stderr: "" };
        }
        opts?.onStderrLine?.("  Duration: 00:00:10.00, start: 0.000000");
        opts?.onStderrLine?.("size= 160kB time=00:00:05.00 bitrate=256kbits/s");
        return { exitCode: 0, stdout: "", stderr: "" };
      },
    };

    const status = await detectFfmpeg(cfg, mockDeps);
    expect(status.available).toBe(true);
    expect(status.version).toBe("7.0.1");

    await extractAudioWithFfmpeg(
      cfg,
      {
        inputPath: "/tmp/in.mp4",
        outputPath: "/tmp/out.wav",
        onProgress: (p) => progressValues.push(p),
      },
      mockDeps,
    );
    expect(capturedArgv).toContain("pcm_s16le");
    expect(progressValues).toContain(50);
    expect(progressValues.at(-1)).toBe(100);
    expect(
      escapeFfmpegSubtitlesFilterPath(
        "D:\\videos\\Remento I How it works.translated.srt",
      ),
    ).toBe("D\\:/videos/Remento I How it works.translated.srt");
  });

  it("detects whisper-cpp Metal backend and installed ggml models", async () => {
    const dir = await makeTempDir();
    const cfg = baseConfig(dir);
    const modelsPath = path.join(cfg.modelsDir, "whisper");
    await mkdtemp(path.join(os.tmpdir(), "noop-")).catch(() => {});
    const { mkdir } = await import("node:fs/promises");
    await mkdir(modelsPath, { recursive: true });
    await writeFile(path.join(modelsPath, "ggml-small.bin"), "fake");

    const status = await detectWhisperCpp(cfg, {
      findInPath: async () => "/opt/homebrew/bin/whisper-cli",
      isExecutable: async () => true,
      spawn: async () => ({
        exitCode: 0,
        stdout: "whisper.cpp with Apple Metal acceleration",
        stderr: "",
      }),
    });

    expect(status.available).toBe(true);
    expect(status.accelerator).toBe("metal");
    expect(status.models).toEqual(["ggml-small"]);
  });
});

describe("OQ-003 portable DOM-free image capabilities & JSON Schemas", () => {
  it("exports valid JSON Schema via z.toJSONSchema for every registered native capability", () => {
    expect(NATIVE_CAPABILITY_DESCRIPTORS.length).toBeGreaterThanOrEqual(7);
    for (const cap of NATIVE_CAPABILITY_DESCRIPTORS) {
      const schema = z.toJSONSchema(cap.optionsSchema);
      expect(schema.type).toBe("object");
    }
  });

  it("strips JPEG APP1/EXIF losslessly and optimizes PNG to WebP without DOM", async () => {
    // Minimal JPEG with an APP1 EXIF segment + SOS/EOI.
    const jpegWithExif = new Uint8Array([
      0xff,
      0xd8, // SOI
      0xff,
      0xe1,
      0x00,
      0x08,
      0x45,
      0x78,
      0x69,
      0x66,
      0x00,
      0x00, // APP1 Exif
      0xff,
      0xda,
      0x00,
      0x02, // SOS
      0xff,
      0xd9, // EOI
    ]);
    const clean = stripImageMetadataNative(jpegWithExif, "image/jpeg");
    expect(clean.byteLength).toBeLessThan(jpegWithExif.byteLength);
    expect(clean[0]).toBe(0xff);
    expect(clean[1]).toBe(0xd8);

    // Minimal valid 1x1 red PNG.
    const png1x1 = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
      "base64",
    );
    const webp = await optimizeImageToWebpNative(new Uint8Array(png1x1), {
      targetWidth: 64,
      quality: 80,
    });
    expect(webp.width).toBe(64);
    expect(webp.height).toBe(64);
    // RIFF....WEBP header check
    expect(Buffer.from(webp.bytes.slice(0, 4)).toString("ascii")).toBe("RIFF");
    expect(Buffer.from(webp.bytes.slice(8, 12)).toString("ascii")).toBe("WEBP");
  });
});
