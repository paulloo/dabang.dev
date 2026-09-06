import { ImageDropZone } from "@repo/image-core";

// Walking skeleton: a title plus a drop zone. Parameter model, geometry,
// worker and the rest of the UI land in later tasks of this plan.
const ACCEPT = "image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp";

export function ImageWatermarkPlugin() {
  return (
    <div className="app-shell tool-page image-tool image-watermark-tool">
      <main id="top">
        <section className="hero">
          <div className="hero-copy-group">
            <p className="eyebrow">LOCAL-FIRST IMAGE TOOL</p>
            <h1>批量图片加水印</h1>
            <p className="hero-copy">
              为多张图片添加文字或 Logo 水印，一套参数批量应用，打包为 ZIP
              下载。图片全程留在浏览器内，不会上传。
            </p>
          </div>
        </section>

        <section className="workspace" aria-label="水印工作区">
          <div className="workspace-main">
            <ImageDropZone
              itemCount={0}
              accept={ACCEPT}
              title="拖入图片，可一次多张"
              hint="支持 JPG / PNG / WebP，单张最大 100 MB"
              onFiles={() => {
                /* wired up once the queue lands in a later task */
              }}
            />
          </div>
        </section>
      </main>
    </div>
  );
}
