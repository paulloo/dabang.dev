import type { PageThumbnails } from "../hooks/use-page-thumbnails";
import type { StampOptions } from "../hooks/use-stamp-options";
import { PageNumberMode } from "./PageNumberMode";
import { WatermarkMode } from "./WatermarkMode";

/**
 * @file 水印 / 页码两个模式的参数面板。由外壳 `React.lazy` 按需加载：水印控件与
 * 绘制代码（watermark-core）只有进入这两个 tab 的用户才需要下载。
 */

export interface StampPanelProps {
  mode: "watermark" | "numbers";
  stamp: StampOptions;
  /** 选中页，升序去重，至少一页 */
  pages: readonly number[];
  thumbnails: PageThumbnails;
}

export default function StampPanel({
  mode,
  stamp,
  pages,
  thumbnails,
}: StampPanelProps) {
  const previewPage = pages[0];
  const thumbnail = thumbnails.thumbnails.get(previewPage);

  if (mode === "watermark") {
    return (
      <WatermarkMode
        settings={stamp.watermark}
        onSettingsChange={stamp.updateWatermark}
        logoFile={stamp.logo.file}
        logoVersion={stamp.logo.version}
        logoError={stamp.logo.error}
        onLogoChange={(file) => void stamp.logo.choose(file)}
        onSavePreset={stamp.saveWatermarkPreset}
        presetSaved={stamp.presetSaved}
        previewPage={previewPage}
        thumbnail={thumbnail}
        observe={thumbnails.observe}
      />
    );
  }
  return (
    <PageNumberMode
      options={stamp.numbers}
      onChange={stamp.setNumbers}
      error={stamp.numbersError}
      previewPage={previewPage}
      previewTotal={pages.length}
      thumbnail={thumbnail}
      observe={thumbnails.observe}
    />
  );
}
