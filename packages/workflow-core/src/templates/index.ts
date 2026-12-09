import { amazonMain } from "./amazon-main";
import { shopifyProduct } from "./shopify-product";
import { tiktokShop } from "./tiktok-shop";
import type { WorkflowTemplate } from "./types";
import { xiaohongshuNote } from "./xiaohongshu-note";
import { youtubeThumbnail } from "./youtube-thumbnail";

// Order matches the homepage chips.
export const WORKFLOW_TEMPLATES: readonly WorkflowTemplate[] = [
  tiktokShop,
  amazonMain,
  shopifyProduct,
  xiaohongshuNote,
  youtubeThumbnail,
];

export function findTemplate(id: string): WorkflowTemplate | null {
  return WORKFLOW_TEMPLATES.find((template) => template.id === id) ?? null;
}
