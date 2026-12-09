export type WorkflowTemplateId =
  | "amazon-main"
  | "tiktok-shop"
  | "shopify-product"
  | "xiaohongshu-note"
  | "youtube-thumbnail";

export type ToolRouteId =
  | "/image-optimize"
  | "/image-privacy"
  | "/image-mosaic"
  | "/image-adjust"
  | "/image-watermark"
  | "/background-remover"
  | "/pdf-toolkit"
  | "/video-compress"
  | "/video-resize";

export type DabangAction =
  | {
      type: "workflow";
      templateId: WorkflowTemplateId;
      removeBackground: boolean;
    }
  | {
      type: "tool";
      route: ToolRouteId;
    };

export type LocalizedText = {
  readonly en: string;
  readonly zh: string;
};

export type WorkflowCatalogItem = {
  readonly id: WorkflowTemplateId;
  readonly route: `/workflows/${WorkflowTemplateId}`;
  readonly title: LocalizedText;
  readonly description: LocalizedText;
  readonly aspect: string;
  readonly dimensions: string;
  readonly format: string;
  readonly supportsBackgroundRemoval: boolean;
  readonly steps: readonly string[];
  readonly stepsZh: readonly string[];
};

export type ToolCategory = "image" | "pdf" | "video";

export type ToolCatalogItem = {
  readonly route: ToolRouteId;
  readonly category: ToolCategory;
  readonly title: LocalizedText;
  readonly description: LocalizedText;
  readonly acceptsFiles: boolean;
  readonly capabilities: readonly string[];
};

export const WORKFLOW_CATALOG: readonly WorkflowCatalogItem[] = [
  {
    id: "amazon-main",
    route: "/workflows/amazon-main",
    title: { en: "Amazon Main Image", zh: "亚马逊商品主图" },
    description: {
      en: "Pure white #FFFFFF 1:1 square, 2000px JPEG with ~85% product framing.",
      zh: "纯白 #FFFFFF 1:1 正方形，2000px JPEG，主体约占画面 85%。",
    },
    aspect: "1:1",
    dimensions: "2000×2000",
    format: "JPEG",
    supportsBackgroundRemoval: true,
    steps: ["Decode", "Fit 1:1 #FFFFFF", "Resize 2000px", "JPEG"],
    stepsZh: ["解码", "适配 1:1 纯白底", "缩放至 2000px", "编码 JPEG"],
  },
  {
    id: "tiktok-shop",
    route: "/workflows/tiktok-shop",
    title: { en: "TikTok Shop Product", zh: "TikTok Shop 商品图" },
    description: {
      en: "White-background 1:1 square photo resized to 1200px under 5 MB.",
      zh: "白底 1:1 正方形商品图，缩放至 1200px 且体积不超过 5 MB。",
    },
    aspect: "1:1",
    dimensions: "1200×1200",
    format: "JPEG (≤5MB)",
    supportsBackgroundRemoval: true,
    steps: ["Decode", "Fit 1:1 #FFFFFF", "Resize 1200px", "JPEG ≤5MB"],
    stepsZh: ["解码", "适配 1:1 纯白底", "缩放至 1200px", "编码 JPEG ≤5MB"],
  },
  {
    id: "shopify-product",
    route: "/workflows/shopify-product",
    title: { en: "Shopify Product Photo", zh: "Shopify 商品照片" },
    description: {
      en: "Crisp 2048×2048 white-background square product image for store zoom.",
      zh: "白底 2048×2048 高清正方形商品照，支持店铺放大预览。",
    },
    aspect: "1:1",
    dimensions: "2048×2048",
    format: "JPEG",
    supportsBackgroundRemoval: true,
    steps: ["Decode", "Fit 1:1 #FFFFFF", "Resize 2048px", "JPEG"],
    stepsZh: ["解码", "适配 1:1 纯白底", "缩放至 2048px", "编码 JPEG"],
  },
  {
    id: "xiaohongshu-note",
    route: "/workflows/xiaohongshu-note",
    title: { en: "Xiaohongshu 3:4 Note", zh: "小红书 3:4 配图" },
    description: {
      en: "Vertical 3:4 full-bleed cover crop resized to 1080×1440 JPEG.",
      zh: "竖屏 3:4 全画幅裁剪，输出 1080×1440 JPEG 配图。",
    },
    aspect: "3:4",
    dimensions: "1080×1440",
    format: "JPEG",
    supportsBackgroundRemoval: false,
    steps: ["Decode", "Crop 3:4", "Resize 1440px", "JPEG"],
    stepsZh: ["解码", "裁剪 3:4 竖图", "缩放至 1440px", "编码 JPEG"],
  },
  {
    id: "youtube-thumbnail",
    route: "/workflows/youtube-thumbnail",
    title: { en: "YouTube Thumbnail", zh: "YouTube 缩略图" },
    description: {
      en: "Widescreen 16:9 crop at 1280×720 compressed under 2 MB.",
      zh: "16:9 宽屏裁剪至 1280×720，体积控制在 2 MB 以内。",
    },
    aspect: "16:9",
    dimensions: "1280×720",
    format: "JPEG (<2MB)",
    supportsBackgroundRemoval: false,
    steps: ["Decode", "Crop 16:9", "Resize 1280px", "JPEG <2MB"],
    stepsZh: ["解码", "裁剪 16:9 宽屏", "缩放至 1280px", "编码 JPEG <2MB"],
  },
] as const;

