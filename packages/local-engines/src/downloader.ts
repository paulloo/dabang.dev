import { createHash } from "node:crypto";
import { createWriteStream } from "node:fs";
import { chmod, mkdir, rename, unlink } from "node:fs/promises";
import path from "node:path";
import { failure } from "@repo/workflow-core";
import type { DownloadProgress, ManagedAssetSpec } from "./types";

export type DownloadAssetOptions = {
  destDir: string;
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
  onProgress?: (progress: DownloadProgress) => void;
};

/**
 * Streams a managed asset to a `.part` file while computing SHA-256 on the fly.
 * Atomically renames into place only after the digest matches; otherwise removes
 * the partial file and throws `wf:checksum_mismatch`.
 */
export async function downloadVerifiedAsset(
  spec: ManagedAssetSpec,
  options: DownloadAssetOptions,
): Promise<string> {
  if (options.signal?.aborted) throw failure("cancelled");
  await mkdir(options.destDir, { recursive: true });

  const targetPath = path.join(options.destDir, spec.filename);
  const partPath = `${targetPath}.${Date.now()}.part`;
  const fetchFn = options.fetchImpl ?? fetch;

  const response = await fetchFn(spec.url, {
    signal: options.signal,
    redirect: "follow",
  });
  if (!response.ok || !response.body) {
    throw failure("process_failed");
  }

  const headerTotal = Number(response.headers.get("content-length") ?? 0);
  const totalBytes = headerTotal > 0 ? headerTotal : spec.sizeBytes;
  const hash = createHash("sha256");
  const writer = createWriteStream(partPath);
  let receivedBytes = 0;

  try {
    const reader = response.body.getReader();
    while (true) {
      if (options.signal?.aborted) {
        await reader.cancel();
        throw failure("cancelled");
      }
      const { done, value } = await reader.read();
      if (done) break;
      hash.update(value);
      receivedBytes += value.byteLength;
      await new Promise<void>((resolve, reject) => {
        if (writer.write(value)) {
          resolve();
        } else {
          writer.once("drain", resolve);
          writer.once("error", reject);
        }
      });
      options.onProgress?.({
        assetId: spec.id,
        receivedBytes,
        totalBytes,
        pct:
          totalBytes > 0
            ? Math.min(99, Math.round((receivedBytes / totalBytes) * 100))
            : 0,
        stage: "downloading",
      });
    }

    await new Promise<void>((resolve, reject) => {
      writer.end((err?: Error | null) => (err ? reject(err) : resolve()));
    });

    options.onProgress?.({
      assetId: spec.id,
      receivedBytes,
      totalBytes,
      pct: 99,
      stage: "verifying",
    });

    const digest = hash.digest("hex").toLowerCase();
    if (digest !== spec.sha256.toLowerCase()) {
      await unlink(partPath).catch(() => {});
      throw failure("checksum_mismatch");
    }

    if (spec.kind === "binary" && process.platform !== "win32") {
      await chmod(partPath, 0o755);
    }
    await rename(partPath, targetPath);

    options.onProgress?.({
      assetId: spec.id,
      receivedBytes,
      totalBytes: receivedBytes,
      pct: 100,
      stage: "done",
    });
    return targetPath;
  } catch (error) {
    writer.destroy();
    await unlink(partPath).catch(() => {});
    throw error;
  }
}
