import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS, type WatermarkSettings } from "./watermark-settings";
import {
  PRESET_KEY,
  loadPreset,
  savePreset,
  type StorageLike,
} from "./presets";

function fakeStorage(
  seed: Record<string, string> = {},
): StorageLike & { map: Map<string, string> } {
  const map = new Map(Object.entries(seed));
  return {
    map,
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => void map.set(key, value),
    removeItem: (key) => void map.delete(key),
  };
}

describe("presets", () => {
  it("存进去再读出来是同一份参数（逐字段核对，并校验实际写入的字符串）", () => {
    // 用非默认值、每个字段都手写字面量：如果 save/load 两端凑巧一起丢了同一个
    // 字段，或者 load 端根本没走 clamp/validate，用 DEFAULT_SETTINGS 做往返
    // 测试是发现不了的——存什么读什么，两边同时错也能凑成"相等"。这里改成
    // 对照字面量逐字段断言，并直接检查底层存的字符串本身。
    const custom: WatermarkSettings = {
      source: { kind: "logo", widthPct: 42 },
      placement: { mode: "free", x: 0.25, y: 0.75 },
      opacity: 0.33,
      rotation: -45,
    };
    const storage = fakeStorage();
    savePreset(custom, storage);

    // 实际写入的是完整参数的 JSON 序列化，而不是某个残缺子集
    expect(storage.map.get(PRESET_KEY)).toBe(JSON.stringify(custom));

    const loaded = loadPreset(storage);
    expect(loaded).not.toBeNull();
    expect(loaded?.source).toEqual({ kind: "logo", widthPct: 42 });
    expect(loaded?.placement).toEqual({ mode: "free", x: 0.25, y: 0.75 });
    expect(loaded?.opacity).toBe(0.33);
    expect(loaded?.rotation).toBe(-45);
  });

  it("没存过时返回 null", () => {
    expect(loadPreset(fakeStorage())).toBeNull();
  });

  it("非 JSON 内容返回 null 而不是抛错", () => {
    expect(loadPreset(fakeStorage({ [PRESET_KEY]: "{{{" }))).toBeNull();
  });

  it("结构不合法的 JSON 返回 null", () => {
    // 除了 source.kind 之外，其余字段都是完整且合法的形状。这一点很重要：
    // clampSource 对未知 kind 会直接落到 text 分支、把 kind 强行改写成
    // "text" 再返回,不会抛错;如果这里像 `{"source":{"kind":"spiral"}}`
    // 那样只给一个残缺对象,clampSettings 会在读 placement.mode 时因为
    // placement 是 undefined 而抛 TypeError,被外层 try/catch 接住,"顺便"
    // 也返回 null——这样测试即使漏掉 isValidSettings 这一步校验也会通过,
    // 起不到验证结构校验的作用。用完整字段能确保这条测试真正依赖
    // isValidSettings,而不是依赖一次巧合的运行时崩溃。
    const structurallyInvalid = {
      source: {
        kind: "spiral",
        text: "x",
        sizePct: 5,
        color: "#fff",
        weight: 600,
        outline: "none",
      },
      placement: { mode: "anchor", anchor: "tl", offsetX: 0, offsetY: 0 },
      opacity: 0.5,
      rotation: 0,
    };
    expect(
      loadPreset(
        fakeStorage({ [PRESET_KEY]: JSON.stringify(structurallyInvalid) }),
      ),
    ).toBeNull();
  });

  it("越界数值被钳制而不是原样返回", () => {
    const storage = fakeStorage({
      [PRESET_KEY]: JSON.stringify({ ...DEFAULT_SETTINGS, opacity: 99 }),
    });
    expect(loadPreset(storage)?.opacity).toBe(1);
  });

  it("坏数据被清掉，不会每次进页面都再解析一遍", () => {
    const storage = fakeStorage({ [PRESET_KEY]: "{{{" });
    loadPreset(storage);
    expect(storage.map.has(PRESET_KEY)).toBe(false);
  });

  it("storage 抛异常时安静返回 null——无痕模式下 setItem 会抛", () => {
    const throwing: StorageLike = {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("blocked");
      },
      removeItem: () => {
        throw new Error("blocked");
      },
    };
    expect(loadPreset(throwing)).toBeNull();
    expect(() => savePreset(DEFAULT_SETTINGS, throwing)).not.toThrow();
  });
});
