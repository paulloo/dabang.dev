import type { AiChatMessages, ErrorKind, LoadStage } from "../messages";

export function formatElapsed(seconds: number, m: AiChatMessages): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return m.elapsedSeconds(0);
  if (seconds < 60) return m.elapsedSeconds(Math.round(seconds));
  const minutes = Math.floor(seconds / 60);
  return m.elapsedMinutes(minutes, Math.round(seconds % 60));
}

/** Maps a raw WebLLM progress text to a known stage, or null when unrecognised. */
export function loadStageOf(text: string): LoadStage | null {
  const normalized = text.trim();
  if (!normalized) return "empty";
  if (/fetching param cache/i.test(normalized)) return "fetchingParams";
  if (/start to fetch params/i.test(normalized)) return "startFetch";
  if (/loading model from cache/i.test(normalized)) return "readingCache";
  if (/loading wasm/i.test(normalized)) return "loadingWasm";
  if (/loading gpu shader/i.test(normalized)) return "compilingShaders";
  if (/initialize|initializing/i.test(normalized)) return "initializing";
  if (/finish|ready/i.test(normalized)) return "finished";
  return null;
}

export function translateLoadStatus(text: string, m: AiChatMessages): string {
  const stage = loadStageOf(text);
  return stage ? m.stages[stage] : text.trim();
}

export function stripReasoning(text: string): string {
  return text
    .replace(/<think>[\s\S]*?<\/think>\s*/gi, "")
    .replace(/<think>[\s\S]*$/gi, "")
    .trimStart();
}

/** Classifies a runtime error; null means the raw message is shown as-is. */
export function errorKindOf(error: unknown): ErrorKind | null {
  const raw = error instanceof Error ? error.message : String(error);
  if (/webgpu|gpu adapter|navigator\.gpu/i.test(raw)) return "webgpu";
  if (/out of memory|memory|allocation/i.test(raw)) return "memory";
  if (/fetch|network|failed to load/i.test(raw)) return "network";
  return raw ? null : "unknown";
}

export function friendlyError(error: unknown, m: AiChatMessages): string {
  const kind = errorKindOf(error);
  if (kind) return m.errors[kind];
  return error instanceof Error ? error.message : String(error);
}
