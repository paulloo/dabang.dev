import { useMessages } from "@repo/i18n";
import { fontString } from "@repo/watermark-core/render";
import { useCallback } from "react";
import { StampPreview, type PreviewFrame } from "../components/StampPreview";
import type {
  PageThumbnails,
  ThumbnailState,
} from "../hooks/use-page-thumbnails";
import { errorMessages, formatPdfError } from "../lib/error-messages";
import type { PdfError } from "../lib/errors";
import { pageNumberOrigin } from "../lib/page-number-layout";
import {
  NUMBER_POSITIONS,
  formatPageNumber,
  type PageNumberOptions,
} from "../lib/page-number-options";
import { stampMessages } from "./stamp-messages";

/** Helvetica 的大写字母高度约为字号的 0.718；预览用它近似导出时的文本框高度。 */
const CAP_HEIGHT = 0.718;

export interface PageNumberModeProps {
  options: PageNumberOptions;
  onChange: (next: PageNumberOptions) => void;
  error: PdfError | null;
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
  const m = useMessages(stampMessages).numbers;
  const errors = useMessages(errorMessages);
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
    <section className="pdf-stamp" aria-label={m.aria}>
      <StampPreview
        page={previewPage}
        thumbnail={thumbnail}
        observe={observe}
        paint={paint}
      />
      <div className="pdf-stamp-controls pdf-number-form">
        <fieldset>
          <legend>{m.position}</legend>
          <div
            className="pdf-number-positions"
            role="group"
            aria-label={m.positionAria}
          >
            {NUMBER_POSITIONS.map((position) => (
              <button
                key={position}
                type="button"
                aria-label={m.positions[position]}
                aria-pressed={options.position === position}
                className={options.position === position ? "active" : ""}
                onClick={() => set("position", position)}
              >
                {m.positions[position]}
              </button>
            ))}
          </div>
        </fieldset>
        <label htmlFor="pdf-number-template">
          {m.template}
          <input
            id="pdf-number-template"
            value={options.template}
            onChange={(event) => set("template", event.target.value)}
          />
          <small>{m.templateHint("{n}", "{total}")}</small>
        </label>
        <div className="pdf-number-row">
          <label htmlFor="pdf-number-start">
            {m.startAt}
            <input
              id="pdf-number-start"
              type="number"
              inputMode="numeric"
              value={numberValue(options.startAt)}
              onChange={(event) => set("startAt", toNumber(event.target.value))}
            />
          </label>
          <label htmlFor="pdf-number-size">
            {m.fontSize}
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
            {m.margin}
            <input
              id="pdf-number-margin"
              type="number"
              value={numberValue(options.margin)}
              onChange={(event) => set("margin", toNumber(event.target.value))}
            />
          </label>
          <label htmlFor="pdf-number-color">
            {m.color}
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
            {formatPdfError(error, errors)}
          </p>
        )}
        <p className="pdf-note">{m.note}</p>
      </div>
    </section>
  );
}
