import { fontString } from "@repo/watermark-core/render";
import { useCallback } from "react";
import { StampPreview, type PreviewFrame } from "../components/StampPreview";
import type {
  PageThumbnails,
  ThumbnailState,
} from "../hooks/use-page-thumbnails";
import { pageNumberOrigin } from "../lib/page-number-layout";
import {
  NUMBER_POSITIONS,
  formatPageNumber,
  type NumberPosition,
  type PageNumberOptions,
} from "../lib/page-number-options";

const POSITION_LABELS: Record<NumberPosition, string> = {
  tl: "左上",
  tc: "上中",
  tr: "右上",
  bl: "左下",
  bc: "下中",
  br: "右下",
};

/** Helvetica 的大写字母高度约为字号的 0.718；预览用它近似导出时的文本框高度。 */
const CAP_HEIGHT = 0.718;

export interface PageNumberModeProps {
  options: PageNumberOptions;
  onChange: (next: PageNumberOptions) => void;
  error: string | null;
  /** 预览所用的页（选中范围的第一页，编号即起始编号） */
  previewPage: number;
  /** 选中页数，用于算出 `{total}`（FR-012） */
  previewTotal: number;
  thumbnail: ThumbnailState | undefined;
  observe: PageThumbnails["observe"];
}

function toNumber(value: string): number {
  return value.trim() === "" ? Number.NaN : Number(value);
}

function numberValue(value: number): number | "" {
  return Number.isFinite(value) ? value : "";
}

export function PageNumberMode({
  options,
  onChange,
  error,
  previewPage,
  previewTotal,
  thumbnail,
  observe,
}: PageNumberModeProps) {
  const set = <K extends keyof PageNumberOptions>(
    key: K,
    value: PageNumberOptions[K],
  ) => onChange({ ...options, [key]: value });

  const paint = useCallback(
    (ctx: CanvasRenderingContext2D, frame: PreviewFrame) => {
      if (error) return;
      const text = formatPageNumber(
        options.template,
        options.startAt,
        options.startAt + previewTotal - 1,
      );
      ctx.font = fontString(options.fontSize * frame.pxPerPt, 400);
      ctx.fillStyle = options.color;
      ctx.textBaseline = "alphabetic";
      const box = {
        width: ctx.measureText(text).width / frame.pxPerPt,
        height: options.fontSize * CAP_HEIGHT,
      };
      const { u, v } = pageNumberOrigin(
        options.position,
        { width: frame.pageWidth, height: frame.pageHeight },
        box,
        options.margin,
      );
      // 可见坐标 y 向上，canvas y 向下；文本基线落在文本框底边。
      ctx.fillText(
        text,
        u * frame.pxPerPt,
        (frame.pageHeight - v) * frame.pxPerPt,
      );
    },
    [options, error, previewTotal],
  );

  return (
    <section className="pdf-stamp" aria-label="页码参数">
      <StampPreview
        page={previewPage}
        thumbnail={thumbnail}
        observe={observe}
        paint={paint}
      />
      <div className="pdf-stamp-controls pdf-number-form">
        <fieldset>
          <legend>位置</legend>
          <div
            className="pdf-number-positions"
            role="group"
            aria-label="页码位置"
          >
            {NUMBER_POSITIONS.map((position) => (
              <button
                key={position}
                type="button"
                aria-label={POSITION_LABELS[position]}
                aria-pressed={options.position === position}
                className={options.position === position ? "active" : ""}
                onClick={() => set("position", position)}
              >
                {POSITION_LABELS[position]}
              </button>
            ))}
          </div>
        </fieldset>
        <label htmlFor="pdf-number-template">
          模板
          <input
            id="pdf-number-template"
            value={options.template}
            onChange={(event) => set("template", event.target.value)}
          />
          <small>
            {"{n}"} 为页码，{"{total}"} 为最后一个页码。
          </small>
        </label>
        <div className="pdf-number-row">
          <label htmlFor="pdf-number-start">
            起始编号
            <input
              id="pdf-number-start"
              type="number"
              inputMode="numeric"
              value={numberValue(options.startAt)}
              onChange={(event) => set("startAt", toNumber(event.target.value))}
            />
          </label>
          <label htmlFor="pdf-number-size">
            字号（pt）
            <input
              id="pdf-number-size"
              type="number"
              value={numberValue(options.fontSize)}
              onChange={(event) =>
                set("fontSize", toNumber(event.target.value))
              }
            />
          </label>
          <label htmlFor="pdf-number-margin">
            边距（pt）
            <input
              id="pdf-number-margin"
              type="number"
              value={numberValue(options.margin)}
              onChange={(event) => set("margin", toNumber(event.target.value))}
            />
          </label>
          <label htmlFor="pdf-number-color">
            颜色
            <input
              id="pdf-number-color"
              type="color"
              value={options.color}
              onChange={(event) => set("color", event.target.value)}
            />
          </label>
        </div>
        {error && (
          <p className="pdf-error" role="alert">
            {error}
          </p>
        )}
        <p className="pdf-note">
          页码只由数字与英文组成时写入为可选中的文字；含中文时以高清图片写入。
        </p>
      </div>
    </section>
  );
}
