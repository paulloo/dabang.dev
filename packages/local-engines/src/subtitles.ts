export type SubtitleCue = {
  id: number;
  start: string;
  end: string;
  text: string;
};

const TIME_LINE_RE =
  /^(\d{2}:\d{2}:\d{2}[,.]\d{3})\s+-->\s+(\d{2}:\d{2}:\d{2}[,.]\d{3})/;

/** Parses SRT or WebVTT content into normalized cue entries preserving timestamps. */
export function parseSubtitles(raw: string): SubtitleCue[] {
  const cleaned = raw.replace(/^\uFEFF/, "").replace(/^WEBVTT[^\n]*\n+/i, "");
  const blocks = cleaned
    .trim()
    .split(/\r?\n\s*\r?\n/)
    .map((block) => block.trim())
    .filter(Boolean);

  const cues: SubtitleCue[] = [];
  for (const block of blocks) {
    const lines = block.split(/\r?\n/);
    const timeLineIdx = lines.findIndex((line) =>
      TIME_LINE_RE.test(line.trim()),
    );
    if (timeLineIdx === -1) continue;
    const match = TIME_LINE_RE.exec(lines[timeLineIdx]!.trim());
    if (!match) continue;
    const text = lines
      .slice(timeLineIdx + 1)
      .join("\n")
      .trim();
    cues.push({
      id: cues.length + 1,
      start: match[1]!,
      end: match[2]!,
      text,
    });
  }
  return cues;
}

export function formatSubtitles(
  cues: readonly SubtitleCue[],
  format: "srt" | "vtt",
): string {
  const normalizeTs = (ts: string) =>
    format === "vtt" ? ts.replace(",", ".") : ts.replace(".", ",");

  const body = cues
    .map((cue, idx) => {
      const time = `${normalizeTs(cue.start)} --> ${normalizeTs(cue.end)}`;
      return format === "vtt"
        ? `${time}\n${cue.text}`
        : `${idx + 1}\n${time}\n${cue.text}`;
    })
    .join("\n\n");

  return format === "vtt" ? `WEBVTT\n\n${body}\n` : `${body}\n`;
}

export function chunkCues(
  cues: readonly SubtitleCue[],
  batchSize: number,
): SubtitleCue[][] {
  const size = Math.max(1, Math.floor(batchSize));
  const out: SubtitleCue[][] = [];
  for (let i = 0; i < cues.length; i += size) {
    out.push(cues.slice(i, i + size));
  }
  return out;
}

/**
 * Extracts a strict `{ [cueId]: translatedText }` map from an LLM response.
 * Accepts raw JSON or fenced ```json blocks; returns null if any expected ID is missing.
 */
export function parseBatchTranslationJson(
  raw: string,
  expectedIds: readonly number[],
): Map<number, string> | null {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(raw);
  const candidate = (fenced ? fenced[1]! : raw).trim();
  const start = candidate.indexOf("{");
  const end = candidate.lastIndexOf("}");
  if (start === -1 || end === -1 || end <= start) return null;

  let parsed: unknown;
  try {
    parsed = JSON.parse(candidate.slice(start, end + 1));
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return null;
  }

  const record = parsed as Record<string, unknown>;
  const map = new Map<number, string>();
  for (const id of expectedIds) {
    const val = record[String(id)];
    if (typeof val !== "string" || val.trim().length === 0) {
      return null;
    }
    map.set(id, val.trim());
  }
  return map;
}

export function subtitlesToPlainText(cues: readonly SubtitleCue[]): string {
  return cues
    .map((cue) => `[${cue.start.slice(0, 8)}] ${cue.text.replace(/\s+/g, " ")}`)
    .join("\n");
}
