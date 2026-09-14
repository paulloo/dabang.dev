/**
 * @file 把 YuNet 检测出的人脸框转换成与手画矩形完全一样的可编辑 Region。
 *
 * 这里刻意不碰 history：调用方（`ImageMosaicPlugin.tsx`）把 `facesToRegions` 的
 * 结果整批 `pushHistory` 一次，让一次撤销能撤掉整批检测结果，而不是逐个撤销
 * ——批量与单步撤销的耦合关系必须体现在调用方那一次 `setHistory`，不该也不能
 * 在这个纯函数内部实现。这个文件只负责纯粹的数据转换，方便独立测试。
 *
 * 两条用户可见文案也放在这里而不是内联在组件里：让「首次确认」与「空结果」
 * 这两条断言不必挂一整个组件测试，可以直接测字符串内容。
 */
import type { FaceBox } from "./yunet";
import { addRegion, createRegion, type Region } from "./regions";

/** 把一批 FaceBox 追加为普通矩形区域，不改动传入的 `regions`。 */
export function facesToRegions(
  regions: readonly Region[],
  faces: readonly FaceBox[],
): Region[] {
  return faces.reduce<Region[]>(
    (acc, face) => addRegion(acc, createRegion({ kind: "rect", rect: face.rect })),
    [...regions],
  );
}

/**
 * 空结果的措辞：模型没识别到，不代表照片里真的没有人脸——YuNet 在小脸/侧脸/
 * 遮挡上会漏检，见 `spec.md` §2.9 风险。绝不能说成「图中没有人脸」。
 */
export const NO_FACES_MESSAGE = "没有识别到人脸，可以手动框选。";

/** 首次点击「自动识别人脸」时的确认文案：一次性下载体积 + 离线承诺。 */
export const FACE_DETECTION_CONFIRM_MESSAGE =
  "自动识别人脸需要一次性下载 227 KB 的模型，之后完全离线。打码本身不需要联网。";
