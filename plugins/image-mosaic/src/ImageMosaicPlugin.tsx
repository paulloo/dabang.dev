/**
 * @file 插件外壳：目前只是一个可渲染的占位骨架，负责接线路由与放置一个空的
 * 拖入区。区域模型、像素合成、交互画布与人脸检测都在后续任务里补上——这里
 * 不做任何裁剪/打码逻辑。
 */
import { ImageDropZone } from "@repo/image-core";

const ACCEPT = "image/jpeg,image/png,image/webp";

export function ImageMosaicPlugin() {
  return (
    <div className="app-shell tool-page image-tool image-mosaic-tool">
      <main className="mosaic-shell">
        <h1>图片打码</h1>
        <p>框选或涂抹要遮住的区域，处理全程在本机完成，图片不会上传。</p>
        <ImageDropZone
          itemCount={0}
          accept={ACCEPT}
          hint="支持 JPG / PNG / WebP，单张图片"
          title="拖入一张图片"
          multiple={false}
          onFiles={() => {}}
        />
      </main>
    </div>
  );
}
