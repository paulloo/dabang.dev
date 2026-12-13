import { defineMessages, useMessages } from "@repo/i18n";
import type { RecipeV2 } from "@repo/workflow-core";
import {
  parseRecipeText,
  stringifyRecipeYaml,
} from "@repo/workflow-core/recipe-yaml";
import { Link, useNavigate } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";
import { NativeOnlyBanner } from "../local-runtime/NativeOnlyBanner";
import {
  RecipeTopologyList,
  type EditableRecipeStep,
} from "./RecipeTopologyList";
import { RecipeYamlPane } from "./RecipeYamlPane";
import { StepOptionsForm } from "./StepOptionsForm";
import {
  fetchLocalAdapters,
  fetchRecipeDetail,
  fetchWorkspaceFiles,
  isLocalRuntimeHosted,
  saveRecipeToLibrary,
  streamLocalJobEvents,
  submitLocalJob,
  validateRecipeOnRuntime,
  type LocalAdapterSummary,
  type RecipeValidationPayload,
  type WorkspaceFileItem,
} from "../../lib/runtime-client";

const editorMessages = defineMessages({
  en: {
    back: "← Back to Recipe Library",
    browserLead: "Recipe editor & debugger require Dabang Local Runtime.",
    save: "Save to Library",
    saving: "Saving…",
    savedOk: "Saved to local Recipe Library.",
    addStep: "+ Add step",
    recipeId: "Recipe ID",
    recipeName: "Name",
    tags: "Tags (comma-separated)",
    stepsHeading: "DAG Steps",
    ready: "Ready",
    missing: "Missing",
    moveUp: "Up",
    moveDown: "Down",
    remove: "Remove",
    emptySteps: "No steps yet. Add a step from an available adapter.",
    selectStepHint: "Select a step on the left to inspect or edit its options.",
    stepId: "Step ID",
    capability: "Capability (Adapter)",
    unregisteredCapability: (id: string) => `Unregistered capability (${id})`,
    inputBinding: "Input Binding",
    whenGuard: "Optional When Guard",
    optionsHeading: "Schema Options",
    noOptions: "This capability takes no options.",
    yamlHeading: "Live YAML (Bidirectional)",
    validate: "Validate (<50ms)",
    validating: "Validating…",
    validBadge: "Valid DAG",
    invalidBadge: "Has diagnostics",
    debugHeading: "Single-File Debug Run",
    debugFile: "Workspace file",
    debugRun: "Run debug pass",
    debugRunning: "Running…",
    openReview: "Open /review →",
    limitError:
      "Free library limit reached (3 saved recipes). Update an existing ID or upgrade to Pro.",
  },
  zh: {
    back: "← 返回 Recipe 库",
    browserLead: "可视化 Recipe 编排与调试需要连接本机 Dabang Local Runtime。",
    save: "保存到 Recipe 库",
    saving: "保存中…",
    savedOk: "已保存至本机 Recipe 库。",
    addStep: "+ 添加步骤",
    recipeId: "Recipe ID",
    recipeName: "显示名称",
    tags: "标签（逗号分隔）",
    stepsHeading: "DAG 处理步骤",
    ready: "就绪",
    missing: "缺失",
    moveUp: "上移",
    moveDown: "下移",
    remove: "移除",
    emptySteps: "暂无步骤，可点击上方从本机适配器中添加步骤。",
    selectStepHint: "在左侧选中一个步骤，即可按 Adapter Schema 配置参数。",
    stepId: "步骤 ID",
    capability: "能力（Adapter）",
    unregisteredCapability: (id: string) => `未注册能力 (${id})`,
    inputBinding: "输入绑定",
    whenGuard: "可选条件守卫 (when)",
    optionsHeading: "Schema 参数表单",
    noOptions: "该能力无需额外参数。",
    yamlHeading: "实时 YAML（与表单双向同步）",
    validate: "静态校验 (<50ms)",
    validating: "校验中…",
    validBadge: "校验通过",
    invalidBadge: "存在诊断项",
    debugHeading: "单文件试跑调试",
    debugFile: "选择工作区测试文件",
    debugRun: "试跑单文件",
    debugRunning: "运行中…",
    openReview: "打开 /review 验收 →",
    limitError:
      "免费版最多保存 3 条 Recipe。可更新已有 ID 或升级 Pro 解锁无限保存。",
  },
});

