import { Suspense, lazy, useRef, useState } from "react";
import { useMessages } from "@repo/i18n";
import { usePluginWorker } from "@repo/plugin-sdk";
import { FileList } from "./components/FileList";
import { ModeTabs } from "./components/ModeTabs";
import { ImportZone } from "./components/ImportZone";
import {
  exportImages,
  exportMerge,
  exportOrganize,
  exportReorder,
  exportSplit,
  type ClampNotice,
  type ParsedRange,
} from "./exports";
import { usePageEdits } from "./hooks/use-page-edits";
import { usePageThumbnails } from "./hooks/use-page-thumbnails";
import { useStampOptions } from "./hooks/use-stamp-options";
import {
  usePdfFiles,
  type PdfItem,
  type ReadyPdfItem,
  type RejectedFile,
} from "./hooks/use-pdf-files";
import {
  describeError,
  errorMessages,
  formatPdfError,
  type ErrorMessages,
} from "./lib/error-messages";
import { pdfError } from "./lib/errors";
import {
  DEFAULT_DPI,
  DEFAULT_QUALITY,
  validateDpi,
  type ImageFormat,
} from "./lib/render-options";
import {
  DEFAULT_GRID_COLUMNS,
  DEFAULT_STITCH_GAP,
  type ImageOutputMode,
  type StitchDirection,
} from "./lib/stitch-layout";
import { isDirty } from "./lib/page-edits";
import { toSplitSelection } from "./lib/page-range";
import { resolveSelection, toggleRangeInput } from "./lib/selection";
import {
  ImageOptions,
  parseGridColumns,
  parseOptionalGridRows,
} from "./modes/ImageOptions";
import type { Mode } from "./modes/mode";
import { shellMessages, type ShellMessages } from "./messages";
import { OrganizeMode } from "./modes/OrganizeMode";
import { RangeSelection } from "./modes/RangeSelection";
import type { SplitGrouping } from "./protocol";
import { exportPageNumbers, exportWatermark } from "./stamp-exports";

type Progress = { done: number; total: number };

/** 失败原样保存，渲染时再翻译，切换语言后提示随之更新。 */
type OpError =
  | { kind: "skipped"; files: readonly RejectedFile[] }
  | { kind: "failed"; error: unknown };

function describeOpError(
  op: OpError,
  m: ShellMessages,
  errors: ErrorMessages,
): string {
  if (op.kind === "failed") return describeError(op.error, errors);
  return m.skipped(
    op.files.map((file) =>
      m.skippedItem(file.name, formatPdfError(file.reason, errors)),
    ),
  );
}

const StampPanel = lazy(() => import("./modes/StampPanel"));

