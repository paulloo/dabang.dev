/**
 * @file Worker 可用的入口：水印参数、布局、绘制与预设。**不得**引入 React——
 * Worker 只能从这里 import，根 barrel 或 `./controls` 会带入 React，dev 模式下
 * React Refresh 前导访问 `window` 会让 Worker 启动即崩溃。
 */
export * from "./src/lib/watermark-settings";
export * from "./src/lib/layout";
export * from "./src/lib/tile";
export * from "./src/lib/text-layer";
export * from "./src/lib/mark-cell";
export * from "./src/lib/render";
export * from "./src/lib/presets";
export * from "./src/lib/render-errors";
export * from "./src/lib/options";
export * from "./src/lib/legacy-migration";
