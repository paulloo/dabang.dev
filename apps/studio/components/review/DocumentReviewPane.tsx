import { useEffect, useState } from "react";
import {
  buildJobArtifactUrl,
  fetchJobArtifactText,
  type JobReviewArtifact,
} from "../../lib/runtime-client";

export function DocumentReviewPane({
  jobId,
  artifact,
  labels,
  fetchImpl = fetch,
}: {
  jobId: string;
  artifact: JobReviewArtifact;
  labels: {
    loading: string;
    copy: string;
    copied: string;
    download: string;
  };
  fetchImpl?: typeof fetch;
}) {
  const [loaded, setLoaded] = useState<{ path: string; text: string } | null>(
    null,
  );
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let active = true;
    void fetchJobArtifactText(jobId, artifact.relPath, fetchImpl)
      .then((res) => {
        if (active) setLoaded({ path: artifact.relPath, text: res });
      })
      .catch(() => {
        if (active) setLoaded({ path: artifact.relPath, text: "" });
      });
    return () => {
      active = false;
    };
  }, [jobId, artifact.relPath, fetchImpl]);

  if (!loaded || loaded.path !== artifact.relPath) {
    return <p>{labels.loading}</p>;
  }

  return (
    <div style={{ display: "grid", gap: "0.75rem" }}>
      <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
        <button
          type="button"
          className="wf-btn-secondary"
          onClick={() => {
            void navigator.clipboard?.writeText(loaded.text);
            setCopied(true);
          }}
        >
          {copied ? labels.copied : labels.copy}
        </button>
        <a
          className="wf-btn-secondary"
          href={buildJobArtifactUrl(jobId, artifact.relPath)}
          download={artifact.name}
        >
          {labels.download}
        </a>
      </div>
      <pre
        style={{
          margin: 0,
          padding: "0.85rem",
          borderRadius: "8px",
          border: "1px solid var(--studio-border, rgba(128,128,128,0.25))",
          overflow: "auto",
          maxHeight: "420px",
          whiteSpace: "pre-wrap",
          fontSize: "0.85rem",
        }}
      >
        {loaded.text}
      </pre>
    </div>
  );
}
