import { WatermarkControls } from "@repo/watermark-core/controls";
import {
  drawWatermark,
  type WatermarkSettings,
} from "@repo/watermark-core/render";
import { useCallback } from "react";
import { StampPreview, type PreviewFrame } from "../components/StampPreview";
import type {
  PageThumbnails,
  ThumbnailState,
} from "../hooks/use-page-thumbnails";
import { validateWatermark } from "../lib/watermark-options";

export interface WatermarkModeProps {
  settings: WatermarkSettings;
  onSettingsChange: (next: WatermarkSettings) => void;
  logoFile: File | null;
  /** Logo 位图就绪后递增，触发预览重绘 */
  logoVersion: number;
  logoError: string | null;
  onLogoChange: (file: File | null) => void;
  onSavePreset: () => void;
  presetSaved: boolean;
  previewPage: number;
  thumbnail: ThumbnailState | undefined;
  observe: PageThumbnails["observe"];
}

export function WatermarkMode(props: WatermarkModeProps) {
  const {
    settings,
    onSettingsChange,
    logoFile,
    logoVersion,
    logoError,
    onLogoChange,
    onSavePreset,
    presetSaved,
    previewPage,
    thumbnail,
    observe,
  } = props;
  const invalid = logoError ?? validateWatermark(settings, logoFile !== null);

  const paint = useCallback(
    (ctx: CanvasRenderingContext2D, frame: PreviewFrame) => {
      if (invalid) return;
      // 与导出同一个绘制函数、同一个比例的透明画布（spec 015 决策 1）。
      const layer = new OffscreenCanvas(frame.width, frame.height);
      drawWatermark(layer, settings);
      ctx.drawImage(layer, 0, 0);
    },
    // logoVersion：Logo 位图在 watermark-core 模块内，换图后需要重绘。
    // eslint-disable-next-line @eslint-react/exhaustive-deps
    [settings, invalid, logoVersion],
  );

  return (
    <section className="pdf-stamp" aria-label="水印参数">
      <StampPreview
        page={previewPage}
        thumbnail={thumbnail}
        observe={observe}
        paint={paint}
      />
      <div className="pdf-stamp-controls">
        <WatermarkControls
          settings={settings}
          onSettingsChange={onSettingsChange}
          logoFileName={logoFile?.name ?? null}
          onLogoFileChange={onLogoChange}
          onSavePreset={onSavePreset}
          presetSaved={presetSaved}
          allowFreePlacement={false}
        />
        {invalid && (
          <p className="pdf-error" role="alert">
            {invalid}
          </p>
        )}
        <p className="pdf-note">
          水印以透明图像叠加在页面最上层，与图片工具的预设通用。
        </p>
      </div>
    </section>
  );
}
