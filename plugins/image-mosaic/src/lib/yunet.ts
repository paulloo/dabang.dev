import type { NormRect } from "@repo/image-core/geometry";
import { assertPixels, type Pixels } from "@repo/image-core/pixels";

/**
 * @file YuNet 人脸检测：输出解码 + NMS。
 *
 * 实测记录（必读，决定了下面的解码算法，不是凭印象写的）：
 *
 * 用 `onnxruntime-node`（仅作为一次性检查脚本的 devDependency，装在系统临时目录里，
 * 从未进入本仓库任何 package.json；本插件运行时不依赖 onnxruntime）加载
 * `face_detection_yunet_2023mar.onnx`（下载后 sha256 核对与 `config.ts` 一致），
 * 调用 `InferenceSession.create` 后读取 `session.inputNames` /
 * `session.outputNames` 及每个张量的 `inputMetadata` / `outputMetadata`，得到：
 *
 * ```
 * inputNames:  ["input"]
 * INPUT  input   shape [1, 3, 640, 640]   ← 固定形状，不是 320×320，也不是动态轴。
 *                                            用 320×320 跑 session.run 会直接报错：
 *                                            "Got invalid dimensions for input:
 *                                            input ... Got: 320 Expected: 640"。
 *
 * outputNames: ["cls_8","cls_16","cls_32","obj_8","obj_16","obj_32",
 *               "bbox_8","bbox_16","bbox_32","kps_8","kps_16","kps_32"]
 * OUTPUT cls_8    [1, 6400, 1]   OUTPUT obj_8    [1, 6400, 1]
 * OUTPUT cls_16   [1, 1600, 1]   OUTPUT obj_16   [1, 1600, 1]
 * OUTPUT cls_32   [1,  400, 1]   OUTPUT obj_32   [1,  400, 1]
 * OUTPUT bbox_8   [1, 6400, 4]   OUTPUT kps_8    [1, 6400, 10]
 * OUTPUT bbox_16  [1, 1600, 4]   OUTPUT kps_16   [1, 1600, 10]
 * OUTPUT bbox_32  [1,  400, 4]   OUTPUT kps_32   [1,  400, 10]
 * ```
 *
 * 6400 = 80², 1600 = 40², 400 = 20² —— 与 640 / stride（8/16/32）严格对应，
 * 证实特征图确实建立在 640×640 输入上。**因此 `config.ts` 的 `YUNET_INPUT_SIZE`
 * 必须是 640，不是任务简介 Step 1 里写的 320**——那是凭经验给的默认值，与这枚
 * 实际导出的模型不符；本文件按实测形状实现，`config.ts` 已相应改为 640。
 *
 * kps_* 输出（5 个关键点）解码后本任务用不上——`FaceBox` 只有 `rect` 和
 * `score`，打码只需要框——因此本文件不解码关键点，避免死代码。
 *
 * bbox / score 解码公式来自 OpenCV 官方 C++ 实现
 * `modules/objdetect/src/face_detect.cpp`（`FaceDetectorYN` 的真正后处理逻辑，
 * `opencv_zoo` 的 Python `yunet.py` 只是调用 `cv2.FaceDetectorYN`，不含解码代码）：
 *
 * ```cpp
 * float cx = (c + bbox[idx*4+0]) * stride;
 * float cy = (r + bbox[idx*4+1]) * stride;
 * float w  = exp(bbox[idx*4+2]) * stride;
 * float h  = exp(bbox[idx*4+3]) * stride;
 * float x1 = cx - w / 2.f;
 * float y1 = cy - h / 2.f;
 * float score = std::sqrt(cls_score * obj_score);
 * ```
 *
 * 其中 `r`/`c` 是该 stride 特征图上的行列格子坐标，`idx = r * featSize + c`。
 * 分数是 `sqrt(cls × obj)`，不是任务简介 prose 里简化说的「obj × cls」——按
 * 真实算法实现，避免 0.6 的阈值在两种公式下代表完全不同的置信度含义。
 */

export type FaceBox = { rect: NormRect; score: number };

/** 生成 bbox/score 用到的三个 stride，对应上面记录的三组输出。 */
const STRIDES = [8, 16, 32] as const;

export function iou(a: NormRect, b: NormRect): number {
  const left = Math.max(a.x, b.x);
  const top = Math.max(a.y, b.y);
  const right = Math.min(a.x + a.width, b.x + b.width);
  const bottom = Math.min(a.y + a.height, b.y + b.height);
  if (right <= left || bottom <= top) return 0;

  const overlap = (right - left) * (bottom - top);
  const union = a.width * a.height + b.width * b.height - overlap;
  return union > 0 ? overlap / union : 0;
}

/** 贪心 NMS：按分数降序取最高分，剔除与其重叠超阈值的候选。不改动输入数组。 */
export function nms(boxes: readonly FaceBox[], iouThreshold: number): FaceBox[] {
  const sorted = [...boxes].sort((a, b) => b.score - a.score);
  const kept: FaceBox[] = [];

  for (const candidate of sorted) {
    if (kept.some((box) => iou(box.rect, candidate.rect) > iouThreshold)) continue;
    kept.push(candidate);
  }

  return kept;
}