export const TOOL_CATALOG: readonly ToolCatalogItem[] = [
  {
    route: "/image-optimize",
    category: "image",
    title: { en: "Image Optimize", zh: "图片优化" },
    description: {
      en: "Batch-resize and re-encode JPG, PNG, BMP, GIF, TIFF, or WebP to WebP with ZIP export.",
      zh: "在浏览器内将多格式图片批量缩放并转为 WebP，支持打包 ZIP 导出。",
    },
    acceptsFiles: true,
    capabilities: ["batch", "webp", "zip", "offline"],
  },
  {
    route: "/image-privacy",
    category: "image",
    title: { en: "Image Privacy", zh: "图片隐私清理" },
    description: {
      en: "Inspect and losslessly strip EXIF, GPS, and XMP metadata from JPEG, PNG, and WebP photos.",
      zh: "查看并无损清除图片中的 EXIF、GPS 定位与 XMP 元数据，支持批量处理。",
    },
    acceptsFiles: true,
    capabilities: ["exif", "gps", "batch", "offline"],
  },
  {
    route: "/image-mosaic",
    category: "image",
    title: { en: "Image Redact", zh: "图片打码" },
    description: {
      en: "Pixelate, blur, or mask faces and sensitive regions using box selection, brush, or local face detection.",
      zh: "对图片局部打马赛克、模糊或纯色遮挡，支持框选、涂抹与本地人脸识别。",
    },
    acceptsFiles: true,
    capabilities: ["mosaic", "blur", "face-detect", "offline"],
  },
  {
    route: "/image-adjust",
    category: "image",
    title: { en: "Image Blur & Sharpen", zh: "图片模糊与锐化" },
    description: {
      en: "Apply Gaussian blur or unsharp-mask sharpening with live preview at full resolution.",
      zh: "在浏览器内做高斯模糊或反锐化遮罩锐化，支持实时预览与原分辨率导出。",
    },
    acceptsFiles: true,
    capabilities: ["blur", "sharpen", "offline"],
  },
  {
    route: "/image-watermark",
    category: "image",
    title: { en: "Image Watermark", zh: "图片加水印" },
    description: {
      en: "Batch-apply text or logo watermarks with 3×3 snap, free drag, or full-tile layout.",
      zh: "批量添加文字或 Logo 水印，支持九宫格对齐、自由拖拽与满图平铺。",
    },
    acceptsFiles: true,
    capabilities: ["watermark", "batch", "offline"],
  },
  {
    route: "/background-remover",
    category: "image",
    title: { en: "Background Remover", zh: "背景移除" },
    description: {
      en: "Remove image backgrounds locally with WebGPU and export transparent PNG or solid fills.",
      zh: "在浏览器内通过 WebGPU 去除图片背景，导出透明 PNG 或纯色底图。",
    },
    acceptsFiles: true,
    capabilities: ["webgpu", "cutout", "batch", "offline"],
  },
  {
    route: "/pdf-toolkit",
    category: "pdf",
    title: { en: "PDF Toolkit", zh: "PDF 工具箱" },
    description: {
      en: "Merge, split, reorder, rotate, delete PDF pages, add watermarks or page numbers, and export images.",
      zh: "在本地合并、拆分、重排、旋转、删除 PDF 页面，添加水印与页码或转图片。",
    },
    acceptsFiles: true,
    capabilities: ["merge", "split", "page-numbers", "offline"],
  },
  {
    route: "/video-compress",
    category: "video",
    title: { en: "Video Compress", zh: "视频压缩" },
    description: {
      en: "Compress and transcode MP4, MOV, AVI, MKV, or WebM videos to WebM locally via WebCodecs.",
      zh: "使用浏览器 WebCodecs 硬件加速将视频本地压缩并转为 WebM，无需上传。",
    },
    acceptsFiles: true,
    capabilities: ["webcodecs", "webm", "batch", "offline"],
  },
  {
    route: "/video-resize",
    category: "video",
    title: { en: "Video Resize", zh: "视频画幅调整" },
    description: {
      en: "Resize video dimensions or switch 9:16, 1:1, and 16:9 presets with crop, pad, or stretch.",
      zh: "在本地调整视频宽高尺寸与 9:16 / 1:1 / 16:9 画幅比例，支持裁剪与补边。",
    },
    acceptsFiles: true,
    capabilities: ["resize", "aspect-ratio", "batch", "offline"],
  },
] as const;

