import { defineMessages, getMessages } from "@repo/i18n";
import type { Locale } from "@repo/i18n";
import {
  RENDER_ERRORS,
  renderErrorKey,
  type RenderErrorKey,
} from "./lib/render-errors";
import {
  DEFAULT_SETTINGS,
  DEFAULT_WATERMARK_TEXT,
  type Anchor,
  type Outline,
  type Placement,
  type Source,
  type WatermarkSettings,
} from "./lib/watermark-settings";

type WatermarkMessages = {
  defaultText: string;
  content: {
    legend: string;
    kindAria: string;
    kinds: Record<Source["kind"], string>;
    text: string;
    size: string;
    color: string;
    weight: string;
    outline: string;
    outlines: Record<Outline, string>;
    logo: string;
    logoSelected: (name: string) => string;
    clear: string;
    logoWidth: string;
  };
  position: {
    legend: string;
    modeAria: string;
    modes: Record<Placement["mode"], string>;
    anchors: Record<Anchor, string>;
    anchorGridAria: string;
    freeHint: string;
    offsetX: string;
    offsetY: string;
    tileAngle: string;
    gapX: string;
    gapY: string;
    stagger: string;
  };
  general: {
    legend: string;
    opacity: string;
    rotation: string;
    rotationTileHint: string;
  };
  preset: {
    legend: string;
    save: string;
    saved: string;
  };
  renderErrors: Record<RenderErrorKey, string>;
};

export const watermarkMessages = defineMessages<WatermarkMessages>({
  en: {
    defaultText: DEFAULT_WATERMARK_TEXT,
    content: {
      legend: "Watermark",
      kindAria: "Watermark type",
      kinds: { text: "Text", logo: "Logo" },
      text: "Text",
      size: "Size",
      color: "Color",
      weight: "Weight",
      outline: "Outline",
      outlines: { none: "None", stroke: "Stroke", shadow: "Shadow" },
      logo: "Logo image",
      logoSelected: (name) => `Selected: ${name}`,
      clear: "Clear",
      logoWidth: "Logo width",
    },
    position: {
      legend: "Position",
      modeAria: "Placement mode",
      modes: { anchor: "Anchor", free: "Free", tile: "Tile" },
      anchors: {
        tl: "Top left",
        tc: "Top center",
        tr: "Top right",
        ml: "Middle left",
        mc: "Center",
        mr: "Middle right",
        bl: "Bottom left",
        bc: "Bottom center",
        br: "Bottom right",
      },
      anchorGridAria: "Choose anchor",
      freeHint: "Drag on the preview, or nudge with the arrow keys.",
      offsetX: "Horizontal offset",
      offsetY: "Vertical offset",
      tileAngle: "Tile angle",
      gapX: "Horizontal spacing",
      gapY: "Vertical spacing",
      stagger: "Staggered rows",
    },
    general: {
      legend: "General",
      opacity: "Opacity",
      rotation: "Rotation",
      rotationTileHint: "In tile mode, rotation follows the tile angle.",
    },
    preset: {
      legend: "Preset",
      save: "Save as default",
      saved: "Saved. It will apply next time you open this tool.",
    },
    // Same strings the render layer throws, so English needs no mapping.
    renderErrors: { ...RENDER_ERRORS },
  },
  zh: {
    defaultText: "仅供验证使用",
    content: {
      legend: "水印内容",
      kindAria: "水印类型",
      kinds: { text: "文字", logo: "Logo" },
      text: "文字内容",
      size: "字号",
      color: "颜色",
      weight: "字重",
      outline: "描边方式",
      outlines: { none: "无", stroke: "描边", shadow: "阴影" },
      logo: "Logo 图片",
      logoSelected: (name) => `已选择：${name}`,
      clear: "清除",
      logoWidth: "Logo 宽度",
    },
    position: {
      legend: "定位",
      modeAria: "定位模式",
      modes: { anchor: "锚点", free: "自由", tile: "平铺" },
      anchors: {
        tl: "左上",
        tc: "上中",
        tr: "右上",
        ml: "左中",
        mc: "居中",
        mr: "右中",
        bl: "左下",
        bc: "下中",
        br: "右下",
      },
      anchorGridAria: "选择锚点",
      freeHint: "在预览上拖动，或用方向键微调位置。",
      offsetX: "水平偏移",
      offsetY: "垂直偏移",
      tileAngle: "平铺角度",
      gapX: "横向间距",
      gapY: "纵向间距",
      stagger: "错位排列",
    },
    general: {
      legend: "通用",
      opacity: "不透明度",
      rotation: "旋转角",
      rotationTileHint: "平铺模式下旋转角由平铺角度决定。",
    },
    preset: {
      legend: "预设",
      save: "保存为默认",
      saved: "已保存，下次打开将自动应用。",
    },
    renderErrors: {
      noCanvas: "当前浏览器不支持离屏画布，无法添加水印。",
      noLogo: "请先上传水印 Logo 图片。",
      tileFailed: "水印平铺失败，请调整间距后重试。",
    },
  },
});

/** `DEFAULT_SETTINGS` with the default watermark text in the given (or current) locale. */
export function getDefaultSettings(locale?: Locale): WatermarkSettings {
  if (DEFAULT_SETTINGS.source.kind !== "text") return DEFAULT_SETTINGS;
  const text = getMessages(watermarkMessages, locale).defaultText;
  return { ...DEFAULT_SETTINGS, source: { ...DEFAULT_SETTINGS.source, text } };
}

/**
 * Translates an error message thrown by the render layer (usually relayed from a
 * worker, which always speaks English). Unknown messages pass through unchanged.
 */
export function localizeRenderError(message: string, locale?: Locale): string {
  const key = renderErrorKey(message);
  return key
    ? getMessages(watermarkMessages, locale).renderErrors[key]
    : message;
}
