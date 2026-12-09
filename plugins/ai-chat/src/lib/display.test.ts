import { describe, expect, it } from "vitest";
import { getMessages } from "@repo/i18n";
import { aiChatMessages } from "../messages";
import {
  errorKindOf,
  formatElapsed,
  friendlyError,
  loadStageOf,
  splitReasoning,
  stripReasoning,
  translateLoadStatus,
} from "./display";

const en = getMessages(aiChatMessages, "en");
const zh = getMessages(aiChatMessages, "zh");

describe("display helpers", () => {
  it("formats seconds and minutes", () => {
    expect(formatElapsed(0, en)).toBe("0s");
    expect(formatElapsed(18.4, en)).toBe("18s");
    expect(formatElapsed(75, en)).toBe("1m 15s");
    expect(formatElapsed(75, zh)).toBe("1 分 15 秒");
  });
  it("translates known WebLLM loading stages", () => {
    expect(loadStageOf("Fetching param cache[1/4]")).toBe("fetchingParams");
    expect(loadStageOf("something new")).toBeNull();
    expect(translateLoadStatus("Loading model from cache", en)).toBe(
      "Reading the local model cache…",
    );
    expect(translateLoadStatus("Start to fetch params", zh)).toBe(
      "开始下载模型参数…",
    );
    expect(translateLoadStatus("  something new ", en)).toBe("something new");
  });
  it("keeps internal reasoning out of the visible answer", () => {
    expect(stripReasoning("<think>内部分析</think> 最终回答")).toBe("最终回答");
    expect(stripReasoning("<think>仍在分析")).toBe("");
  });
  it("splits Qwen3 reasoning blocks for collapsible disclosure", () => {
    expect(splitReasoning("<think>内部分析</think> 最终回答")).toEqual({
      thinking: "内部分析",
      answer: "最终回答",
      isThinking: false,
    });
    expect(splitReasoning("<think>仍在分析")).toEqual({
      thinking: "仍在分析",
      answer: "",
      isThinking: true,
    });
    expect(splitReasoning("<think>   ")).toEqual({
      thinking: "",
      answer: "",
      isThinking: true,
    });
    expect(splitReasoning("<think>\n\n</think>\n\nHello!")).toEqual({
      thinking: "",
      answer: "Hello!",
      isThinking: false,
    });
    expect(splitReasoning("Regular answer")).toEqual({
      thinking: "",
      answer: "Regular answer",
      isThinking: false,
    });
    expect(
      splitReasoning("<THINK>Step 1</THINK>\nFirst <think>Step 2"),
    ).toEqual({
      thinking: "Step 1\n\nStep 2",
      answer: "First ",
      isThinking: true,
    });
  });
  it("turns common runtime errors into actionable messages", () => {
    expect(errorKindOf(new Error("WebGPU adapter missing"))).toBe("webgpu");
    expect(errorKindOf(new Error(""))).toBe("unknown");
    expect(errorKindOf(new Error("boom"))).toBeNull();
    expect(friendlyError(new Error("WebGPU adapter missing"), en)).toContain(
      "hardware acceleration",
    );
    expect(friendlyError(new Error("Out of memory"), zh)).toContain(
      "显存或内存不足",
    );
    expect(friendlyError(new Error("boom"), en)).toBe("boom");
  });
});
