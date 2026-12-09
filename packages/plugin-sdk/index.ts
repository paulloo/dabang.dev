export { parsePluginManifest, pluginManifestSchema } from "./src/manifest";
export type { PluginManifest } from "./src/manifest";
export type {
  PluginWorkerRequest,
  PluginWorkerResponse,
} from "./src/worker-protocol";
export { usePluginWorker } from "./src/use-plugin-worker";
export { EntitlementProvider, useEntitlement } from "./src/entitlement";
export type { Entitlement, Tier } from "./src/entitlement";
export {
  AnalyticsPluginProvider,
  usePluginId,
} from "./src/analytics/context";
export type { AnalyticsPluginProviderProps } from "./src/analytics/context";
export {
  ANALYTICS_AID_KEY,
  ANALYTICS_ENABLED_KEY,
  ANALYTICS_NOTICE_DISMISSED_KEY,
  dismissAnalyticsNotice,
  getOrCreateAnonId,
  isAnalyticsEnabled,
  isAnalyticsNoticeDismissed,
  isDntOrGpcEnabled,
  setAnalyticsEnabled,
  subscribeAnalyticsConsent,
} from "./src/analytics/consent";
export {
  ERROR_CODES,
  MAX_ANALYTICS_BATCH_SIZE,
  MAX_ANALYTICS_BODY_BYTES,
  SIZE_BUCKETS,
  WORKER_TERMINATED_MESSAGE,
  analyticsBatchSchema,
  analyticsEventSchema,
  bucketFileSize,
  classifyErrorCode,
  detectCapabilities,
  jobDoneEventSchema,
  jobErrorEventSchema,
  jobStartEventSchema,
  normalizeIdentifier,
  parseBrowser,
  sessionStartEventSchema,
} from "./src/analytics/events";
export type {
  AnalyticsEvent,
  BrowserCapabilities,
  ErrorCode,
  JobDoneEvent,
  JobErrorEvent,
  JobStartEvent,
  SessionStartEvent,
  SizeBucket,
} from "./src/analytics/events";
export { createAnalyticsReporter } from "./src/analytics/reporter";
export type {
  AnalyticsReporter,
  AnalyticsReporterOptions,
} from "./src/analytics/reporter";
export {
  flushAnalytics,
  getAnalyticsDroppedCount,
  initAnalytics,
  resetAnalyticsForTests,
  trackJob,
  trackJobEnd,
  trackJobStart,
} from "./src/analytics/track";
export type {
  InitAnalyticsOptions,
  TrackJobBaseInput,
  TrackJobInput,
} from "./src/analytics/track";
