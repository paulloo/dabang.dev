import { amazonMain } from "./amazon-main";
import { NATIVE_MEDIA_TEMPLATES } from "./native-media";
import { shopifyProduct } from "./shopify-product";
import { tiktokShop } from "./tiktok-shop";
import type { WorkflowTemplate } from "./types";
import { xiaohongshuNote } from "./xiaohongshu-note";
import { youtubeThumbnail } from "./youtube-thumbnail";

// Order matches the homepage chips (browser-runnable image templates).
export const WORKFLOW_TEMPLATES: readonly WorkflowTemplate[] = [
  tiktokShop,
  amazonMain,
  shopifyProduct,
  xiaohongshuNote,
  youtubeThumbnail,
];

export { NATIVE_MEDIA_TEMPLATES } from "./native-media";

export const ALL_WORKFLOW_TEMPLATES: readonly WorkflowTemplate[] = [
  ...WORKFLOW_TEMPLATES,
  ...NATIVE_MEDIA_TEMPLATES,
];

export function findTemplate(id: string): WorkflowTemplate | null {
  return WORKFLOW_TEMPLATES.find((template) => template.id === id) ?? null;
}

export function findAnyTemplate(id: string): WorkflowTemplate | null {
  return ALL_WORKFLOW_TEMPLATES.find((template) => template.id === id) ?? null;
}
