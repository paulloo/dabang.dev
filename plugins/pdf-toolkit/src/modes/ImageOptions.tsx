import { useMessages } from "@repo/i18n";
import { errorMessages, formatPdfError } from "../lib/error-messages";
import {
  DPI_PRESETS,
  IMAGE_FORMATS,
  type DpiParse,
  type ImageFormat,
} from "../lib/render-options";
import { selectionMessages } from "./selection-messages";

export interface ImageOptionsProps {
  format: ImageFormat;
  onFormat: (value: ImageFormat) => void;
  dpiInput: string;
  onDpiInput: (value: string) => void;
  dpiParse: DpiParse;
  quality: number;
  onQuality: (value: number) => void;
  transparent: boolean;
  onTransparent: (value: boolean) => void;
}

export function ImageOptions(props: ImageOptionsProps) {
  const {
    format,
    onFormat,
    dpiInput,
    onDpiInput,
    dpiParse,
    quality,
    onQuality,
    transparent,
    onTransparent,
  } = props;
  const m = useMessages(selectionMessages).image;
  const errors = useMessages(errorMessages);
  const formatSpec = IMAGE_FORMATS[format];
  return (
    <section className="pdf-image-options">
      <fieldset>
        <legend>{m.format}</legend>
        {(Object.keys(IMAGE_FORMATS) as ImageFormat[]).map((value) => (
          <label key={value}>
            <input
              type="radio"
              name="image-format"
              checked={format === value}
              onChange={() => onFormat(value)}
            />{" "}
            {IMAGE_FORMATS[value].label}
          </label>
        ))}
      </fieldset>

      <fieldset>
        <legend>{m.resolution}</legend>
        <div className="pdf-dpi-presets">
          {DPI_PRESETS.map((preset) => (
            <button
              key={preset}
              type="button"
              className={dpiInput === String(preset) ? "active" : ""}
              onClick={() => onDpiInput(String(preset))}
            >
              {preset} DPI
            </button>
          ))}
        </div>
        <label>
          {m.customDpi}
          <input
            value={dpiInput}
            inputMode="numeric"
            onChange={(event) => onDpiInput(event.target.value)}
          />
        </label>
        {!dpiParse.ok && (
          <p className="pdf-error" role="alert">
            {formatPdfError(dpiParse.error, errors)}
          </p>
        )}
      </fieldset>

      {formatSpec.supportsQuality && (
        <label className="pdf-quality">
          {m.quality(Math.round(quality * 100))}
          <input
            type="range"
            min={0.1}
            max={1}
            step={0.05}
            value={quality}
            onChange={(event) => onQuality(Number(event.target.value))}
          />
        </label>
      )}

      {formatSpec.supportsAlpha ? (
        <label className="pdf-transparent">
          <input
            type="checkbox"
            checked={transparent}
            onChange={(event) => onTransparent(event.target.checked)}
          />{" "}
          {m.transparent}
        </label>
      ) : (
        <p className="pdf-note">{m.jpegNote}</p>
      )}
    </section>
  );
}
