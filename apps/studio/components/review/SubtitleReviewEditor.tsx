import { useEffect, useState } from "react";
import {
  fetchJobArtifactText,
  saveJobArtifactText,
  type JobReviewArtifact,
} from "../../lib/runtime-client";

export function SubtitleReviewEditor({
  jobId,
  itemId,
  artifact,
  canRemux,
  onRemux,
  labels,
  fetchImpl = fetch,
}: {
  jobId: string;
  itemId: string;
  artifact: JobReviewArtifact;
  canRemux: boolean;
  onRemux: () => Promise<void>;
  labels: {
    loading: string;
    save: string;
    saved: string;
    remux: string;
    remuxing: string;
    editorAria: string;
  };
  fetchImpl?: typeof fetch;
}) {
  const [loadedPath, setLoadedPath] = useState<string | null>(null);
  const [content, setContent] = useState("");
  const [saving, setSaving] = useState(false);
  const [remuxing, setRemuxing] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void fetchJobArtifactText(jobId, artifact.relPath, fetchImpl)
      .then((text) => {
        if (active) {
          setContent(text);
          setError(null);
          setLoadedPath(artifact.relPath);
        }
      })
      .catch((e) => {
        if (active) {
          setError(e instanceof Error ? e.message : "load_failed");
          setLoadedPath(artifact.relPath);
        }
      });
    return () => {
      active = false;
    };
  }, [jobId, artifact.relPath, fetchImpl]);

  const handleSave = async () => {
    setSaving(true);
    setError(null);
    setSavedNotice(false);
    try {
      await saveJobArtifactText(
        jobId,
        itemId,
        artifact.relPath,
        content,
        fetchImpl,
      );
      setSavedNotice(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "save_failed");
    } finally {
      setSaving(false);
    }
  };

  const handleSaveAndRemux = async () => {
    setRemuxing(true);
    setError(null);
    try {
      await saveJobArtifactText(
        jobId,
        itemId,
        artifact.relPath,
        content,
        fetchImpl,
      );
      await onRemux();
      setSavedNotice(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "remux_failed");
    } finally {
      setRemuxing(false);
    }
  };

  if (loadedPath !== artifact.relPath) return <p>{labels.loading}</p>;

  return (
    <div style={{ display: "grid", gap: "0.75rem" }}>
      {error && <p role="alert">{error}</p>}
      <textarea
        aria-label={labels.editorAria}
        value={content}
        onChange={(e) => {
          setContent(e.target.value);
          setSavedNotice(false);
        }}
        rows={14}
        style={{
          width: "100%",
          fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
          fontSize: "0.85rem",
          padding: "0.75rem",
          borderRadius: "8px",
          border: "1px solid var(--studio-border, rgba(128,128,128,0.28))",
        }}
      />
      <div
        style={{
          display: "flex",
          gap: "0.5rem",
          alignItems: "center",
          flexWrap: "wrap",
        }}
      >
        <button
          type="button"
          className="wf-btn-secondary"
          disabled={saving || remuxing}
          onClick={() => void handleSave()}
        >
          {labels.save}
        </button>
        {canRemux && (
          <button
            type="button"
            className="wf-btn-primary"
            disabled={saving || remuxing}
            onClick={() => void handleSaveAndRemux()}
          >
            {remuxing ? labels.remuxing : labels.remux}
          </button>
        )}
        {savedNotice && (
          <span role="status" style={{ fontSize: "0.85rem", opacity: 0.85 }}>
            {labels.saved}
          </span>
        )}
      </div>
    </div>
  );
}
