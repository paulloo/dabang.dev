/**
 * @file 水印预设的本地持久化。
 *
 * localStorage 里的内容是外部数据：可能被用户在 DevTools 里手改过、可能是旧版本
 * 写下的不同结构、也可能压根不存在（无痕模式下访问/写入都会抛异常）。因此读取路径
 * 严格遵循「先校验、再钳制、最后使用」；任何一步失败都清掉这条坏数据并返回
 * `null`，而不是把损坏的对象展开进 React state 造成白屏。写入路径整体静默失败——
 * 存不下一个偏好设置，不该打断用户正在做的加水印操作。
 */

import {
  clampSettings,
  isValidSettings,
  type WatermarkSettings,
} from "./watermark-settings";

export const PRESET_KEY = "dabang.watermark.preset.v1";

export type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;

/**
 * 惰性解析默认 storage。不能在模块顶层写 `const defaultStorage = localStorage`——
 * 某些隐私设置下，仅仅“访问”这个全局属性就会抛异常，那样会在导入本模块时直接
 * 让整个应用崩溃。改为在每次调用时按需解析，并吞掉访问失败。
 */
function resolveDefaultStorage(): StorageLike | null {
  try {
    return typeof globalThis.localStorage === "undefined"
      ? null
      : globalThis.localStorage;
  } catch {
    return null;
  }
}

function removeQuietly(storage: StorageLike): void {
  try {
    storage.removeItem(PRESET_KEY);
  } catch {
    // 清理失败也不必打断——下次读取遇到同样的坏数据会再次触发这段逻辑。
  }
}

/** 读取并校验本地保存的预设；任何解析/结构/storage 层面的问题都返回 `null`。 */
export function loadPreset(storage?: StorageLike): WatermarkSettings | null {
  const target = storage ?? resolveDefaultStorage();
  if (!target) return null;

  try {
    const raw = target.getItem(PRESET_KEY);
    if (raw === null) return null;

    const parsed: unknown = JSON.parse(raw);
    // 先校验结构（含数值有限性），再钳制取值范围——clampSettings 不防御
    // NaN/Infinity，顺序颠倒会让非法数据绕过校验直接进入 clamp。
    if (!isValidSettings(parsed)) {
      removeQuietly(target);
      return null;
    }
    return clampSettings(parsed);
  } catch {
    // JSON.parse 抛错（非 JSON 内容）或 storage 本身抛错，都视为坏数据处理。
    removeQuietly(target);
    return null;
  }
}

/** 保存预设；storage 不可用或写入失败（如无痕模式）时静默忽略。 */
export function savePreset(
  settings: WatermarkSettings,
  storage?: StorageLike,
): void {
  const target = storage ?? resolveDefaultStorage();
  if (!target) return;

  try {
    target.setItem(PRESET_KEY, JSON.stringify(settings));
  } catch {
    // 存不下预设不该打断用户加水印。
  }
}