export function PdfToolkitPlugin() {
  const m = useMessages(shellMessages);
  const errors = useMessages(errorMessages);
  const [mode, setMode] = useState<Mode>("merge");
  const [rangeInput, setRangeInput] = useState("");
  const [grouping, setGrouping] = useState<SplitGrouping>("single");
  const [format, setFormat] = useState<ImageFormat>("png");
  const [outputMode, setOutputMode] = useState<ImageOutputMode>("per-page");
  const [stitchDirection, setStitchDirection] =
    useState<StitchDirection>("vertical");
  const [stitchColumnsInput, setStitchColumnsInput] = useState(
    String(DEFAULT_GRID_COLUMNS),
  );
  const [stitchRowsInput, setStitchRowsInput] = useState("");
  const [stitchGap, setStitchGap] = useState<number>(DEFAULT_STITCH_GAP);
  const [dpiInput, setDpiInput] = useState(String(DEFAULT_DPI));
  const [quality, setQuality] = useState(DEFAULT_QUALITY);
  const [transparent, setTransparent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [opError, setOpError] = useState<OpError | null>(null);
  const [notice, setNotice] = useState<ClampNotice | null>(null);
  const { run } = usePluginWorker(
    () =>
      new Worker(new URL("./worker.ts", import.meta.url), { type: "module" }),
  );
  const files = usePdfFiles(run, (pageCount) =>
    setRangeInput((value) => value || `1-${pageCount}`),
  );
  const { active } = files;

  // 用户第一次进入需要缩略图的模式后才打开 pdf.js，此后切回「合并」也保持，避免反复重建。
  const wantsThumbnailsRef = useRef(false);
  if (mode !== "merge") wantsThumbnailsRef.current = true;
  const thumbnails = usePageThumbnails(
    wantsThumbnailsRef.current ? (active?.file ?? null) : null,
  );
  const edits = usePageEdits(active);
  const stamp = useStampOptions();

  const isStamp = mode === "watermark" || mode === "numbers";
  const selectionMode =
    mode === "reorder" || mode === "image" ? mode : isStamp ? "stamp" : "split";
  const selection = active
    ? resolveSelection(selectionMode, rangeInput, active.pageCount)
    : null;
  const dpiParse = validateDpi(dpiInput);

  /** 当前文件有未导出的页面编辑时，离开它（切换或移除）前先确认（spec FR-018）。 */
  function mayLeaveActive(message: string): boolean {
    return !edits.state || !isDirty(edits.state) || window.confirm(message);
  }

  function chooseFile(item: PdfItem): void {
    if (item.id !== active?.id && !mayLeaveActive(m.confirmSwitch)) {
      return;
    }
    if (!files.choose(item)) return;
    setRangeInput(`1-${item.pageCount}`);
    setOpError(null);
  }

  function removeFile(id: string): void {
    if (id === active?.id && !mayLeaveActive(m.confirmRemove)) {
      return;
    }
    const removingActive = id === active?.id;
    const nextReady = removingActive
      ? files.items.find(
          (item): item is ReadyPdfItem =>
            item.id !== id &&
            item.status === "ready" &&
            item.pageCount !== null,
        )
      : null;
    files.remove(id);
    if (removingActive) {
      setRangeInput(nextReady ? `1-${nextReady.pageCount}` : "");
      setOpError(null);
    }
  }

  function requireTarget(): { target: ReadyPdfItem; range: ParsedRange } {
    if (!active) throw pdfError({ code: "noActivePdf" });
    if (!selection?.parsed.ok)
      throw pdfError(selection?.rangeError ?? { code: "rangeRequired" });
    return { target: active, range: selection.parsed };
  }

  async function exportCurrent(): Promise<void> {
    if (mode === "merge") {
      await exportMerge(
        run,
        files.items
          .filter((item) => item.status === "ready")
          .map((item) => item.file),
      );
      return;
    }
    if (mode === "organize") {
      if (!active || !edits.state) throw pdfError({ code: "noActivePdf" });
      await exportOrganize(run, active.file, edits.state);
      return;
    }
    const { target, range } = requireTarget();
    if (isStamp) {
      const pages = toSplitSelection(range).merged;
      if (mode === "watermark") {
        await exportWatermark(
          run,
          target.file,
          pages,
          stamp.watermark,
          stamp.logo.file,
        );
      } else {
        await exportPageNumbers(run, target.file, pages, stamp.numbers);
      }
      return;
    }
    if (mode === "reorder") await exportReorder(run, target.file, range);
    else if (mode === "split")
      await exportSplit(run, target.file, range, grouping);
    else {
      if (!dpiParse.ok) throw pdfError(dpiParse.error);
      const message = await exportImages({
        file: target.file,
        range,
        dpi: dpiParse.dpi,
        format,
        quality,
        transparent,
        outputMode,
        stitchDirection,
        stitchGap,
        stitchColumns: parseGridColumns(stitchColumnsInput),
        stitchRows: parseOptionalGridRows(stitchRowsInput),
        onProgress: (done, total) => setProgress({ done, total }),
      });
      setNotice(message);
    }
  }

  async function runExport(): Promise<void> {
    setOpError(null);
    setNotice(null);
    setProgress(null);
    setBusy(true);
    try {
      await exportCurrent();
    } catch (error) {
      setOpError({ kind: "failed", error });
    } finally {
      setBusy(false);
      setProgress(null);
    }
  }

  return (
    <div className="app-shell tool-page pdf-tool">
      <header className="pdf-hero">
        <p>LOCAL-FIRST DOCUMENT TOOL</p>
        <h1>{m.hero.title}</h1>
        <span>{m.hero.subtitle}</span>
      </header>
      <main className="pdf-workspace">
        <ModeTabs
          mode={mode}
          onSelect={(value) => {
            setMode(value);
            setOpError(null);
            setNotice(null);
          }}
        />

        <ImportZone
          onFiles={(list) => {
            const skipped = files.addFiles(list);
            setOpError(
              skipped.length ? { kind: "skipped", files: skipped } : null,
            );
          }}
        />

        <FileList
          items={files.items}
          activeId={active?.id ?? null}
          selectable={mode !== "merge"}
          onChoose={chooseFile}
          onMove={files.move}
          onRemove={removeFile}
        />

        {mode !== "merge" && mode !== "organize" && active && selection && (
          <RangeSelection
            mode={selectionMode}
            pageCount={active.pageCount}
            rangeInput={rangeInput}
            onRangeInput={setRangeInput}
            grouping={grouping}
            onGrouping={setGrouping}
            rangeError={selection.rangeError}
            selected={selection.selected}
            thumbnails={thumbnails}
            onToggle={(page) =>
              setRangeInput(
                toggleRangeInput(
                  selectionMode,
                  selection.selected,
                  page,
                  selection.rangeError !== null,
                ),
              )
            }
          />
        )}

        {mode === "organize" && active && edits.state && (
          <OrganizeMode
            state={edits.state}
            dispatch={edits.dispatch}
            thumbnails={thumbnails}
          />
        )}

        {isStamp && active && selection && selection.selected.length > 0 && (
          <Suspense fallback={<p className="pdf-note">{m.loadingPanel}</p>}>
            <StampPanel
              mode={mode}
              stamp={stamp}
              pages={selection.selected}
              thumbnails={thumbnails}
            />
          </Suspense>
        )}

        {mode === "image" && active && (
          <ImageOptions
            selectedCount={selection?.selected.length ?? 0}
            outputMode={outputMode}
            onOutputMode={setOutputMode}
            stitchDirection={stitchDirection}
            onStitchDirection={setStitchDirection}
            stitchColumnsInput={stitchColumnsInput}
            onStitchColumnsInput={setStitchColumnsInput}
            stitchRowsInput={stitchRowsInput}
            onStitchRowsInput={setStitchRowsInput}
            stitchGap={stitchGap}
            onStitchGap={setStitchGap}
            format={format}
            onFormat={setFormat}
            dpiInput={dpiInput}
            onDpiInput={setDpiInput}
            dpiParse={dpiParse}
            quality={quality}
            onQuality={setQuality}
            transparent={transparent}
            onTransparent={setTransparent}
          />
        )}

        <div className="pdf-actionbar">
          <button
            type="button"
            disabled={
              busy ||
              (mode === "image" && !dpiParse.ok) ||
              (mode === "numbers" && stamp.numbersError !== null)
            }
            onClick={() => void runExport()}
          >
            {busy
              ? progress
                ? m.rendering(progress.done, progress.total)
                : m.processing
              : m.exportLabels[mode]}
          </button>
          {opError && (
            <p className="pdf-error" role="alert">
              {describeOpError(opError, m, errors)}
            </p>
          )}
          {notice && (
            <p className="pdf-note" role="status">
              {notice.kind === "stitch"
                ? m.clampedStitchNotice(notice.dpi)
                : m.clampedNotice(notice.clamped, notice.dpi)}
            </p>
          )}
        </div>
      </main>
    </div>
  );
}
