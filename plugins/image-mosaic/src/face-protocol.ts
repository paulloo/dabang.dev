/**
 * @file `face.worker.ts` 的请求/结果类型。
 *
 * 与 `protocol.ts`（像素 worker）分开成独立文件——`face.worker.ts` 是按需创建的
 * 独立 worker（见 `ImageMosaicPlugin.tsx` 的 `optional-model-download` 说明），
 * 它的类型不该跟像素 worker 的类型混在一份文件里，否则任何改动都会让人误以为
 * 两个 worker 有耦合。
 */
import type { FaceBox } from "./lib/yunet";

export type { FaceBox };

/** 送去检测的整张代理图，RGBA，未编码。 */
export type DetectPayload = { rgba: ArrayBuffer; width: number; height: number };

export type DetectResult = { faces: FaceBox[] };
