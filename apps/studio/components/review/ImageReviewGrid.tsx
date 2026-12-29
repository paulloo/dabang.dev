import { useState } from "react";
import {
  buildJobArtifactUrl,
  type JobReviewArtifact,
  type JobReviewItem,
} from "../../lib/runtime-client";

function formatKb(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function ImageReviewGrid({
  jobId,
  item,
  artifact,
  labels,
}: {
  jobId: string;
  item: JobReviewItem;
  artifact: JobReviewArtifact;
  labels: {
    before: string;
    after: string;
    sliderAria: string;
    sizeDelta: string;
  };
}) {
  const [splitPct, setSplitPct] = useState(50);
  const beforeUrl = buildJobArtifactUrl(jobId, item.inputRelPath);
  const afterUrl = buildJobArtifactUrl(jobId, artifact.relPath);
  const savings =
    item.inputSize > 0
      ? Math.round(((item.inputSize - artifact.size) / item.inputSize) * 100)
      : 0;

  return (
    <div style={{ display: "grid", gap: "0.75rem" }}>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          fontSize: "0.85rem",
          opacity: 0.85,
          flexWrap: "wrap",
          gap: "0.5rem",
        }}
      >
        <span>
          {labels.before}: <strong>{formatKb(item.inputSize)}</strong>
        </span>
        <span>
          {labels.after}: <strong>{formatKb(artifact.size)}</strong>
        </span>
        <span>
          {labels.sizeDelta}:{" "}
          <strong>{savings >= 0 ? `-${savings}%` : `+${-savings}%`}</strong>
        </span>
      </div>

      <div
        style={{
          position: "relative",
          width: "100%",
          maxHeight: "460px",
          overflow: "hidden",
          borderRadius: "8px",
          border: "1px solid var(--studio-border, rgba(128,128,128,0.25))",
          background: "rgba(0,0,0,0.06)",
        }}
      >
        <img
          src={afterUrl}
          alt={artifact.name}
          style={{
            display: "block",
            width: "100%",
            objectFit: "contain",
            maxHeight: "460px",
          }}
        />
        <div
          style={{
            position: "absolute",
            inset: 0,
            // Crop the "before" image instead of squeezing it into a narrower box.
            clipPath: `inset(0 ${100 - splitPct}% 0 0)`,
          }}
        >
          <img
            src={beforeUrl}
            alt={item.inputName}
            style={{
              display: "block",
              width: "100%",
              objectFit: "contain",
              maxHeight: "460px",
            }}
          />
        </div>
        <div
          aria-hidden="true"
          style={{
            position: "absolute",
            top: 0,
            bottom: 0,
            left: `${splitPct}%`,
            width: 0,
            borderLeft: "2px solid #38bdf8",
            pointerEvents: "none",
          }}
        />
      </div>

      <input
        type="range"
        min={0}
        max={100}
        value={splitPct}
        aria-label={labels.sliderAria}
        onChange={(e) => setSplitPct(Number(e.target.value))}
      />
    </div>
  );
}
