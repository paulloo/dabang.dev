import { parseModelAsset, type ModelAsset } from "@repo/model-core";

const YUNET_PATH =
  "opencv/face_detection_yunet/resolve/main/face_detection_yunet_2023mar.onnx";

/** 数值均已实测核对：232,589 字节，两个源字节一致。 */
export const YUNET_ASSET: ModelAsset = parseModelAsset({
  id: "yunet-face-2023mar",
  label: "YuNet Face Detection",
  sizeBytes: 232_589,
  sha256: "8f2383e4dd3cfbb4553ea8718107fc0423210dc964f9f4280604804ed2552fa4",
  mirrors: [
    `https://huggingface.co/${YUNET_PATH}`,
    // 国内直连 huggingface.co 经常失败。
    `https://hf-mirror.com/${YUNET_PATH}`,
  ],
});

// 不要改用 jsDelivr 经 GitHub 取 opencv_zoo：该仓库用 git-lfs，
// cdn.jsdelivr.net 返回的是 131 字节的 LFS 指针文本，HTTP 状态码仍是 200。

/**
 * 实测值，见 `yunet.ts` 顶部注释：用 `onnxruntime-node` 加载这枚已校验 sha256 的
 * 模型后，`session.inputMetadata` 报告输入形状固定为 `[1, 3, 640, 640]`——
 * 不是 320。用 320×320 张量跑推理会被 onnxruntime 直接拒绝（形状不匹配）。
 */
export const YUNET_INPUT_SIZE = 640;
export const SCORE_THRESHOLD = 0.6;
export const IOU_THRESHOLD = 0.3;
