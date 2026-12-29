import { defineMessages, useMessages } from "@repo/i18n";
import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { NativeOnlyBanner } from "../../components/local-runtime/NativeOnlyBanner";
import { DocumentReviewPane } from "../../components/review/DocumentReviewPane";
import { ImageReviewGrid } from "../../components/review/ImageReviewGrid";
import { ItemRerunDrawer } from "../../components/review/ItemRerunDrawer";
import { SubtitleReviewEditor } from "../../components/review/SubtitleReviewEditor";
import {
  buildJobArtifactUrl,
  fetchJobReview,
  isLocalRuntimeHosted,
  rerunJobItem,
  saveRecipeToLibrary,
  setLocalSessionToken,
  type JobReviewArtifact,
  type JobReviewManifest,
} from "../../lib/runtime-client";

const reviewMessages = defineMessages({
  en: {
    title: "Job Review",
    browserLead:
      "Interactive job review is available when connected to Dabang Local Runtime.",
    loading: "Loading review manifest…",
    notFound: "Job manifest not found.",
    outputDir: "Output directory",
    copyPath: "Copy path",
    exportRecipe: "Export Recipe JSON",
    saveToLibrary: "Save to Recipe Library",
    saveModalTitle: "Save as Reusable Recipe (0-token)",
    recipeIdLabel: "Recipe ID",
    recipeNameLabel: "Display name",
    recipeTagsLabel: "Tags (comma-separated)",
    confirmSaveRecipe: "Save to Library",
    savingRecipe: "Saving…",
    cancel: "Cancel",
    savedRecipeNotice: "Saved to local Recipe Library.",
    recipeLimitError:
      "Free library limit reached (3 saved recipes). Upgrade to Pro for unlimited saved recipes or update an existing recipe ID.",
    itemsHeading: "Processed items",
    artifactsHeading: "Outputs",
    download: "Download",
    before: "Original",
    after: "Output",
    sliderAria: "Before and after comparison split",
    sizeDelta: "Size change",
    save: "Save edits",
    saved: "Saved to output directory.",
    remux: "Save & Re-mux Video",
    remuxing: "Re-muxing…",
    editorAria: "Subtitle content editor",
    copy: "Copy text",
    copied: "Copied",
    rerunTitle: "Tweak parameters & re-run this item",
    rerunSubmit: "Re-run item",
    rerunRunning: "Re-running…",
    tokenTitle: "Local Runtime session token required",
    tokenPlaceholder: "Paste Session Token from terminal…",
    connect: "Connect",
  },
  zh: {
    title: "任务结果验收",
    browserLead: "任务交互验收仅在连接本机 Dabang Local Runtime 时可用。",
    loading: "正在加载作业验收清单…",
    notFound: "未找到该作业记录。",
    outputDir: "输出目录",
    copyPath: "复制路径",
    exportRecipe: "导出 Recipe JSON",
    saveToLibrary: "保存到 Recipe 库",
    saveModalTitle: "保存为可复用 Recipe（0-Token 确定性复跑）",
    recipeIdLabel: "Recipe ID",
    recipeNameLabel: "显示名称",
    recipeTagsLabel: "标签（英文逗号分隔）",
    confirmSaveRecipe: "保存到本地库",
    savingRecipe: "保存中…",
    cancel: "取消",
    savedRecipeNotice:
      "已保存至本地 Recipe 库，可在 CLI / MCP / Studio 按 ID 直接调用。",
    recipeLimitError:
      "免费版 Recipe 库已满 3 条上限。可覆盖已有 ID、直接运行外部 YAML，或升级 Pro 解锁无限保存。",
    itemsHeading: "处理文件",
    artifactsHeading: "产出文件",
    download: "下载",
    before: "原文件",
    after: "处理后",
    sliderAria: "前后对比滑块",
    sizeDelta: "体积变化",
    save: "保存修改",
    saved: "已保存至隔离输出目录（未改动原文件）。",
    remux: "保存并重新封装视频",
    remuxing: "重新封装中…",
    editorAria: "字幕内容编辑器",
    copy: "复制正文",
    copied: "已复制",
    rerunTitle: "微调参数并仅重跑此项",
    rerunSubmit: "重跑此项",
    rerunRunning: "重跑中…",
    tokenTitle: "需要 Local Runtime 会话 Token",
    tokenPlaceholder: "粘贴终端输出的 Session Token…",
    connect: "连接",
  },
});

