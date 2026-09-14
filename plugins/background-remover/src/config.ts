import { parseModelAsset, type ModelAsset } from "@repo/model-core";

const ISNET_PATH =
  "x-Liola-x/isnet-general-use-onnx/resolve/main/isnet-general-use.onnx";

export const ISNET_ASSET: ModelAsset = parseModelAsset({
  id: "isnet-general-use",
  label: "ISNet General Use",
  sizeBytes: 176_213_804,
  sha256: "4c56bbc21588459dda11efba5a4a8ee163969da109ae170fb1988c1c2ea4a90a",
  mirrors: [
    `https://huggingface.co/${ISNET_PATH}`,
    // 国内直连 huggingface.co 经常失败，这条不是可有可无的备份。
    `https://hf-mirror.com/${ISNET_PATH}`,
  ],
  // 0.1.0 用下载 URL 本身作缓存键。留着这条，老用户不必重下 176 MB。
  legacyCacheKeys: [`https://huggingface.co/${ISNET_PATH}`],
});

export const PREPROCESS_CONFIG = {
  size: 1024,
  mean: [0.5, 0.5, 0.5],
  std: [1, 1, 1],
} as const;
