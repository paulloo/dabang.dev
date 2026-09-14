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
 * **像素值范围（Task 27 复审补充，real-run 实测）**：`toRgbTensor` 最初把
 * 像素值除以 255 归一化到 [0,1]（"神经网络输入通常这样做"的默认直觉）。用
 * `onnxruntime-node` + 真实 YuNet 权重对一张已知有人脸的照片（512×512 Lena
 * 测试图）跑通整条链路后发现：`obj_*` 分数系统性地趴在 0（`obj` 最大值
 * 0.0008~0.0036，`sqrt(cls×obj)` 因此几乎恒为 0），而已知存在的人脸完全拿不
 * 到及格分——这正是本文件顶部原本警告过的「误把 logits 当概率」的同一种
 * 症状，但根因其实在输入端而不是输出端的激活函数：OpenCV 官方
 * `FaceDetectorYN::detect` 用 `blobFromImage(image, scalefactor=1.0, ...)`
 * 预处理，**scalefactor=1.0 意味着送进模型的是原始 0..255 的像素值，不做
 * 任何归一化**。换回不除以 255 之后，同一张 Lena 图在 stride 32 上出现
 * `obj` 峰值 0.9987、`sqrt(cls×obj)` 峰值 0.91 的高置信度检测；换到一张已知
 * 恰好 29 人的历史合影（1927 年 Solvay 会议照）上，解码 + NMS 后精确输出
 * 29 个框，且都是合理的人脸位置——两次独立的真实图片验证都指向同一个结论。
 * 因此下面的 `toRgbTensor` 直接写入原始像素值，不除以 255。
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
 *
 * ---
 *
 * **复审补充（Fix round 1）**：任务简介原话「归一化坐标必须相对于原图，不是
 * 相对于 320×320 的模型输入」——但 `decodeFaces` 的签名（`outputs, inputSize,
 * scoreThreshold`）没有 `scale`/`offset` 参数，没法在函数内部换算回源图。
 * 这不是本文件的疏漏，是任务签名本身就做不到——复审判定不能把这一步推给
 * 第 27 项任务的 worker 里手写、脱离单测：坐标换算正是最容易埋错的一步。
 *
 * 因此新增 `decodeFacesToSource(outputs, letterbox, scoreThreshold)`：接住
 * `toRgbTensor` 的完整返回值（新增了 `target` 字段，见下方），在这一个
 * 有单测覆盖的函数里把 `decodeFaces` 的方形张量坐标换算成源图归一化坐标。
 * `decodeFaces` 本身保持不变——它「相对于方形输入张量归一化」的约定本身是
 * 自洽且已测试的，问题只在于任务签名不该止步于此。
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
 * 的画布上，输出 NCHW（3 × target × target）、原始 0..255 像素值的 `Float32Array`
 * （不做 [0,1] 归一化——原因见文件头「像素值范围」一节）。
 *
 * 空白（未覆盖到源图内容的）像素保持为 0——letterbox 惯例的黑边填充。
 *
 * 返回的 `scale`、`width`/`height`（源图内容缩放后、贴到画布上的实际尺寸）
 * 与回显的 `target`，合起来就是一份完整的 `Letterbox`，足以把模型坐标换算
 * 回源图：
 *   offsetX = (target - width) / 2， offsetY = (target - height) / 2
 *   sourceX = (modelX - offsetX) / scale， sourceY 同理。
 * `decodeFacesToSource` 就是用这四个值做换算，把 `decodeFaces` 的方形张量
 * 坐标转成源图归一化坐标——调用方（第 27 项任务的 worker）直接把这个返回值
 * 整个传给 `decodeFacesToSource`，不需要自己重新推导这套算术。
 */
export function toRgbTensor(
  pixels: Pixels,
  target: number,
): { data: Float32Array; width: number; height: number; scale: number; target: number } {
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

      // 不除以 255：见本文件头「像素值范围」一节，YuNet 期望原始 0..255
      // 的像素值（OpenCV `blobFromImage(scalefactor=1.0)` 的预处理约定）。
      data[dstIndex] = pixels.data[srcIndex];
      data[channelSize + dstIndex] = pixels.data[srcIndex + 1];
      data[channelSize * 2 + dstIndex] = pixels.data[srcIndex + 2];
    }
  }

  return { data, width, height, scale, target };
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

/**
 * `toRgbTensor` 返回值里，逆向换算坐标要用到的那部分（省掉 `data`）。
 * `target` 就是调用 `toRgbTensor` 时传入的那个方形边长——即 `decodeFaces`
 * 的 `inputSize`；两者必须是同一个数，所以 `decodeFacesToSource` 不再单独
 * 要 `inputSize` 参数，直接从 `letterbox.target` 取。
 */
export type Letterbox = { width: number; height: number; scale: number; target: number };

/**
 * 把 `decodeFaces` 产出的方形张量坐标换算成源图归一化坐标。
 *
 * 换算本质是「撤销 letterbox」：先把归一化坐标乘回方形画布像素，减去内容
 * 的居中偏移，再除以 `scale` 得到源图像素，最后除以源图尺寸归一化。源图
 * 尺寸本身不是直接已知的——只有 `width / scale`（源图宽度的缩放前估计值，
 * 即 `toRgbTensor` 里 `Math.round` 之前的那个数，误差在半个像素以内）可用，
 * 但这正是 `toRgbTensor` 唯一能提供的信息，误差可忽略。
 */
function toSourceNormRect(rect: NormRect, letterbox: Letterbox): NormRect {
  const offsetX = (letterbox.target - letterbox.width) / 2;
  const offsetY = (letterbox.target - letterbox.height) / 2;
  const sourceWidth = letterbox.width / letterbox.scale;
  const sourceHeight = letterbox.height / letterbox.scale;

  const squareX = rect.x * letterbox.target;
  const squareY = rect.y * letterbox.target;
  const squareWidth = rect.width * letterbox.target;
  const squareHeight = rect.height * letterbox.target;

  return {
    x: (squareX - offsetX) / letterbox.scale / sourceWidth,
    y: (squareY - offsetY) / letterbox.scale / sourceHeight,
    width: squareWidth / letterbox.scale / sourceWidth,
    height: squareHeight / letterbox.scale / sourceHeight,
  };
}

/**
 * `decodeFaces` + 坐标换算的组合：解码出的框直接归一化在**源图**坐标系里，
 * 而不是 `inputSize × inputSize` 的方形输入张量坐标系。
 *
 * 这是复审要求补上的组合函数——`decodeFaces` 自身的「相对方形张量归一化」
 * 约定保持不变（自洽、已单测），但任务简介明确要求的「相对源图归一化」
 * 不该是调用方（第 27 项任务的 worker）里一段脱离单测的手写算术；这个函数
 * 把这段算术收进来、配了手算过的测试。调用方直接把 `toRgbTensor` 的返回值
 * （原样，包含 `data` 也无妨，多余字段会被忽略）传进来当 `letterbox`。
 *
 * 不做 NMS，原因同 `decodeFaces`：`nms` 由调用方对结果再调用一次。
 */
export function decodeFacesToSource(
  outputs: Readonly<Record<string, Float32Array>>,
  letterbox: Letterbox,
  scoreThreshold: number,
): FaceBox[] {
  return decodeFaces(outputs, letterbox.target, scoreThreshold).map((box) => ({
    rect: toSourceNormRect(box.rect, letterbox),
    score: box.score,
  }));
}
