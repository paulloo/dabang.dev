import { describe, expect, it } from "vitest";
import { escapeFfmpegSubtitlesFilterPath } from "./adapters/ffmpeg";
import {
  chunkCues,
  formatSubtitles,
  parseSubtitles,
  type SubtitleCue,
} from "./subtitles";

const srtCue = (
  index: number,
  start: string,
  end: string,
  text: string,
): string => [`${index}`, `${start} --> ${end}`, text, ""].join("\r\n");

describe("parseSubtitles SRT edge cases", () => {
  it("strips a leading UTF-8 BOM and parses the cues normally", () => {
    const raw = `\uFEFF1\n00:00:00,000 --> 00:00:01,500\nFirst cue\n`;
    const cues = parseSubtitles(raw);
    expect(cues).toHaveLength(1);
    expect(cues[0]?.start).toBe("00:00:00,000");
    expect(cues[0]?.text).toBe("First cue");
  });

  it("parses cues separated and terminated with Windows CRLF line endings", () => {
    const raw = [
      srtCue(1, "00:00:00,000", "00:00:01,500", "Line one"),
      srtCue(2, "00:00:02,000", "00:00:03,000", "Line two"),
    ].join("\r\n");

    const cues = parseSubtitles(raw);
    expect(cues).toHaveLength(2);
    expect(cues[0]).toMatchObject({
      id: 1,
      start: "00:00:00,000",
      end: "00:00:01,500",
      text: "Line one",
    });
    expect(cues[1]?.text).toBe("Line two");
  });

  it("preserves multi-line cue text as a single cue joined with LF", () => {
    const raw = [
      "1",
      "00:00:01,000 --> 00:00:04,000",
      "Top line",
      "Bottom line",
      "",
    ].join("\r\n");

    const cues = parseSubtitles(raw);
    expect(cues).toHaveLength(1);
    expect(cues[0]?.text).toBe("Top line\nBottom line");
  });

  it("returns an empty list for blank or whitespace-only input", () => {
    expect(parseSubtitles("")).toEqual([]);
    expect(parseSubtitles("   \n  \r\n  ")).toEqual([]);
    expect(parseSubtitles("\uFEFF")).toEqual([]);
  });

  it("skips malformed blocks without a timeline and keeps following valid cues", () => {
    const raw = [
      "garbage block with no timeline",
      "",
      "2",
      "00:00:05,000 --> 00:00:06,500",
      "Recovered cue",
      "",
      "3",
      "not-a-timestamp",
      "Another malformed block",
      "",
    ].join("\n");

    const cues = parseSubtitles(raw);
    expect(cues).toHaveLength(1);
    expect(cues[0]?.text).toBe("Recovered cue");
    expect(cues[0]?.id).toBe(1);
  });

  it("reassigns sequential cue ids based on parsed position rather than source numbering", () => {
    const raw = [
      "42",
      "00:00:00,000 --> 00:00:01,000",
      "Renumbered",
      "",
      "99",
      "00:00:02,000 --> 00:00:03,000",
      "Also renumbered",
      "",
    ].join("\n");

    const cues = parseSubtitles(raw);
    expect(cues.map((cue) => cue.id)).toEqual([1, 2]);
  });
});