function createBlankRecipe(): RecipeV2 {
  return {
    version: 2,
    id: "custom-recipe",
    name: "Custom Local Recipe",
    inputs: {
      source: {
        kind: "file-ref",
        accept: [".html", ".md", ".png", ".mp4"],
        batch: "per-file",
      },
    },
    params: {},
    steps: [
      {
        id: "step_1",
        uses: "pandoc.to-markdown",
        in: "$input.source",
        with: { wrap: "none" },
      },
    ],
    outputs: [
      {
        from: "$steps.step_1.output",
        role: "review-primary",
        mode: "isolated-dir",
      },
    ],
  };
}

export function RecipeEditorView({
  recipeId,
  fetchImpl = fetch,
  forceLocalHosted,
}: {
  recipeId: string;
  fetchImpl?: typeof fetch;
  forceLocalHosted?: boolean;
}) {
  const m = useMessages(editorMessages);
  const navigate = useNavigate();
  const localHosted = forceLocalHosted ?? isLocalRuntimeHosted();

  const [recipeObj, setRecipeObj] = useState<RecipeV2>(createBlankRecipe);
  const [yamlText, setYamlText] = useState<string>(() =>
    stringifyRecipeYaml(createBlankRecipe()),
  );
  const [tagsText, setTagsText] = useState("");
  const [selectedStepId, setSelectedStepId] = useState<string | null>("step_1");
  const [adapters, setAdapters] = useState<LocalAdapterSummary[]>([]);
  const [files, setFiles] = useState<WorkspaceFileItem[]>([]);
  const [debugRelPath, setDebugRelPath] = useState("");
  const [validation, setValidation] = useState<RecipeValidationPayload | null>(
    null,
  );
  const [validating, setValidating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [debugRunning, setDebugRunning] = useState(false);
  const [debugLogs, setDebugLogs] = useState<string[]>([]);
  const [lastJobId, setLastJobId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const runValidation = useCallback(
    async (rawYaml: string) => {
      setValidating(true);
      try {
        const res = await validateRecipeOnRuntime(
          rawYaml,
          undefined,
          fetchImpl,
        );
        setValidation(res);
      } catch {
        // Ignore transient errors.
      } finally {
        setValidating(false);
      }
    },
    [fetchImpl],
  );

  useEffect(() => {
    if (!localHosted) return;
    let active = true;
    void (async () => {
      try {
        const [adRes, wsRes] = await Promise.all([
          fetchLocalAdapters(fetchImpl),
          fetchWorkspaceFiles({}, fetchImpl).catch(() => ({
            files: [] as WorkspaceFileItem[],
          })),
        ]);
        if (!active) return;
        setAdapters(adRes.adapters);
        const onlyFiles = wsRes.files.filter((f) => !f.isDirectory);
        setFiles(onlyFiles);
        if (onlyFiles[0]) setDebugRelPath(onlyFiles[0].relPath);

        if (recipeId !== "new") {
          const detail = await fetchRecipeDetail(recipeId, fetchImpl);
          if (!active) return;
          const loaded = detail.recipe as unknown as RecipeV2;
          setRecipeObj(loaded);
          setYamlText(detail.yaml);
          setTagsText(detail.tags.join(", "));
          setSelectedStepId(loaded.steps[0]?.id ?? null);
          void runValidation(detail.yaml);
        } else {
          const blank = createBlankRecipe();
          const blankYaml = stringifyRecipeYaml(blank);
          setRecipeObj(blank);
          setYamlText(blankYaml);
          void runValidation(blankYaml);
        }
      } catch (e) {
        if (active) setError(e instanceof Error ? e.message : "load_failed");
      }
    })();
    return () => {
      active = false;
    };
  }, [fetchImpl, localHosted, recipeId, runValidation]);

  if (!localHosted) {
    return (
      <main className="wf-page">
        <NativeOnlyBanner />
      </main>
    );
  }

  const syncFromObj = (next: RecipeV2) => {
    setRecipeObj(next);
    try {
      const nextYaml = stringifyRecipeYaml(next);
      setYamlText(nextYaml);
      void runValidation(nextYaml);
    } catch {
      // Keep current YAML if intermediate edit is incomplete.
    }
  };

  const handleYamlChange = (nextYaml: string) => {
    setYamlText(nextYaml);
    const parsed = parseRecipeText(nextYaml, "yaml");
    if (parsed.ok && parsed.data && typeof parsed.data === "object") {
      const candidate = parsed.data as Partial<RecipeV2>;
      if (candidate.version === 2 && Array.isArray(candidate.steps)) {
        setRecipeObj(candidate as RecipeV2);
      }
    }
  };

  const steps = recipeObj.steps as EditableRecipeStep[];
  const selectedStep = steps.find((s) => s.id === selectedStepId) ?? null;
  const inputSlots = Object.keys(recipeObj.inputs ?? {});

  const handleAddStep = () => {
    const firstCap = adapters[0]?.capabilities[0]?.id ?? "pandoc.to-markdown";
    const nextId = `step_${steps.length + 1}`;
    const prevRef =
      steps.length > 0
        ? `$steps.${steps[steps.length - 1]!.id}.output`
        : `$input.${inputSlots[0] ?? "source"}`;
    const nextSteps: EditableRecipeStep[] = [
      ...steps,
      { id: nextId, uses: firstCap, in: prevRef, with: {} },
    ];
    syncFromObj({
      ...recipeObj,
      steps: nextSteps as RecipeV2["steps"],
      outputs: [
        {
          from: `$steps.${nextId}.output`,
          role: "review-primary",
          mode: "isolated-dir",
        },
      ],
    });
    setSelectedStepId(nextId);
  };

  const handleMoveStep = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= steps.length) return;
    const copy = [...steps];
    const [item] = copy.splice(index, 1);
    copy.splice(target, 0, item!);
    syncFromObj({ ...recipeObj, steps: copy as RecipeV2["steps"] });
  };

  const handleRemoveStep = (index: number) => {
    const copy = steps.filter((_, i) => i !== index);
    syncFromObj({ ...recipeObj, steps: copy as RecipeV2["steps"] });
    setSelectedStepId(copy[0]?.id ?? null);
  };

  const handleStepChange = (updated: EditableRecipeStep) => {
    const copy = steps.map((s) => (s.id === selectedStepId ? updated : s));
    syncFromObj({ ...recipeObj, steps: copy as RecipeV2["steps"] });
    setSelectedStepId(updated.id);
  };

  const handleSave = async () => {
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const tags = tagsText
        .split(",")
        .map((t) => t.trim())
        .filter(Boolean);
      const res = await saveRecipeToLibrary(
        { recipe: yamlText, tags },
        fetchImpl,
      );
      if (!res.ok) {
        setError(
          res.error === "recipe_limit_reached" ? m.limitError : res.error,
        );
        if (res.diagnostics) {
          setValidation({ ok: false, diagnostics: res.diagnostics });
        }
        return;
      }
      setNotice(m.savedOk);
      if (recipeId !== res.recipe.id) {
        void navigate({
          to: "/recipes/$recipeId",
          params: { recipeId: res.recipe.id },
          replace: true,
        });
      }
    } finally {
      setSaving(false);
    }
  };

  const handleDebugRun = async () => {
    if (!debugRelPath) return;
    setDebugRunning(true);
    setDebugLogs([]);
    setLastJobId(null);
    setError(null);
    try {
      const parsed = parseRecipeText(yamlText, "yaml");
      if (!parsed.ok) throw new Error(parsed.message);
      const submitted = await submitLocalJob(
        {
          targetType: "recipe",
          targetId: recipeObj.id,
          inputs: [{ relPath: debugRelPath }],
          recipe: parsed.data,
        },
        fetchImpl,
      );
      setLastJobId(submitted.jobId);
      await streamLocalJobEvents(
        submitted.jobId,
        (ev) => {
          if (ev.type === "log") {
            setDebugLogs((prev) => [...prev.slice(-40), ev.message]);
          } else if (ev.type === "step-progress") {
            setDebugLogs((prev) => [
              ...prev.slice(-40),
              `[step ${ev.stepIndex + 1}] ${ev.pct}%${ev.detail ? ` — ${ev.detail}` : ""}`,
            ]);
          } else if (ev.type === "item-done") {
            setDebugLogs((prev) => [
              ...prev.slice(-40),
              `DONE: ${ev.outputs.map((o) => o.relPath).join(", ")}`,
            ]);
          } else if (ev.type === "item-error") {
            setDebugLogs((prev) => [
              ...prev.slice(-40),
              `ERROR: ${ev.errorCode}`,
            ]);
          }
        },
        fetchImpl,
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : "debug_run_failed");
    } finally {
      setDebugRunning(false);
    }
  };

  return (
    <main className="wf-page" style={{ display: "grid", gap: "1rem" }}>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: "0.75rem",
        }}
      >
        <Link to="/recipes" style={{ fontSize: "0.88rem" }}>
          {m.back}
        </Link>
        <div style={{ display: "flex", gap: "0.5rem" }}>
          <button
            type="button"
            className="wf-btn-secondary"
            onClick={handleAddStep}
          >
            {m.addStep}
          </button>
          <button
            type="button"
            className="wf-btn-primary"
            disabled={saving}
            onClick={() => void handleSave()}
          >
            {saving ? m.saving : m.save}
          </button>
        </div>
      </div>

      <section
        className="wf-panel"
        style={{
          padding: "0.85rem",
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))",
          gap: "0.75rem",
        }}
      >
        <label style={{ display: "grid", gap: "0.25rem", fontSize: "0.83rem" }}>
          <span>{m.recipeId}</span>
          <input
            type="text"
            value={recipeObj.id}
            onChange={(e) => syncFromObj({ ...recipeObj, id: e.target.value })}
          />
        </label>
        <label style={{ display: "grid", gap: "0.25rem", fontSize: "0.83rem" }}>
          <span>{m.recipeName}</span>
          <input
            type="text"
            value={recipeObj.name}
            onChange={(e) =>
              syncFromObj({ ...recipeObj, name: e.target.value })
            }
          />
        </label>
        <label style={{ display: "grid", gap: "0.25rem", fontSize: "0.83rem" }}>
          <span>{m.tags}</span>
          <input
            type="text"
            value={tagsText}
            placeholder="docs, ocr"
            onChange={(e) => setTagsText(e.target.value)}
          />
        </label>
      </section>

      {error && <p role="alert">{error}</p>}
      {notice && (
        <div className="wf-panel" style={{ padding: "0.65rem 0.9rem" }}>
          {notice}
        </div>
      )}

      <div
        style={{
          display: "grid",
          gridTemplateColumns:
            "minmax(240px, 280px) minmax(260px, 1fr) minmax(300px, 1.1fr)",
          gap: "1rem",
          alignItems: "start",
        }}
      >
        <section className="wf-panel" style={{ padding: "0.85rem" }}>
          <RecipeTopologyList
            steps={steps}
            selectedStepId={selectedStepId}
            adapters={adapters}
            onSelect={setSelectedStepId}
            onMove={handleMoveStep}
            onRemove={handleRemoveStep}
            labels={{
              stepsHeading: m.stepsHeading,
              ready: m.ready,
              missing: m.missing,
              moveUp: m.moveUp,
              moveDown: m.moveDown,
              remove: m.remove,
              empty: m.emptySteps,
            }}
          />
        </section>

        <section className="wf-panel" style={{ padding: "0.85rem" }}>
          <StepOptionsForm
            step={selectedStep}
            allSteps={steps}
            inputSlots={inputSlots}
            adapters={adapters}
            onChange={handleStepChange}
            labels={{
              selectStepHint: m.selectStepHint,
              stepId: m.stepId,
              capability: m.capability,
              unregisteredCapability: m.unregisteredCapability,
              inputBinding: m.inputBinding,
              whenGuard: m.whenGuard,
              optionsHeading: m.optionsHeading,
              noOptions: m.noOptions,
            }}
          />
        </section>

        <section className="wf-panel" style={{ padding: "0.85rem" }}>
          <RecipeYamlPane
            yaml={yamlText}
            validation={validation}
            validating={validating}
            onChangeYaml={handleYamlChange}
            onValidate={() => void runValidation(yamlText)}
            labels={{
              heading: m.yamlHeading,
              validate: m.validate,
              validating: m.validating,
              validBadge: m.validBadge,
              invalidBadge: m.invalidBadge,
            }}
          />
        </section>
      </div>

      <section
        className="wf-panel"
        style={{ padding: "0.95rem", display: "grid", gap: "0.65rem" }}
      >
        <strong>{m.debugHeading}</strong>
        <div
          style={{
            display: "flex",
            gap: "0.65rem",
            alignItems: "center",
            flexWrap: "wrap",
          }}
        >
          <select
            aria-label={m.debugFile}
            value={debugRelPath}
            onChange={(e) => setDebugRelPath(e.target.value)}
            style={{ minWidth: "260px" }}
          >
            {files.map((f) => (
              <option key={f.relPath} value={f.relPath}>
                {f.relPath}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="wf-btn-primary"
            disabled={!debugRelPath || debugRunning}
            onClick={() => void handleDebugRun()}
          >
            {debugRunning ? m.debugRunning : m.debugRun}
          </button>
          {lastJobId && (
            <Link
              to="/review/$jobId"
              params={{ jobId: lastJobId }}
              className="wf-btn-secondary"
              style={{ textDecoration: "none" }}
            >
              {m.openReview}
            </Link>
          )}
        </div>
        {debugLogs.length > 0 && (
          <pre
            style={{
              margin: 0,
              padding: "0.65rem",
              borderRadius: "8px",
              background: "#0f172a",
              color: "#e2e8f0",
              fontSize: "0.78rem",
              maxHeight: "180px",
              overflow: "auto",
            }}
          >
            {debugLogs.join("\n")}
          </pre>
        )}
      </section>
    </main>
  );
}