export function JobReviewView({
  jobId,
  fetchImpl = fetch,
  forceLocalHosted,
}: {
  jobId: string;
  fetchImpl?: typeof fetch;
  forceLocalHosted?: boolean;
}) {
  const m = useMessages(reviewMessages);
  const localHosted = forceLocalHosted ?? isLocalRuntimeHosted();
  const [manifest, setManifest] = useState<JobReviewManifest | null>(null);
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);
  // Read the current selection inside `load` without making selection changes
  // re-trigger a full manifest fetch.
  const selectedItemIdRef = useRef<string | null>(null);
  useEffect(() => {
    selectedItemIdRef.current = selectedItemId;
  }, [selectedItemId]);
  const [selectedArtifactRel, setSelectedArtifactRel] = useState<string | null>(
    null,
  );
  const [loading, setLoading] = useState(true);
  const [rerunning, setRerunning] = useState(false);
  const [needsAuth, setNeedsAuth] = useState(false);
  const [tokenInput, setTokenInput] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saveOpen, setSaveOpen] = useState(false);
  const [saveId, setSaveId] = useState("");
  const [saveName, setSaveName] = useState("");
  const [saveTags, setSaveTags] = useState("");
  const [savingRecipe, setSavingRecipe] = useState(false);
  const [saveFeedback, setSaveFeedback] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!localHosted) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const data = await fetchJobReview(jobId, fetchImpl);
      setNeedsAuth(false);
      setManifest(data);
      const firstItem = data.items[0] ?? null;
      const prevSelected = selectedItemIdRef.current;
      const targetItem =
        (prevSelected
          ? data.items.find((i) => i.itemId === prevSelected)
          : undefined) ?? firstItem;
      setSelectedItemId(targetItem?.itemId ?? null);
      const primary =
        targetItem?.outputs.find((o) => o.role === "review-primary") ??
        targetItem?.outputs[0] ??
        null;
      setSelectedArtifactRel(primary?.relPath ?? null);
    } catch (e) {
      const msg = e instanceof Error ? e.message : "load_failed";
      if (msg.includes("_401")) {
        setNeedsAuth(true);
      } else {
        setError(msg);
      }
    } finally {
      setLoading(false);
    }
  }, [jobId, localHosted, fetchImpl]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!localHosted) {
    return (
      <main className="wf-page" style={{ display: "grid", gap: "1rem" }}>
        <h1>{m.title}</h1>
        <p className="wf-lead">{m.browserLead}</p>
        <NativeOnlyBanner />
      </main>
    );
  }

  if (needsAuth) {
    return (
      <main className="wf-page" style={{ display: "grid", gap: "1rem" }}>
        <h1>{m.title}</h1>
        <form
          className="wf-panel"
          style={{ padding: "1rem", display: "flex", gap: "0.5rem" }}
          onSubmit={(e) => {
            e.preventDefault();
            if (!tokenInput.trim()) return;
            setLocalSessionToken(tokenInput.trim());
            setTokenInput("");
            void load();
          }}
        >
          <input
            type="password"
            value={tokenInput}
            onChange={(e) => setTokenInput(e.target.value)}
            placeholder={m.tokenPlaceholder}
            aria-label={m.tokenTitle}
            style={{ flex: 1, padding: "0.45rem 0.65rem" }}
          />
          <button type="submit" className="wf-btn-primary">
            {m.connect}
          </button>
        </form>
      </main>
    );
  }

  if (loading) {
    return (
      <main className="wf-page">
        <p>{m.loading}</p>
      </main>
    );
  }

  if (!manifest) {
    return (
      <main className="wf-page">
        <p role="alert">{error ?? m.notFound}</p>
      </main>
    );
  }

  const activeItem =
    manifest.items.find((i) => i.itemId === selectedItemId) ??
    manifest.items[0] ??
    null;
  const activeArtifact: JobReviewArtifact | null =
    activeItem?.outputs.find((o) => o.relPath === selectedArtifactRel) ??
    activeItem?.outputs.find((o) => o.role === "review-primary") ??
    activeItem?.outputs[0] ??
    null;

  const hasMuxStep = Boolean(
    manifest.recipeSnapshot?.steps.some(
      (s) => s.id === "mux" || s.uses === "ffmpeg.mux-subtitles",
    ),
  );

  const handleRerun = async (
    overrideOptions: Record<string, unknown>,
    fromStepId?: string,
  ) => {
    if (!activeItem) return;
    setRerunning(true);
    setError(null);
    try {
      await rerunJobItem(
        manifest.jobId,
        activeItem.itemId,
        { overrideOptions, fromStepId },
        fetchImpl,
      );
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "rerun_failed");
    } finally {
      setRerunning(false);
    }
  };

  const handleOpenSaveModal = () => {
    if (!manifest?.recipeSnapshot) return;
    setSaveId(manifest.recipeSnapshot.id);
    setSaveName(manifest.recipeSnapshot.name);
    setSaveTags("");
    setSaveFeedback(null);
    setSaveOpen(true);
  };

  const handleSaveToLibrary = async () => {
    if (!manifest?.recipeSnapshot) return;
    setSavingRecipe(true);
    setSaveFeedback(null);
    setError(null);
    try {
      const nextRecipe = {
        ...manifest.recipeSnapshot,
        id: saveId.trim() || manifest.recipeSnapshot.id,
        name: saveName.trim() || manifest.recipeSnapshot.name,
      };
      const tags = saveTags
        .split(",")
        .map((t) => t.trim())
        .filter(Boolean);
      const res = await saveRecipeToLibrary(
        { recipe: nextRecipe, tags, sourceJobId: manifest.jobId },
        fetchImpl,
      );
      if (!res.ok) {
        setError(
          res.error === "recipe_limit_reached" ? m.recipeLimitError : res.error,
        );
        return;
      }
      setSaveFeedback(`${m.savedRecipeNotice} (${res.recipe.id})`);
      setSaveOpen(false);
    } finally {
      setSavingRecipe(false);
    }
  };

  const handleExportRecipe = () => {
    if (!manifest.recipeSnapshot) return;
    const blob = new Blob([JSON.stringify(manifest.recipeSnapshot, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${manifest.recipeSnapshot.id}.recipe.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const isImage = activeArtifact?.mime.startsWith("image/");
  const isSubtitle =
    activeArtifact?.kind === "subtitles" ||
    activeArtifact?.name.endsWith(".srt") ||
    activeArtifact?.name.endsWith(".vtt");
  const isDoc =
    activeArtifact?.kind === "text" ||
    activeArtifact?.kind === "json" ||
    activeArtifact?.mime.startsWith("text/") ||
    activeArtifact?.mime === "application/json";

  return (
    <main className="wf-page" style={{ display: "grid", gap: "1.25rem" }}>
      <header
        className="wf-header"
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "flex-start",
          flexWrap: "wrap",
          gap: "0.75rem",
        }}
      >
        <div>
          <h1>
            {m.title}: <code>{manifest.targetId}</code>
          </h1>
          <p className="wf-lead">
            {m.outputDir}: <code>{manifest.outputDirRel}</code> ·{" "}
            <strong>{manifest.status}</strong>
          </p>
        </div>
        <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
          <button
            type="button"
            className="wf-btn-secondary"
            onClick={() =>
              void navigator.clipboard?.writeText(manifest.outputDirRel)
            }
          >
            {m.copyPath}
          </button>
          {manifest.recipeSnapshot && (
            <>
              <button
                type="button"
                className="wf-btn-primary"
                onClick={handleOpenSaveModal}
              >
                {m.saveToLibrary}
              </button>
              <button
                type="button"
                className="wf-btn-secondary"
                onClick={handleExportRecipe}
              >
                {m.exportRecipe}
              </button>
            </>
          )}
        </div>
      </header>

      {saveFeedback && (
        <div
          className="wf-panel"
          style={{
            padding: "0.75rem 1rem",
            borderColor: "var(--accent, #16a34a)",
          }}
        >
          <strong>{saveFeedback}</strong>
        </div>
      )}

      {saveOpen && (
        <section
          className="wf-panel"
          aria-label={m.saveModalTitle}
          style={{ padding: "1rem", display: "grid", gap: "0.75rem" }}
        >
          <strong>{m.saveModalTitle}</strong>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))",
              gap: "0.75rem",
            }}
          >
            <label
              style={{ display: "grid", gap: "0.25rem", fontSize: "0.85rem" }}
            >
              <span>{m.recipeIdLabel}</span>
              <input
                type="text"
                value={saveId}
                onChange={(e) => setSaveId(e.target.value)}
                aria-label={m.recipeIdLabel}
              />
            </label>
            <label
              style={{ display: "grid", gap: "0.25rem", fontSize: "0.85rem" }}
            >
              <span>{m.recipeNameLabel}</span>
              <input
                type="text"
                value={saveName}
                onChange={(e) => setSaveName(e.target.value)}
                aria-label={m.recipeNameLabel}
              />
            </label>
            <label
              style={{ display: "grid", gap: "0.25rem", fontSize: "0.85rem" }}
            >
              <span>{m.recipeTagsLabel}</span>
              <input
                type="text"
                value={saveTags}
                placeholder="video, bilingual"
                onChange={(e) => setSaveTags(e.target.value)}
                aria-label={m.recipeTagsLabel}
              />
            </label>
          </div>
          <div style={{ display: "flex", gap: "0.5rem" }}>
            <button
              type="button"
              className="wf-btn-primary"
              disabled={savingRecipe}
              onClick={() => void handleSaveToLibrary()}
            >
              {savingRecipe ? m.savingRecipe : m.confirmSaveRecipe}
            </button>
            <button
              type="button"
              className="wf-btn-secondary"
              onClick={() => setSaveOpen(false)}
            >
              {m.cancel}
            </button>
          </div>
        </section>
      )}

      {error && <p role="alert">{error}</p>}

      <div
        style={{
          display: "grid",
          gridTemplateColumns: "minmax(220px, 280px) 1fr",
          gap: "1rem",
          alignItems: "start",
        }}
      >
        <aside
          className="wf-panel"
          style={{ padding: "0.85rem", display: "grid", gap: "0.5rem" }}
        >
          <strong style={{ fontSize: "0.9rem" }}>{m.itemsHeading}</strong>
          {manifest.items.map((item) => (
            <button
              key={item.itemId}
              type="button"
              className={
                item.itemId === activeItem?.itemId
                  ? "wf-btn-primary"
                  : "wf-btn-secondary"
              }
              style={{ textAlign: "left", justifyContent: "space-between" }}
              onClick={() => {
                setSelectedItemId(item.itemId);
                const primary =
                  item.outputs.find((o) => o.role === "review-primary") ??
                  item.outputs[0] ??
                  null;
                setSelectedArtifactRel(primary?.relPath ?? null);
              }}
            >
              <span>{item.inputName}</span>
              <small> · {item.status}</small>
            </button>
          ))}
        </aside>

        <section
          className="wf-panel"
          style={{ padding: "1rem", display: "grid", gap: "1rem" }}
        >
          {activeItem?.status === "error" && (
            <p role="alert">
              {activeItem.errorCode}: {activeItem.errorMessage}
            </p>
          )}

          {activeItem && activeItem.outputs.length > 0 && (
            <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
              {activeItem.outputs.map((out) => (
                <button
                  key={out.relPath}
                  type="button"
                  className={
                    out.relPath === activeArtifact?.relPath
                      ? "wf-btn-primary"
                      : "wf-btn-secondary"
                  }
                  onClick={() => setSelectedArtifactRel(out.relPath)}
                >
                  {out.name}
                </button>
              ))}
            </div>
          )}

          {activeItem && activeArtifact && isImage && (
            <ImageReviewGrid
              jobId={manifest.jobId}
              item={activeItem}
              artifact={activeArtifact}
              labels={{
                before: m.before,
                after: m.after,
                sliderAria: m.sliderAria,
                sizeDelta: m.sizeDelta,
              }}
            />
          )}

          {activeItem && activeArtifact && !isImage && isSubtitle && (
            <SubtitleReviewEditor
              jobId={manifest.jobId}
              itemId={activeItem.itemId}
              artifact={activeArtifact}
              canRemux={hasMuxStep}
              onRemux={() => handleRerun({}, "mux")}
              fetchImpl={fetchImpl}
              labels={{
                loading: m.loading,
                save: m.save,
                saved: m.saved,
                remux: m.remux,
                remuxing: m.remuxing,
                editorAria: m.editorAria,
              }}
            />
          )}

          {activeItem && activeArtifact && !isImage && !isSubtitle && isDoc && (
            <DocumentReviewPane
              jobId={manifest.jobId}
              artifact={activeArtifact}
              fetchImpl={fetchImpl}
              labels={{
                loading: m.loading,
                copy: m.copy,
                copied: m.copied,
                download: m.download,
              }}
            />
          )}

          {activeItem &&
            activeArtifact &&
            !isImage &&
            !isSubtitle &&
            !isDoc && (
              <div>
                <a
                  className="wf-btn-primary"
                  href={buildJobArtifactUrl(
                    manifest.jobId,
                    activeArtifact.relPath,
                  )}
                  download={activeArtifact.name}
                >
                  {m.download} {activeArtifact.name}
                </a>
              </div>
            )}

          {activeItem && (
            <ItemRerunDrawer
              manifest={manifest}
              busy={rerunning}
              onRerun={(override) => handleRerun(override)}
              labels={{
                title: m.rerunTitle,
                submit: m.rerunSubmit,
                running: m.rerunRunning,
              }}
            />
          )}
        </section>
      </div>
    </main>
  );
}

function JobReviewRoute() {
  const { jobId } = Route.useParams();
  return <JobReviewView jobId={jobId} />;
}

export const Route = createFileRoute("/review/$jobId")({
  component: JobReviewRoute,
});