describe("parseSubtitles / formatSubtitles WebVTT edge cases", () => {
  it("parses VTT content with a WEBVTT header and dot decimal timestamps", () => {
    const raw = [
      "WEBVTT",
      "",
      "00:00:01.500 --> 00:00:02.250",
      "Hello VTT",
      "",
    ].join("\n");

    const cues = parseSubtitles(raw);
    expect(cues).toHaveLength(1);
    expect(cues[0]?.start).toBe("00:00:01.500");
    expect(cues[0]?.end).toBe("00:00:02.250");
    expect(cues[0]?.text).toBe("Hello VTT");
  });

  it("serializes cues to VTT with a WEBVTT header and dot separators", () => {
    const cues: SubtitleCue[] = [
      { id: 1, start: "00:00:00,000", end: "00:00:01,500", text: "A" },
    ];
    const vtt = formatSubtitles(cues, "vtt");
    expect(vtt.startsWith("WEBVTT\n\n")).toBe(true);
    expect(vtt).toContain("00:00:00.000 --> 00:00:01.500");
    expect(vtt).not.toContain(",000");
  });

  it("serializes cues to SRT with comma separators and numeric sequence", () => {
    const cues: SubtitleCue[] = [
      { id: 1, start: "00:00:00.000", end: "00:00:01.500", text: "A" },
    ];
    const srt = formatSubtitles(cues, "srt");
    expect(srt.startsWith("1\n")).toBe(true);
    expect(srt).toContain("00:00:00,000 --> 00:00:01,500");
    expect(srt).not.toContain("WEBVTT");
  });

  it("round-trips VTT timestamps and cue count through parse and serialize", () => {
    const original = [
      "WEBVTT",
      "",
      "00:00:01.500 --> 00:00:02.250",
      "First",
      "",
      "00:00:03.000 --> 00:00:04.750",
      "Second",
      "",
    ].join("\n");

    const parsed = parseSubtitles(original);
    expect(parsed).toHaveLength(2);
    const serialized = formatSubtitles(parsed, "vtt");
    const reparsed = parseSubtitles(serialized);

    expect(reparsed).toHaveLength(2);
    expect(reparsed.map((cue) => cue.start)).toEqual(
      parsed.map((cue) => cue.start),
    );
    expect(reparsed.map((cue) => cue.end)).toEqual(
      parsed.map((cue) => cue.end),
    );
    expect(reparsed.map((cue) => cue.text)).toEqual(["First", "Second"]);
  });
});

describe("chunkCues", () => {
  const buildCues = (count: number): SubtitleCue[] =>
    Array.from({ length: count }, (_, index) => ({
      id: index + 1,
      start: "00:00:00,000",
      end: "00:00:01,000",
      text: `cue ${index + 1}`,
    }));

  it("splits cues into batches of the requested size with an aligned final partial batch", () => {
    const chunks = chunkCues(buildCues(5), 2);
    expect(chunks).toHaveLength(3);
    expect(chunks.map((batch) => batch.length)).toEqual([2, 2, 1]);
    expect(chunks[0]?.map((cue) => cue.id)).toEqual([1, 2]);
    expect(chunks[2]?.map((cue) => cue.id)).toEqual([5]);
  });

  it("keeps cue index alignment with the original ordering across batches", () => {
    const cues = buildCues(4);
    const flat = chunkCues(cues, 3).flat();
    expect(flat.map((cue) => cue.id)).toEqual([1, 2, 3, 4]);
    expect(flat).toEqual(cues);
  });

  it("returns an empty list when there are no cues", () => {
    expect(chunkCues([], 3)).toEqual([]);
  });

  it("clamps non-positive or fractional batch sizes to a minimum size of one", () => {
    const cues = buildCues(3);
    expect(chunkCues(cues, 0)).toHaveLength(3);
    expect(chunkCues(cues, -2).map((batch) => batch.length)).toEqual([1, 1, 1]);
    expect(chunkCues(cues, 1.9).map((batch) => batch.length)).toEqual([
      1, 1, 1,
    ]);
  });
});

describe("escapeFfmpegSubtitlesFilterPath", () => {
  it("escapes Windows drive colons and apostrophes (brackets are protected by filtergraph quoting)", () => {
    const input = "C:\\Users\\demo\\sub's [1].srt";
    expect(escapeFfmpegSubtitlesFilterPath(input)).toBe(
      "C\\:/Users/demo/sub\\'s [1].srt",
    );
  });

  it("converts backslashes to forward slashes before escaping other metacharacters", () => {
    const input = "D:\\videos\\episode.01.srt";
    const escaped = escapeFfmpegSubtitlesFilterPath(input);
    expect(escaped).toBe("D\\:/videos/episode.01.srt");
    expect(escaped).not.toContain("\\v");
    expect(escaped).not.toContain("\\e");
  });

  it("leaves POSIX paths and spaces untouched beyond required escaping", () => {
    const input = "/home/demo/my subtitles/file.srt";
    expect(escapeFfmpegSubtitlesFilterPath(input)).toBe(input);
  });
});
