import { defineMessages } from "@repo/i18n";

// Why a plan landed somewhere other than what was asked for. Kept as a code so
// the UI can render it in the current locale instead of a frozen string.
export type PlanFallback = "h264-unavailable";

export const videoCoreMessages = defineMessages<{
  validate: { unsupported: string; tooLarge: string };
  queue: {
    skipped: (count: number, list: string) => string;
    rejectedEntry: (name: string, reason: string) => string;
    noVideos: string;
    genericError: string;
  };
  probe: {
    noVideoTrack: string;
    unknownCodec: string;
    undecodable: (codec: string) => string;
  };
  plan: {
    noWebmEncoder: string;
    fallback: Record<PlanFallback, string>;
  };
  convert: {
    outputLog: (
      container: string,
      video: string,
      audio: string,
      size: string,
    ) => string;
    outputSize: (width: number, height: number, fit: string) => string;
    keepSourceSize: string;
    discardedTracks: (list: string) => string;
    discardedTrack: (type: string, reason: string) => string;
    invalid: (reason: string) => string;
    noUsableTracks: string;
    emptyOutput: string;
  };
  geometry: { invalidRatio: (ratio: string) => string };
  summary: {
    succeeded: string;
    before: string;
    after: string;
    saved: string;
    grew: string;
    failedNote: (count: number) => string;
  };
  log: { title: (count: number) => string };
  dropZone: {
    addMore: string;
    selected: (count: number) => string;
    dropHere: string;
    choose: string;
  };
  queueList: {
    download: (filename: string) => string;
    retry: string;
    remove: string;
  };
}>({
  en: {
    validate: { unsupported: "unsupported format", tooLarge: "over 2 GB" },
    queue: {
      skipped: (count, list) =>
        `Skipped ${count} ${count === 1 ? "file" : "files"}: ${list}`,
      rejectedEntry: (name, reason) => `${name} (${reason})`,
      noVideos: "Choose a video first.",
      genericError: "Couldn't process this video. Try a different file.",
    },
    probe: {
      noVideoTrack: "No video track found in this file.",
      unknownCodec: "unknown",
      undecodable: (codec) =>
        `This browser can't decode this video's codec (${codec}). ` +
        `If it's HEVC/H.265, switch to a browser/OS that supports it, or convert it to H.264 first.`,
    },
    plan: {
      noWebmEncoder:
        "This browser can't encode any supported video format (VP9/VP8). Try a different browser.",
      fallback: {
        "h264-unavailable":
          "This browser can't encode H.264, so the output will be WebM (VP9/VP8 + Opus) instead.",
      },
    },
    convert: {
      outputLog: (container, video, audio, size) =>
        `Output: ${container} (${video} + ${audio}) · ${size}`,
      outputSize: (width, height, fit) => `${width}×${height} (${fit})`,
      keepSourceSize: "source size",
      discardedTracks: (list) => `Dropped tracks: ${list}`,
      discardedTrack: (type, reason) => `${type} (${reason})`,
      invalid: (reason) => `Can't convert this file. Reason: ${reason}.`,
      noUsableTracks: "the output has no usable tracks",
      emptyOutput:
        "Conversion finished but produced no data. Please try again.",
    },
    geometry: { invalidRatio: (ratio) => `Invalid aspect ratio: ${ratio}` },
    summary: {
      succeeded: "Succeeded",
      before: "Before",
      after: "After",
      saved: "Saved",
      grew: "Grew",
      failedNote: (count) =>
        `${count} ${count === 1 ? "file" : "files"} failed — retry each one individually.`,
    },
    log: {
      title: (count) =>
        `Conversion details (${count} ${count === 1 ? "line" : "lines"})`,
    },
    dropZone: {
      addMore: "Add more videos",
      selected: (count) =>
        `${count} ${count === 1 ? "video" : "videos"} selected · multi-select supported`,
      dropHere: "Drop videos here — as many as you like",
      choose: "Choose videos",
    },
    queueList: {
      download: (filename) => `Download ${filename}`,
      retry: "Retry",
      remove: "Remove",
    },
  },
  zh: {
    validate: { unsupported: "格式不支持", tooLarge: "超过 2 GB" },
    queue: {
      skipped: (count, list) => `已跳过 ${count} 个文件：${list}`,
      rejectedEntry: (name, reason) => `${name}（${reason}）`,
      noVideos: "请先选择视频。",
      genericError: "视频处理失败，请更换文件重试。",
    },
    probe: {
      noVideoTrack: "这个文件里没有找到视频轨道。",
      unknownCodec: "未知",
      undecodable: (codec) =>
        `当前浏览器无法解码该视频的编码格式（${codec}）。` +
        `如果是 HEVC/H.265，请换用支持它的浏览器/系统，或先转成 H.264。`,
    },
    plan: {
      noWebmEncoder:
        "当前浏览器无法编码任何受支持的视频格式（VP9/VP8），请更换浏览器。",
      fallback: {
        "h264-unavailable":
          "此浏览器无法编码 H.264，将改为输出 WebM（VP9/VP8 + Opus）。",
      },
    },
    convert: {
      outputLog: (container, video, audio, size) =>
        `输出：${container}（${video} + ${audio}） · ${size}`,
      outputSize: (width, height, fit) => `${width}×${height}（${fit}）`,
      keepSourceSize: "保持源尺寸",
      discardedTracks: (list) => `已丢弃轨道：${list}`,
      discardedTrack: (type, reason) => `${type}（${reason}）`,
      invalid: (reason) => `无法转换这个文件。原因：${reason}。`,
      noUsableTracks: "输出不包含任何可用轨道",
      emptyOutput: "转换完成但没有产出数据，请重试。",
    },
    geometry: { invalidRatio: (ratio) => `比例格式无效：${ratio}` },
    summary: {
      succeeded: "成功",
      before: "处理前",
      after: "处理后",
      saved: "节省",
      grew: "增加",
      failedNote: (count) => `${count} 个处理失败，可单独重试。`,
    },
    log: { title: (count) => `转换详情（${count} 条）` },
    dropZone: {
      addMore: "继续添加视频",
      selected: (count) => `已选 ${count} 个 · 支持一次多选`,
      dropHere: "拖入视频，可一次多个",
      choose: "选择视频",
    },
    queueList: {
      download: (filename) => `下载 ${filename}`,
      retry: "重试",
      remove: "移除",
    },
  },
});
