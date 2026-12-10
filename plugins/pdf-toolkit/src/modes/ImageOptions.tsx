import { useMessages } from "@repo/i18n";
import { errorMessages, formatPdfError } from "../lib/error-messages";
import {
  DPI_PRESETS,
  IMAGE_FORMATS,
  type DpiParse,
  type ImageFormat,
} from "../lib/render-options";
import {
  DEFAULT_GRID_COLUMNS,
  GRID_PRESETS,
  MAX_GRID_TRACKS,
  STITCH_GAP_PRESETS,
  clampGridCount,
  resolveGridDimensions,
  type ImageOutputMode,
  type StitchDirection,
} from "../lib/stitch-layout";
import { selectionMessages } from "./selection-messages";

export interface ImageOptionsProps {
  selectedCount: number;
  outputMode: ImageOutputMode;
  onOutputMode: (value: ImageOutputMode) => void;
  stitchDirection: StitchDirection;
  onStitchDirection: (value: StitchDirection) => void;
  stitchColumnsInput: string;
  onStitchColumnsInput: (value: string) => void;
  stitchRowsInput: string;
  onStitchRowsInput: (value: string) => void;
  stitchGap: number;
  onStitchGap: (value: number) => void;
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

export function parseGridColumns(input: string): number {
  const trimmed = input.trim();
  if (!trimmed || !/^\d+$/.test(trimmed)) return DEFAULT_GRID_COLUMNS;
  const n = Number(trimmed);
  if (n <= 0) return DEFAULT_GRID_COLUMNS;
  return clampGridCount(n, DEFAULT_GRID_COLUMNS);
}

export function parseOptionalGridRows(input: string): number | null {
  const trimmed = input.trim();
  if (!trimmed || !/^\d+$/.test(trimmed)) return null;
  const n = Number(trimmed);
  if (n <= 0) return null;
  return clampGridCount(n, 1);
}

export function ImageOptions(props: ImageOptionsProps) {
  const {
    selectedCount,
    outputMode,
    onOutputMode,
    stitchDirection,
    onStitchDirection,
    stitchColumnsInput,
    onStitchColumnsInput,
    stitchRowsInput,
    onStitchRowsInput,
    stitchGap,
    onStitchGap,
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
  const parsedColumns = parseGridColumns(stitchColumnsInput);
  const parsedRows = parseOptionalGridRows(stitchRowsInput);
  const resolvedGrid = resolveGridDimensions(
    Math.max(1, selectedCount),
    parsedColumns,
    parsedRows,
  );

  return (
    <section className="pdf-image-options">
      <fieldset>
        <legend>{m.outputMode}</legend>
        <label>
          <input
            type="radio"
            name="image-output-mode"
            checked={outputMode === "per-page"}
            onChange={() => onOutputMode("per-page")}
          />{" "}
          {m.perPage}
        </label>
        <label>
          <input
            type="radio"
            name="image-output-mode"
            checked={outputMode === "stitch"}
            onChange={() => onOutputMode("stitch")}
          />{" "}
          {m.stitch}
        </label>
      </fieldset>

      {outputMode === "stitch" && (
        <>
          <fieldset>
            <legend>{m.stitchDirection}</legend>
            <label>
              <input
                type="radio"
                name="image-stitch-direction"
                checked={stitchDirection === "vertical"}
                onChange={() => onStitchDirection("vertical")}
              />{" "}
              {m.vertical}
            </label>
            <label>
              <input
                type="radio"
                name="image-stitch-direction"
                checked={stitchDirection === "horizontal"}
                onChange={() => onStitchDirection("horizontal")}
              />{" "}
              {m.horizontal}
            </label>
            <label>
              <input
                type="radio"
                name="image-stitch-direction"
                checked={stitchDirection === "grid"}
                onChange={() => onStitchDirection("grid")}
              />{" "}
              {m.grid}
            </label>
          </fieldset>

          {stitchDirection === "grid" && (
            <fieldset>
              <legend>{m.gridLayout}</legend>
              <div className="pdf-dpi-presets">
                {GRID_PRESETS.map((preset) => {
                  const active =
                    parsedColumns === preset.columns &&
                    parsedRows === preset.rows;
                  return (
                    <button
                      key={`${preset.columns}x${preset.rows}`}
                      type="button"
                      className={active ? "active" : ""}
                      onClick={() => {
                        onStitchColumnsInput(String(preset.columns));
                        onStitchRowsInput(String(preset.rows));
                      }}
                    >
                      {preset.columns} × {preset.rows}
                    </button>
                  );
                })}
                <button
                  type="button"
                  className={parsedRows === null ? "active" : ""}
                  onClick={() => onStitchRowsInput("")}
                >
                  {m.gridRowsAuto}
                </button>
              </div>
              <label>
                {m.gridColumns}
                <input
                  type="number"
                  min={1}
                  max={MAX_GRID_TRACKS}
                  value={stitchColumnsInput}
                  onChange={(event) => onStitchColumnsInput(event.target.value)}
                  onBlur={() => onStitchColumnsInput(String(parsedColumns))}
                />
              </label>
              <label>
                {m.gridRows}
                <input
                  type="number"
                  min={1}
                  max={MAX_GRID_TRACKS}
                  placeholder={m.gridRowsAuto}
                  value={stitchRowsInput}
                  onChange={(event) => onStitchRowsInput(event.target.value)}
                />
              </label>
              {selectedCount > 0 && (
                <p className="pdf-note">
                  {resolvedGrid.expandedRows
                    ? m.gridExpandedSummary(
                        selectedCount,
                        resolvedGrid.columns,
                        resolvedGrid.rows,
                      )
                    : m.gridSummary(
                        selectedCount,
                        resolvedGrid.columns,
                        resolvedGrid.rows,
                      )}
                </p>
              )}
            </fieldset>
          )}

          <fieldset>
            <legend>{m.stitchGap}</legend>
            <div className="pdf-dpi-presets">
              {STITCH_GAP_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  className={stitchGap === preset ? "active" : ""}
                  onClick={() => onStitchGap(preset)}
                >
                  {preset === 0 ? m.stitchGapNone : `${preset} px`}
                </button>
              ))}
            </div>
          </fieldset>
          <p className="pdf-note">{m.stitchNote}</p>
        </>
      )}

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