/**
 * 把源图等比缩放（保持宽高比，长边贴合 `target`）后居中贴到 `target × target`
 * 的画布上，输出 NCHW（3 × target × target）、[0,1] 归一化的 `Float32Array`。
 *
 * 空白（未覆盖到源图内容的）像素保持为 0——letterbox 惯例的黑边填充。
 *
 * 返回的 `scale` 与 `width`/`height`（源图内容缩放后、贴到画布上的实际尺寸）
 * 足以把模型坐标换算回源图：
 *   offsetX = (target - width) / 2， offsetY = (target - height) / 2
 *   sourceX = (modelX - offsetX) / scale， sourceY 同理。
 * 调用方（第 27 项任务的 worker）在合成 `FaceBox` 时用这三个值做换算，
 * 使识别框最终落在源图坐标系里，而不是这枚方形画布的坐标系里。
 */
export function toRgbTensor(
  pixels: Pixels,
  target: number,
): { data: Float32Array; width: number; height: number; scale: number } {
  assertPixels(pixels);
  if (!(target > 0)) {
    throw new Error("目标尺寸必须是正数。");
  }

  const scale = Math.min(target / pixels.width, target / pixels.height);
  const width = Math.max(1, Math.round(pixels.width * scale));
  const height = Math.max(1, Math.round(pixels.height * scale));
  const offsetX = Math.floor((target - width) / 2);
  const offsetY = Math.floor((target - height) / 2);

  const data = new Float32Array(3 * target * target);
  const channelSize = target * target;

  // 最近邻采样：人脸检测对重采样核不敏感，双线性带来的精度提升换不回额外的
  // 复杂度，且最近邻更容易在测试里断言精确像素来源。
  for (let y = 0; y < height; y += 1) {
    const srcY = Math.min(pixels.height - 1, Math.floor(y / scale));
    const dstY = y + offsetY;
    for (let x = 0; x < width; x += 1) {
      const srcX = Math.min(pixels.width - 1, Math.floor(x / scale));
      const srcIndex = (srcY * pixels.width + srcX) * 4;
      const dstIndex = dstY * target + (x + offsetX);

      data[dstIndex] = pixels.data[srcIndex] / 255;
      data[channelSize + dstIndex] = pixels.data[srcIndex + 1] / 255;
      data[channelSize * 2 + dstIndex] = pixels.data[srcIndex + 2] / 255;
    }
  }

  return { data, width, height, scale };
}

function requireOutput(
  outputs: Readonly<Record<string, Float32Array>>,
  name: string,
): Float32Array {
  const tensor = outputs[name];
  if (!tensor) {
    throw new Error(`模型输出缺少 ${name}，无法解码人脸框。`);
  }
  return tensor;
}

/** 单个 stride 的分数：sqrt(cls × obj)，见文件头引用的 OpenCV 源码。 */
function scoreAt(cls: Float32Array, obj: Float32Array, index: number): number {
  const clsScore = Math.max(0, cls[index]);
  const objScore = Math.max(0, obj[index]);
  return Math.sqrt(clsScore * objScore);
}

/** 单个 stride、单个格子的 bbox 解码，见文件头引用的 OpenCV 源码。 */
function decodeBoxAt(
  bbox: Float32Array,
  index: number,
  row: number,
  col: number,
  stride: number,
): { x1: number; y1: number; width: number; height: number } {
  const base = index * 4;
  const cx = (col + bbox[base]) * stride;
  const cy = (row + bbox[base + 1]) * stride;
  const width = Math.exp(bbox[base + 2]) * stride;
  const height = Math.exp(bbox[base + 3]) * stride;
  return { x1: cx - width / 2, y1: cy - height / 2, width, height };
}

/** 单个 stride 的贡献：按格子遍历，过滤低分，解码出的框写进 `boxes`。 */
function decodeStride(
  outputs: Readonly<Record<string, Float32Array>>,
  stride: number,
  inputSize: number,
  scoreThreshold: number,
  boxes: FaceBox[],
): void {
  const featSize = inputSize / stride;
  const cls = requireOutput(outputs, `cls_${stride}`);
  const obj = requireOutput(outputs, `obj_${stride}`);
  const bbox = requireOutput(outputs, `bbox_${stride}`);

  for (let row = 0; row < featSize; row += 1) {
    for (let col = 0; col < featSize; col += 1) {
      const index = row * featSize + col;
      const score = scoreAt(cls, obj, index);
      if (score < scoreThreshold) continue;

      const box = decodeBoxAt(bbox, index, row, col, stride);
      boxes.push({
        rect: {
          x: box.x1 / inputSize,
          y: box.y1 / inputSize,
          width: box.width / inputSize,
          height: box.height / inputSize,
        },
        score,
      });
    }
  }
}

/**
 * 解码 YuNet 三个 stride 的原始输出为候选人脸框。
 *
 * 坐标归一化在 0..1，但相对的是 `inputSize × inputSize` 这个方形输入张量，
 * 不是源图——源图通常不是正方形，`toRgbTensor` 做了等比缩放 + 居中填充，
 * 两者的坐标系并不重合。把方形张量坐标换算回源图坐标，要用 `toRgbTensor`
 * 返回的 `scale`/`width`/`height`，这一步由调用方（第 27 项任务）完成，
 * 不在这个函数里——本函数不知道源图尺寸，也没有拿到 `scale`。
 *
 * 不做 NMS——`nms` 是单独导出的函数，由调用方对 `decodeFaces` 的结果调用。
 */
export function decodeFaces(
  outputs: Readonly<Record<string, Float32Array>>,
  inputSize: number,
  scoreThreshold: number,
): FaceBox[] {
  const boxes: FaceBox[] = [];
  for (const stride of STRIDES) {
    decodeStride(outputs, stride, inputSize, scoreThreshold, boxes);
  }
  return boxes;
}