const WORKFLOW_BY_ID = new Map<WorkflowTemplateId, WorkflowCatalogItem>(
  WORKFLOW_CATALOG.map((item) => [item.id, item]),
);

const TOOL_BY_ROUTE = new Map<ToolRouteId, ToolCatalogItem>(
  TOOL_CATALOG.map((item) => [item.route, item]),
);

export function getWorkflowItem(id: WorkflowTemplateId): WorkflowCatalogItem;
export function getWorkflowItem(id: string): WorkflowCatalogItem | undefined;
export function getWorkflowItem(id: string): WorkflowCatalogItem | undefined {
  return WORKFLOW_BY_ID.get(id as WorkflowTemplateId);
}

export function getToolItem(route: ToolRouteId): ToolCatalogItem;
export function getToolItem(route: string): ToolCatalogItem | undefined;
export function getToolItem(route: string): ToolCatalogItem | undefined {
  return TOOL_BY_ROUTE.get(route as ToolRouteId);
}

const BG_REMOVAL_PATTERN =
  /去背景|抠图|白底抠图|去除背景|去掉背景|移除背景|消除背景|背景移除|透明底|透明背景|\bremove\s+(?:the\s+)?back\s*ground\b|\bbg\s*remov(?:al|e)\b|\bbackground\s+remov(?:al|er)\b|\bcut\s*out\b|\btransparent\s+(?:bg|background)\b|\bno\s+background\b/i;

const AMAZON_WORKFLOW_PATTERN =
  /(?:亚马逊.*?(?:主图|商品图|详情图|产品图|白底图|商品照|产品照|白底|配图|照片|图片|1:1|1：1|2000)|(?:做|生成|制作|处理|转成|做成).*?亚马逊.*?(?:图|照)|\bamazon\b.*?(?:main\s*(?:image|photo|listing)?|listing\s*(?:image|photo)?|product\s*(?:image|photo|pic|shot)|white\s*back\s*ground|square|2000|1:1)|(?:main\s*image|product\s*photos?).*?\bamazon\b)/i;

const TIKTOK_WORKFLOW_PATTERN =
  /(?:tiktok\s*shop|tiktok\s*小店|\btiktok\b.*?(?:商品图|主图|白底|产品图|product\s*(?:image|photo|pic)|main\s*image|listing))/i;

const SHOPIFY_WORKFLOW_PATTERN =
  /(?:\bshopify\b.*?(?:商品|产品|主图|白底|照片|图片|图|店铺|store|shop|product|photo|image|pic|listing|2048|square|zoom)|(?:product\s*(?:photo|image)s?|商品图|产品图).*?\bshopify\b)/i;

const XIAOHONGSHU_WORKFLOW_PATTERN =
  /(?:(?:小红书|xiaohongshu|rednote|\bxhs\b).*?(?:3:4|3：4|配图|封面|笔记图|竖图|图片|照片|图|1080|1440|post\s*(?:image|photo)|note\s*(?:image|cover)|cover|photo|image|pic)|(?:3:4|3：4).*?(?:小红书|xiaohongshu|rednote|\bxhs\b))/i;

const YOUTUBE_WORKFLOW_PATTERN =
  /(?:(?:youtube|\byt\b).*?(?:thumbnail|thumbnails|thumb|cover|16:9|1280|720|2\s*mb|缩略图|封面图|封面)|(?:thumbnail|thumbnails|缩略图).*?(?:youtube|\byt\b))/i;

