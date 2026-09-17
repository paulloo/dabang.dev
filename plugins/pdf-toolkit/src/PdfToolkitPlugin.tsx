import { Suspense, lazy, useRef, useState } from "react";
import { usePluginWorker } from "@repo/plugin-sdk";
import { FileList } from "./components/FileList";
import { ModeTabs } from "./components/ModeTabs";
import { ImportZone } from "./components/ImportZone";
import { errorMessage } from "./download";
import {
  exportImages,
  exportMerge,
  exportOrganize,
  exportReorder,
  exportSplit,
  type ParsedRange,
} from "./exports";
import { usePageEdits } from "./hooks/use-page-edits";
import { usePageThumbnails } from "./hooks/use-page-thumbnails";
import { useStampOptions } from "./hooks/use-stamp-options";
import {
  usePdfFiles,
  type PdfItem,
  type ReadyPdfItem,
} from "./hooks/use-pdf-files";
import {
  DEFAULT_DPI,
  DEFAULT_QUALITY,
  validateDpi,
  type ImageFormat,
} from "./lib/render-options";
import { isDirty } from "./lib/page-edits";
import { toSplitSelection } from "./lib/page-range";
import { resolveSelection, toggleRangeInput } from "./lib/selection";
import { ImageOptions } from "./modes/ImageOptions";
import { EXPORT_LABELS, type Mode } from "./modes/mode";
import { OrganizeMode } from "./modes/OrganizeMode";
import { RangeSelection } from "./modes/RangeSelection";
import type { SplitGrouping } from "./protocol";
import { exportPageNumbers, exportWatermark } from "./stamp-exports";

type Progress = { done: number; total: number };

const StampPanel = lazy(() => import("./modes/StampPanel"));

export function PdfToolkitPlugin() {
  const [mode, setMode] = useState<Mode>("merge");
  const [rangeInput, setRangeInput] = useState("");
  const [grouping, setGrouping] = useState<SplitGrouping>("single");
  const [format, setFormat] = useState<ImageFormat>("png");
  const [dpiInput, setDpiInput] = useState(String(DEFAULT_DPI));
  const [quality, setQuality] = useState(DEFAULT_QUALITY);
  const [transparent, setTransparent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [opError, setOpError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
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
    if (
      item.id !== active?.id &&
      !mayLeaveActive("切换文件会丢弃当前的页面编辑，继续吗？")
    ) {
      return;
    }
    if (!files.choose(item)) return;
    setRangeInput(`1-${item.pageCount}`);
    setOpError(null);
  }

  function removeFile(id: string): void {
    if (
      id === active?.id &&
      !mayLeaveActive("移除该文件会丢弃当前的页面编辑，继续吗？")
    ) {
      return;
    }
    files.remove(id);
  }

  function requireTarget(): { target: ReadyPdfItem; range: ParsedRange } {
    if (!active) throw new Error("请先选择一份可用的 PDF");
    if (!selection?.parsed.ok)
      throw new Error(selection?.rangeError ?? "请输入页码范围");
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
      if (!active || !edits.state) throw new Error("请先选择一份可用的 PDF");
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
      if (!dpiParse.ok) throw new Error(dpiParse.error);
      const message = await exportImages({
        file: target.file,
        range,
        dpi: dpiParse.dpi,
        format,
        quality,
        transparent,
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
      setOpError(errorMessage(error));
    } finally {
      setBusy(false);
      setProgress(null);
    }
  }

  return (
    <div className="app-shell tool-page pdf-tool">
      <header className="pdf-hero">
        <p>LOCAL-FIRST DOCUMENT TOOL</p>
        <h1>PDF 合并、拆分、编辑、水印与页码</h1>
        <span>所有文件只在浏览器本地处理，不上传、不联网。</span>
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

        <ImportZone onFiles={(list) => setOpError(files.addFiles(list))} />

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
          <Suspense fallback={<p className="pdf-note">正在加载参数面板…</p>}>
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
                ? `正在渲染 ${progress.done} / ${progress.total} 页`
                : "处理中…"
              : EXPORT_LABELS[mode]}
          </button>
          {opError && (
            <p className="pdf-error" role="alert">
              {opError}
            </p>
          )}
          {notice && (
            <p className="pdf-note" role="status">
              {notice}
            </p>
          )}
        </div>
      </main>
    </div>
  );
}
