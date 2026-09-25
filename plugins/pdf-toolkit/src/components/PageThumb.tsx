import { useMessages } from "@repo/i18n";
import type { ThumbnailState } from "../hooks/use-page-thumbnails";
import { PLACEHOLDER_ASPECT, type Quarter } from "../lib/thumbnail-size";
import { shellMessages } from "../messages";

export interface PageThumbProps {
  state: ThumbnailState | undefined;
  rotation: Quarter;
  blank?: boolean;
}

export function PageThumb({ state, rotation, blank = false }: PageThumbProps) {
  const m = useMessages(shellMessages).thumb;
  const aspect =
    state?.status === "ready" ? state.width / state.height : PLACEHOLDER_ASPECT;
  const turned = rotation === 90 || rotation === 270;
  // 旋转 90/270 时外框交换宽高比；图片未旋转前的尺寸按比例反推，旋转后恰好铺满外框。
  const frameAspect = turned ? 1 / aspect : aspect;
  const imageSize = turned
    ? { width: `${aspect * 100}%`, height: `${(1 / aspect) * 100}%` }
    : { width: "100%", height: "100%" };

  return (
    <span
      className="page-thumb"
      data-rotation={rotation}
      style={{ aspectRatio: String(frameAspect) }}
    >
      {blank ? (
        <span className="page-thumb-label">{m.blank}</span>
      ) : state?.status === "ready" ? (
        <img
          src={state.url}
          alt=""
          style={{
            ...imageSize,
            transform: `translate(-50%, -50%) rotate(${rotation}deg)`,
          }}
        />
      ) : state?.status === "error" ? (
        <span className="page-thumb-label">{m.failed}</span>
      ) : (
        <span className="page-thumb-skeleton" aria-hidden="true" />
      )}
    </span>
  );
}