const PDF_TOOL_PATTERN =
  /(?:(?:合并|拆分|分割|重排|排序|旋转|删除|删页|加水印|水印|加页码|页码|转图片|转成图片|转图|提取|工具|处理|编辑|压缩).*?\bpdf\b|\bpdf\b.*?(?:合并|拆分|分割|重排|排序|旋转|删除|水印|页码|转图片|转图|工具|处理|压缩|提取)|\b(?:merge|combine|split|reorder|rotate|delete|remove|watermark|page\s*number|pages?|convert|to\s*image|dpi|toolkit|edit|extract)\b.*\bpdf\b|\bpdf\b.*\b(?:merge|combine|split|reorder|rotate|delete|pages?|watermark|number|image|dpi|toolkit)\b)/i;

const VIDEO_COMPRESS_PATTERN =
  /(?:(?:压缩|压小|减小|变小|瘦身|体积|转\s*webm).*?(?:视频|mp4|mov|avi|mkv|webm)|(?:视频|mp4|mov|avi|mkv).*?(?:压缩|压小|变小|瘦身|转\s*webm|太大)|\b(?:compress|shrink|reduce|smaller|webm|transcode|optimize)\b.*\b(?:video|mp4|mov|avi|mkv|webm|clip|footage)\b|\b(?:video|mp4|mov|avi|mkv|clip|footage)\b.*\b(?:compress|shrink|reduce|smaller|size|webm)\b)/i;

const VIDEO_RESIZE_PATTERN =
  /(?:(?:调整|修改|改|裁剪|缩放|补边|拉伸).*?(?:视频|mp4|mov|avi|mkv|webm).*?(?:尺寸|分辨率|大小|比例|画幅|宽高|9:16|16:9|1:1)|(?:调整|修改|改|缩放|裁剪).*?视频(?:尺寸|分辨率|比例|画幅)|视频(?:尺寸|分辨率|画幅|裁剪|缩放|比例)|\b(?:resize|crop|scale|aspect|ratio|dimension|resolution|pad|stretch|9:16|16:9|1:1)\b.*\b(?:video|mp4|mov|avi|mkv|webm|clip)\b|\b(?:video|mp4|mov|avi|mkv|webm|clip)\b.*\b(?:resize|crop|scale|aspect|ratio|dimension|resolution|width|height)\b)/i;

const IMAGE_PRIVACY_PATTERN =
  /(?:(?:清除|清理|去除|去掉|删除|擦除|抹除|查看|检查|脱敏).*?(?:exif|gps|xmp|元数据|定位|位置信息|拍摄信息|相机信息|metadata)|(?:exif|gps|xmp|元数据|metadata).*?(?:清除|清理|去除|去掉|删除|擦除|查看|检查|strip|remove|clean|clear|delete|wipe|view|inspect|check)|(?:strip|remove|clean|clear|delete|wipe|scrub)\b.*?\b(?:exif|gps|xmp|metadata)\b|(?:图片|照片|图像|image|photo).*?(?:隐私|privacy)|隐私清理)/i;

const IMAGE_MOSAIC_PATTERN =
  /(?:打码|马赛克|遮挡|遮盖|模糊人脸|人脸打码|人脸模糊|\bmosaic\b|\bpixelate\b|\bredact\b|\bcensor\b|\bface\s*blur\b|\bblur\s*(?:face|faces|plate|license|sensitive|region|area|part)s?\b)/i;

const IMAGE_WATERMARK_PATTERN =
  /(?:加水印|添加水印|打水印|图片水印|批量水印|水印|\bwatermark(?:s|ing)?\b)/i;

const IMAGE_ADJUST_PATTERN =
  /(?:高斯模糊|反锐化|锐化|变清晰|\bsharpen(?:ing)?\b|\bunsharp\b|\bgaussian\s*blur\b|(?:模糊|blur).*?(?:图片|照片|图像|image|photo|picture)|(?:图片|照片|图像|image|photo|picture).*?(?:模糊|blur))/i;

const IMAGE_OPTIMIZE_PATTERN =
  /(?:(?:转成|转为|转换成|转换为|导出为?).*?webp|\b(?:convert|export|encode)\b.*?\bwebp\b|(?:压缩|优化|缩小|瘦身|缩放).*?(?:图片|照片|图像|jpg|jpeg|png|bmp|gif|tiff|webp|ico)|(?:图片|照片|图像|jpg|jpeg|png|bmp|gif|tiff|webp|ico).*?(?:压缩|优化|转\s*webp|变小|缩放)|\b(?:compress|optimize|shrink|resize|convert)\b.*\b(?:image|images|photo|photos|pic|pics|jpg|jpeg|png|webp|gif|bmp|tiff)\b|\b(?:image|images|photo|photos)\b.*\b(?:compress|optimize|optimization|shrink|resize|to\s*webp)\b)/i;

