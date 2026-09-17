import {
  DPI_PRESETS,
  IMAGE_FORMATS,
  type DpiParse,
  type ImageFormat,
} from "../lib/render-options";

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
  const formatSpec = IMAGE_FORMATS[format];
  return (
    <section className="pdf-image-options">
      <fieldset>
        <legend>输出格式</legend>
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
        <legend>分辨率</legend>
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
          自定义 DPI
          <input
            value={dpiInput}
            inputMode="numeric"
            onChange={(event) => onDpiInput(event.target.value)}
          />
        </label>
        {!dpiParse.ok && (
          <p className="pdf-error" role="alert">
            {dpiParse.error}
          </p>
        )}
      </fieldset>

      {formatSpec.supportsQuality && (
        <label className="pdf-quality">
          画质 {Math.round(quality * 100)}%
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
          保留透明背景
        </label>
      ) : (
        <p className="pdf-note">JPEG 不支持透明通道，一律输出白底。</p>
      )}
    </section>
  );
}
