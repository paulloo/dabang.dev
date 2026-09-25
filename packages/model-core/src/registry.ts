/**
 * @file 模型资产的声明式描述。
 *
 * 下载源是可替换的（镜像），身份不是。因此 `id` + `sha256` 才是这条资产的标识，
 * `mirrors` 只是拿到同一份字节的若干条路。缓存键由前者派生，见 `cache-key.ts`。
 */

export type ModelAsset = {
  /** 稳定标识，进缓存键的路径段，因此不得含斜杠 */
  id: string;
  label: string;
  sizeBytes: number;
  /** 小写十六进制，64 位 */
  sha256: string;
  /** 有序，逐个降级 */
  mirrors: readonly string[];
  /**
   * 旧版本以「下载 URL 本身」为缓存键留下的记录。命中后迁移到稳定键，见 `migrate.ts`。
   * 迁移窗口过后可以连同 `migrate.ts` 一并删除。
   */
  legacyCacheKeys?: readonly string[];
};

const SHA256_PATTERN = /^[0-9a-f]{64}$/;

function requireString(value: unknown, field: string): string {
  if (typeof value !== "string" || value.length === 0) {
    throw new Error(`Model asset field ${field} must be a non-empty string.`);
  }
  return value;
}

export function parseModelAsset(data: unknown): ModelAsset {
  if (typeof data !== "object" || data === null) {
    throw new Error("Model asset must be an object.");
  }
  const raw = data as Record<string, unknown>;

  const id = requireString(raw.id, "id");
  if (id.includes("/")) {
    throw new Error(
      "Model asset id must not contain a slash — it is a path segment of the cache key.",
    );
  }

  const sha256 = requireString(raw.sha256, "sha256");
  if (!SHA256_PATTERN.test(sha256)) {
    throw new Error("Model asset sha256 must be 64 lowercase hex characters.");
  }

  const sizeBytes = raw.sizeBytes;
  if (
    typeof sizeBytes !== "number" ||
    !Number.isInteger(sizeBytes) ||
    sizeBytes <= 0
  ) {
    throw new Error("Model asset sizeBytes must be a positive integer.");
  }

  const mirrors = raw.mirrors;
  if (!Array.isArray(mirrors) || mirrors.length === 0) {
    throw new Error("Model asset needs at least one mirror.");
  }
  const parsedMirrors = mirrors.map((entry, index) =>
    requireString(entry, `mirrors[${index}]`),
  );

  const legacy = raw.legacyCacheKeys;
  const legacyCacheKeys =
    legacy === undefined
      ? undefined
      : (legacy as unknown[]).map((entry, index) =>
          requireString(entry, `legacyCacheKeys[${index}]`),
        );

  return {
    id,
    label: requireString(raw.label, "label"),
    sizeBytes,
    sha256,
    mirrors: parsedMirrors,
    ...(legacyCacheKeys ? { legacyCacheKeys } : {}),
  };
}
