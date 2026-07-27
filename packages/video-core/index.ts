export type {
  BatchSummary,
  ConversionOutput,
  ConversionResult,
  ConvertCallbacks,
  QueueItem,
  QueueStatus,
  SourceInfo,
} from "./src/queue/types";
export { validateFile } from "./src/queue/validate";
export { buildOutputName, formatBytes, uniqueName } from "./src/queue/format";
export { buildSummary } from "./src/queue/summary";
export type { Dimensions, FitMode } from "./src/convert/geometry";
export {
  fitWithin,
  ratioDimensions,
  scaleDimensions,
  toEven,
} from "./src/convert/geometry";
export { describeUndecodable, probeVideo } from "./src/convert/probe";