const ATTACHED_IMAGE_INTENT_PATTERN =
  /(?:optimize|compress|shrink|resize|convert|webp|优化|压缩|处理一下|帮我处理|压一下|缩小|转换)/i;

/**
 * Deterministic bilingual intent router mapping user prompts (and optional
 * attached files) to one of Dabang's 5 workflows or 9 standalone local tools.
 */
export function matchLocalAction(
  prompt: string,
  attachedFileCount: number,
): DabangAction | null {
  const text = prompt.trim();
  if (!text) return null;

  const removeBackground = BG_REMOVAL_PATTERN.test(text);

  if (AMAZON_WORKFLOW_PATTERN.test(text)) {
    return {
      type: "workflow",
      templateId: "amazon-main",
      removeBackground,
    };
  }
  if (TIKTOK_WORKFLOW_PATTERN.test(text)) {
    return {
      type: "workflow",
      templateId: "tiktok-shop",
      removeBackground,
    };
  }
  if (SHOPIFY_WORKFLOW_PATTERN.test(text)) {
    return {
      type: "workflow",
      templateId: "shopify-product",
      removeBackground,
    };
  }
  if (XIAOHONGSHU_WORKFLOW_PATTERN.test(text)) {
    return {
      type: "workflow",
      templateId: "xiaohongshu-note",
      removeBackground: false,
    };
  }
  if (YOUTUBE_WORKFLOW_PATTERN.test(text)) {
    return {
      type: "workflow",
      templateId: "youtube-thumbnail",
      removeBackground: false,
    };
  }

  if (
    PDF_TOOL_PATTERN.test(text) ||
    (attachedFileCount > 0 && /\bpdf\b/i.test(text))
  ) {
    return { type: "tool", route: "/pdf-toolkit" };
  }
  if (VIDEO_COMPRESS_PATTERN.test(text)) {
    return { type: "tool", route: "/video-compress" };
  }
  if (VIDEO_RESIZE_PATTERN.test(text)) {
    return { type: "tool", route: "/video-resize" };
  }
  if (IMAGE_PRIVACY_PATTERN.test(text)) {
    return { type: "tool", route: "/image-privacy" };
  }
  if (IMAGE_MOSAIC_PATTERN.test(text)) {
    return { type: "tool", route: "/image-mosaic" };
  }
  if (IMAGE_WATERMARK_PATTERN.test(text)) {
    return { type: "tool", route: "/image-watermark" };
  }
  if (IMAGE_ADJUST_PATTERN.test(text)) {
    return { type: "tool", route: "/image-adjust" };
  }
  if (removeBackground) {
    return { type: "tool", route: "/background-remover" };
  }
  if (
    IMAGE_OPTIMIZE_PATTERN.test(text) ||
    (attachedFileCount > 0 && ATTACHED_IMAGE_INTENT_PATTERN.test(text))
  ) {
    return { type: "tool", route: "/image-optimize" };
  }

  return null;
}

