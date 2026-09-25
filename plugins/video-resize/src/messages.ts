import { defineMessages } from "@repo/i18n";
import type { QualityLevel } from "@repo/video-core";
import type { FrameSettings, OutputChoice, Ratio } from "./lib/frame-settings";

type Step = { title: string; body: string };

export const resizeMessages = defineMessages<{
  dropHint: string;
  mode: Record<FrameSettings["mode"], string>;
  output: Record<OutputChoice, string>;
  quality: Record<QualityLevel, string>;
  ratio: Record<Ratio, string>;
  shortSide4k: string;
  errors: {
    dimension: (min: number, max: number) => string;
    percent: (min: number, max: number) => string;
    lockedHeight: (height: number, min: number, max: number) => string;
    noEncoder: string;
  };
  log: {
    scaled: (name: string, source: string, output: string) => string;
    cropped: (
      name: string,
      source: string,
      crop: string,
      output: string,
    ) => string;
  };
  canvas: {
    probing: string;
    scaleDisabled: string;
    label: string;
    resizeHandle: string;
    editHelp: string;
    previewFailed: string;
    empty: string;
    play: string;
    pause: string;
    oversized: string;
  };
  hero: { titleLine1: string; titleLine2: string; copy: string };
  factsLabel: string;
  facts: {
    hardware: string;
    keepFormat: string;
    sameContainer: string;
    noUpload: string;
    staysOnDevice: string;
  };
  workspaceLabel: string;
  downloadTitle: string;
  settings: {
    heading: string;
    modeGroup: string;
    ratio: string;
    shortSide: string;
    shortSideHelp: string;
    dimensions: string;
    lockAspect: string;
    percent: string;
    percentHelp: string;
    output: string;
    quality: string;
    qualityHelp: string;
    localTitle: string;
    localBody: string;
    processing: (done: number, total: number) => string;
    start: string;
    startCount: (count: number) => string;
    clear: string;
  };
  explainer: { label: string; title: string; steps: readonly Step[] };
  subline: {
    failed: string;
    probing: string;
    encoding: string;
    preparing: string;
  };
}>({
  en: {
    dropHint:
      "MP4 / MOV / MKV / WebM / AVI and more, up to 2 GB each · depends on what your browser can decode",
    mode: { ratio: "Aspect ratio", exact: "Exact size", scale: "Percent" },
    output: {
      source: "Keep original format",
      mp4: "MP4 (H.264)",
      webm: "WebM (VP9)",
    },
    quality: {
      low: "Smaller file",
      medium: "Balanced",
      high: "Higher quality",
    },
    ratio: {
      "9:16": "9:16 portrait",
      "1:1": "1:1 square",
      "16:9": "16:9 landscape",
      "4:3": "4:3 landscape",
      "3:4": "3:4 portrait",
    },
    shortSide4k: "2160 (4K class)",
    errors: {
      dimension: (min, max) =>
        `Width and height must be even numbers from ${min} to ${max}.`,
      percent: (min, max) => `Scale must be between ${min}% and ${max}%.`,
      lockedHeight: (height, min, max) =>
        `With the aspect ratio locked, this source works out to a height of ${height}px, ` +
        `outside the ${min}–${max} range. Adjust the width.`,
      noEncoder: "Couldn't find a usable encoder. Try a different browser.",
    },
    log: {
      scaled: (name, source, output) => `${name}: ${source} → output ${output}`,
      cropped: (name, source, crop, output) =>
        `${name}: ${source} → crop ${crop} → output ${output}`,
    },
    canvas: {
      probing: "Reading video info…",
      scaleDisabled:
        "Percent mode outputs the full frame at the source ratio — no framing needed",
      label:
        "Video framing area. Drag the picture to position it; drag the edges or scroll to zoom",
      resizeHandle: "Drag to scale the video",
      editHelp: "Drag to position · drag edges to scale",
      previewFailed:
        "Preview unavailable, but you can still export with the default framing",
      empty: "Choose a video to start framing",
      play: "Play",
      pause: "Pause",
      oversized: "Past the source resolution — quality will drop",
    },
    hero: {
      titleLine1: "Frame the shot,",
      titleLine2: "keep the format.",
      copy: "Drag and zoom right on the preview canvas. Your browser's native WebCodecs crops and exports exactly what you framed with hardware acceleration, keeping the original container. No upload, no backend.",
    },
    factsLabel: "Highlights",
    facts: {
      hardware: "Hardware-accelerated",
      keepFormat: "Keeps the format",
      sameContainer: "Same container",
      noUpload: "No uploads",
      staysOnDevice: "Files stay on device",
    },
    workspaceLabel: "Video workspace",
    downloadTitle: "Download result",
    settings: {
      heading: "Frame settings",
      modeGroup: "Resize method",
      ratio: "Aspect ratio",
      shortSide: "Short side",
      shortSideHelp:
        "The number is the short side; the long side follows the ratio.",
      dimensions: "Width × height (px)",
      lockAspect: "Lock aspect ratio (height follows the source video)",
      percent: "Scale",
      percentHelp:
        "Scales width and height together, so nothing gets stretched.",
      output: "Output format",
      quality: "Quality",
      qualityHelp:
        "Higher quality means a larger file. Audio is always converted to Opus.",
      localTitle: "Your files never leave this device",
      localBody: "Videos go straight to your browser's native codecs.",
      processing: (done, total) => `Processing ${done}/${total}`,
      start: "Start resizing",
      startCount: (count) => ` (${count})`,
      clear: "Clear queue",
    },
    explainer: {
      label: "How it works",
      title: "Three steps. You frame the shot.",
      steps: [
        {
          title: "Read",
          body: "Your browser reads the local video as binary data.",
        },
        {
          title: "Frame",
          body: "Drag and zoom on the canvas to pick what to keep.",
        },
        {
          title: "Export",
          body: "WebCodecs crops to your framing with hardware acceleration, and your browser creates a temporary download link.",
        },
      ],
    },
    subline: {
      failed: "Failed",
      probing: "Reading video info…",
      encoding: "Encoding…",
      preparing: "Preparing encoder…",
    },
  },
  zh: {
    dropHint:
      "支持 MP4 / MOV / MKV / WebM / AVI 等，单个最大 2 GB · 由浏览器解码能力决定",
    mode: { ratio: "按比例", exact: "精确尺寸", scale: "百分比" },
    output: { source: "保持原格式", mp4: "MP4 (H.264)", webm: "WebM (VP9)" },
    quality: { low: "更小体积", medium: "均衡", high: "更高画质" },
    ratio: {
      "9:16": "9:16 竖屏",
      "1:1": "1:1 方形",
      "16:9": "16:9 横屏",
      "4:3": "4:3 横屏",
      "3:4": "3:4 竖屏",
    },
    shortSide4k: "2160（4K 级）",
    errors: {
      dimension: (min, max) => `宽高必须是 ${min} 到 ${max} 之间的偶数。`,
      percent: (min, max) => `缩放比例需在 ${min}% 到 ${max}% 之间。`,
      lockedHeight: (height, min, max) =>
        `锁定宽高比时，按当前源视频比例换算出的高度为 ${height}px，` +
        `超出了 ${min} 到 ${max} 的范围，请调整宽度。`,
      noEncoder: "无法确定可用的编码格式，请更换浏览器后重试。",
    },
    log: {
      scaled: (name, source, output) => `${name}：${source} → 输出 ${output}`,
      cropped: (name, source, crop, output) =>
        `${name}：${source} → 裁切 ${crop} → 输出 ${output}`,
    },
    canvas: {
      probing: "读取视频信息…",
      scaleDisabled: "百分比模式按源比例整幅输出，无需取景",
      label: "视频取景区，拖动画面定位，拖动边框或滚轮缩放",
      resizeHandle: "拖动以缩放视频",
      editHelp: "拖动画面定位 · 拖动边框缩放",
      previewFailed: "无法预览，但仍可按默认取景导出",
      empty: "选择一个视频开始取景",
      play: "播放",
      pause: "暂停",
      oversized: "已超过源分辨率，画质会下降",
    },
    hero: {
      titleLine1: "框好画面，",
      titleLine2: "不改格式。",
      copy: "直接在预览画布里拖动、缩放取景，浏览器原生 WebCodecs 硬件加速按你选好的画面裁切输出，容器格式保持不变。无需上传，也不依赖后端服务。",
    },
    factsLabel: "产品特点",
    facts: {
      hardware: "硬件加速",
      keepFormat: "保持原格式",
      sameContainer: "容器不变",
      noUpload: "无上传请求",
      staysOnDevice: "文件留在设备",
    },
    workspaceLabel: "视频处理工作区",
    downloadTitle: "下载结果",
    settings: {
      heading: "画幅设置",
      modeGroup: "调整方式",
      ratio: "比例",
      shortSide: "短边",
      shortSideHelp: "数字为短边，长边按比例自动计算。",
      dimensions: "宽 × 高（像素）",
      lockAspect: "锁定宽高比（高度由源视频自动推算）",
      percent: "缩放比例",
      percentHelp: "按同一比例缩放宽高，画面不会变形。",
      output: "输出格式",
      quality: "画质",
      qualityHelp: "画质越高，输出体积越大。音频统一转为 Opus。",
      localTitle: "文件不会离开设备",
      localBody: "视频直接交给浏览器原生编解码器处理。",
      processing: (done, total) => `正在处理 ${done}/${total}`,
      start: "开始调整画幅",
      startCount: (count) => `（${count}）`,
      clear: "清空队列",
    },
    explainer: {
      label: "工作方式",
      title: "只有三步，画面由你取景。",
      steps: [
        { title: "读取", body: "浏览器读取本地视频为二进制数据。" },
        { title: "取景", body: "在画布上拖动、缩放，选好要保留的画面。" },
        {
          title: "导出",
          body: "WebCodecs 硬件加速按取景裁切，浏览器生成临时链接下载。",
        },
      ],
    },
    subline: {
      failed: "处理失败",
      probing: "读取视频信息…",
      encoding: "编码中…",
      preparing: "准备编码器…",
    },
  },
});

export type ResizeMessages = (typeof resizeMessages)["en"];
