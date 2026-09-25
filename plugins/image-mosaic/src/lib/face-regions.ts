/**
 * @file 把 YuNet 检测出的人脸框转换成与手画矩形完全一样的可编辑 Region。
 *
 * 这里刻意不碰 history：调用方（`ImageMosaicPlugin.tsx`）把 `facesToRegions` 的
 * 结果整批 `pushHistory` 一次，让一次撤销能撤掉整批检测结果，而不是逐个撤销
 * ——批量与单步撤销的耦合关系必须体现在调用方那一次 `setHistory`，不该也不能
 * 在这个纯函数内部实现。这个文件只负责纯粹的数据转换，方便独立测试。
 */
import type { FaceBox } from "./yunet";
import { addRegion, createRegion, type Region } from "./regions";

/** 把一批 FaceBox 追加为普通矩形区域，不改动传入的 `regions`。 */
export function facesToRegions(
  regions: readonly Region[],
  faces: readonly FaceBox[],
): Region[] {
  return faces.reduce<Region[]>(
    (acc, face) =>
      addRegion(acc, createRegion({ kind: "rect", rect: face.rect })),
    [...regions],
  );
}

// 「空结果」与「首次确认」两条文案已移到 `../messages.ts`（`noFaces` /
// `faceConfirm`）。空结果的措辞：模型没识别到，不代表照片里真的没有人脸——
// YuNet 在小脸/侧脸/遮挡上会漏检，见 `spec.md` §2.9 风险。绝不能说成「图中没有人脸」。