const DABANG_ACTION_BLOCK_RE = /```dabang-action[ \t]*\r?\n?([\s\S]*?)```/gi;
const UNCLOSED_ACTION_BLOCK_RE = /```dabang-action[\s\S]*$/i;

function validateParsedAction(value: unknown): DabangAction | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const candidate = value as Record<string, unknown>;

  if (candidate.type === "workflow") {
    if (typeof candidate.templateId !== "string") return null;
    const workflow = getWorkflowItem(candidate.templateId);
    if (!workflow) return null;
    const wantsRemoval = candidate.removeBackground === true;
    return {
      type: "workflow",
      templateId: workflow.id,
      removeBackground: wantsRemoval && workflow.supportsBackgroundRemoval,
    };
  }

  if (candidate.type === "tool") {
    if (typeof candidate.route !== "string") return null;
    const tool = getToolItem(candidate.route);
    if (!tool) return null;
    return {
      type: "tool",
      route: tool.route,
    };
  }

  return null;
}

/**
 * Extracts and validates an optional ```` ```dabang-action ... ``` ```` JSON
 * block emitted by the on-device LLM, stripping it from `cleanText` and
 * rejecting any unknown workflow IDs or tool routes.
 */
export function parseLlmActionBlock(text: string): {
  cleanText: string;
  action: DabangAction | null;
} {
  let action: DabangAction | null = null;
  const withoutClosed = text.replace(
    DABANG_ACTION_BLOCK_RE,
    (_full, rawJson: string) => {
      if (!action) {
        try {
          const parsed: unknown = JSON.parse(rawJson.trim());
          action = validateParsedAction(parsed);
        } catch {
          // Malformed JSON blocks are stripped safely without triggering an action.
        }
      }
      return "";
    },
  );

  const withoutUnclosed = withoutClosed.replace(UNCLOSED_ACTION_BLOCK_RE, "");
  const cleanText = withoutUnclosed.replace(/\n{3,}/g, "\n\n").trim();

  return { cleanText, action };
}

export function buildSystemPrompt(): string {
  const workflowLines = WORKFLOW_CATALOG.map(
    (w) =>
      `- ${w.id}: ${w.title.en} (${w.aspect}, ${w.dimensions}, ${w.format}, removeBackground=${w.supportsBackgroundRemoval})`,
  ).join("\n");

  const toolLines = TOOL_CATALOG.map((t) => `- ${t.route}: ${t.title.en}`).join(
    "\n",
  );

  return [
    "You are Dabang Local AI, an assistant running completely locally in the user's browser via WebGPU.",
    "Always reply in the same language the user writes in. Be accurate, concise, and practical. Never make up facts or claim files were uploaded.",
    "When the user asks to process images, PDFs, or videos using Dabang Local Studio, append ONE fenced dabang-action JSON block at the very end using ONLY these exact IDs or routes:",
    'Workflows (JSON: {"type":"workflow","templateId":"<id>","removeBackground":<boolean>}):',
    workflowLines,
    'Tools (JSON: {"type":"tool","route":"<route>"}):',
    toolLines,
    "Example:",
    "```dabang-action",
    '{"type":"workflow","templateId":"amazon-main","removeBackground":false}',
    "```",
    "For regular questions or writing requests without local file processing, do NOT include any dabang-action block.",
  ].join("\n");
}

export function buildInstantReply(
  action: DabangAction,
  attachedFileCount: number,
  locale: "en" | "zh",
): string {
  if (action.type === "workflow") {
    const item = getWorkflowItem(action.templateId);
    if (locale === "zh") {
      const removalNote = action.removeBackground ? "，并已开启本地去背景" : "";
      const fileNote =
        attachedFileCount > 0
          ? `已就绪 ${attachedFileCount} 个附件，请点击下方卡片确认并在浏览器本地运行。`
          : "请在下方卡片附加图片或直接打开工作流，全程在浏览器本地执行，零上传。";
      return `已匹配本地工作流：**${item.title.zh}**（${item.aspect} · ${item.dimensions} · ${item.format}）${removalNote}。\n\n${fileNote}`;
    }
    const removalNote = action.removeBackground
      ? " with on-device background removal enabled"
      : "";
    const fileNote =
      attachedFileCount > 0
        ? `Your ${attachedFileCount} attached file${attachedFileCount === 1 ? " is" : "s are"} ready — confirm and run locally in the card below.`
        : "Attach images here or open the workflow directly in the card below — everything runs locally in your browser with zero uploads.";
    return `Matched local workflow: **${item.title.en}** (${item.aspect}, ${item.dimensions}, ${item.format})${removalNote}.\n\n${fileNote}`;
  }

  const tool = getToolItem(action.route);
  if (locale === "zh") {
    const fileNote =
      attachedFileCount > 0
        ? `当前已附加 ${attachedFileCount} 个文件，请通过下方卡片进入本地工具继续处理。`
        : "请通过下方卡片打开该本地工具，文件仅在当前浏览器中处理，绝不上传。";
    return `已匹配本地工具：**${tool.title.zh}**（${tool.description.zh}）\n\n${fileNote}`;
  }

  const fileNote =
    attachedFileCount > 0
      ? `You have ${attachedFileCount} attached file${attachedFileCount === 1 ? "" : "s"} — open the local tool from the card below to process directly in your browser.`
      : "Open the local tool from the card below to process files privately on your device with zero uploads.";
  return `Matched local tool: **${tool.title.en}** — ${tool.description.en}\n\n${fileNote}`;
}
