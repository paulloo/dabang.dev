/**
 * @file 插件外壳：文件加载、区域状态、撤销栈、去抖预览、按住对比原图、导出，全部在这里接线。
 *
 * 不做几何或像素运算——那些都在 Task 16-22 的 `lib/*`、`worker.ts`、`RegionCanvas.tsx`
 * 里，这里只负责把用户输入变成对的 worker 请求，把 worker 的结果变成对的界面状态。
 *
 * 笔刷粗细（`brushRadius`）是全分辨率像素——跟 `Region.strength` 同一个单位约定
 * （见 `lib/regions.ts` 顶部注释）。它只是「下一笔要用多粗」的当前工具设置，不是
 * 某个区域的属性，所以不进撤销栈：改滑杆不会、也不应该改动已经画好的笔画，每条
 * 笔画在 `onCreate` 那一刻就把当时的半径写死进自己的 `shape.radius` 里了。
 */
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type Dispatch,
  type MutableRefObject,
  type SetStateAction,
} from "react";
import {
  IMAGE_FORMATS,
  ImageDropZone,
  createFileValidator,
  downloadBlob,
  formatBytes,
  WEB_RASTER,
  type ImageFormat,
} from "@repo/image-core";
import { useMessages } from "@repo/i18n";
import { usePluginWorker } from "@repo/plugin-sdk";
import { RegionCanvas, type MosaicTool } from "./RegionCanvas";
import { RegionList } from "./RegionList";
import { buildMosaicOutputName } from "./lib/export-settings";
import { facesToRegions } from "./lib/face-regions";
import { GENERIC_ERROR, imageMosaicMessages, localizeError } from "./messages";
import {
  canRedo,
  canUndo,
  initHistory,
  pushHistory,
  redo,
  undo,
  type History,
} from "./lib/history";
import {
  addRegion,
  createRegion,
  removeRegion,
  updateRegion,
  type Region,
  type Shape,
} from "./lib/regions";
import { PREVIEW_MAX_SIDE } from "./protocol";
import type {
  ExportPayload,
  ExportResult,
  LoadPayload,
  LoadResult,
  PreviewPayload,
  PreviewResult,
} from "./protocol";
import type { DetectPayload, DetectResult } from "./face-protocol";

const ACCEPT = "image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp";
const PREVIEW_DEBOUNCE_MS = 80;
// 全分辨率像素，见上方文件说明。
const BRUSH_RADIUS_MIN = 4;
const BRUSH_RADIUS_MAX = 120;
const DEFAULT_BRUSH_RADIUS = 24;
const DEFAULT_EXPORT_FORMAT: ImageFormat = "png";
const DEFAULT_EXPORT_QUALITY = 0.9;

const validateFile = createFileValidator(WEB_RASTER);

type Loaded = {
  file: File;
  sourceWidth: number;
  sourceHeight: number;
  /** 代理图 / 原图。笔刷半径、强度等全分辨率像素量要靠它换算到画布空间。 */
  ratio: number;
  clamped: boolean;
  /** 未经处理的代理图，供「按住对比原图」与首帧展示复用。 */
  original: ImageData;
};

// 保留原文（多为 worker 回传的英文），显示时再用 `localizeError` 翻译。
function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : GENERIC_ERROR;
}

/** 下载进度：`progress` 为 0 时（总大小未知）用 worker 回传的「N KB」兜底。 */
type DetectProgress = { progress: number; amount: string | null };

type Messages = (typeof imageMosaicMessages)["en"];

function detectLabel(progress: DetectProgress | null, m: Messages): string {
  if (!progress) return m.detecting;
  if (progress.progress > 0)
    return m.downloadingPct(Math.round(progress.progress * 100));
  return progress.amount
    ? m.downloadedAmount(progress.amount)
    : m.downloadingModel;
}

/** 包一层 ImageData，不复制字节——这块内存是从 worker transfer 过来的，只有这一个持有者。 */
function toImageData(
  bytes: Uint8Array,
  width: number,
  height: number,
): ImageData {
  return new ImageData(
    new Uint8ClampedArray(
      bytes.buffer as ArrayBuffer,
      bytes.byteOffset,
      bytes.length,
    ),
    width,
    height,
  );
}

/**
 * 一段"连续变更"（画布拖拽、滑杆拖动……）开始时调用一次：记下这段连续变更
 * 开始前的完整 history，作为将来一次性 push 的基线。已经在连续变更中时是
 * 空操作——防止中途重复记基线。
 *
 * 这两个函数故意是纯粹的、跟具体是"形状"还是"强度"无关的小工具：画布拖拽
 * 与滑杆拖动的合并逻辑完全一样，只是驱动它们的原始事件不同（pointermove
 * vs. 滑杆 onChange；pointerup/键盘微调 vs. 滑杆 pointerup/keyup）。
 */
function beginCoalescedEdit<T>(
  draggingRef: MutableRefObject<boolean>,
  baselineRef: MutableRefObject<History<T> | null>,
  latest: History<T>,
): void {
  if (draggingRef.current) return;
  draggingRef.current = true;
  baselineRef.current = latest;
}

/**
 * 连续变更结束时调用一次：把"开始前的基线 -> 变更过程中最后落地的 present"
 * 合并成一步 push。不在连续变更中时是空操作，所以调用方可以放心地在任何
 * 「这一下应该算结束了」的事件里调用它，不需要自己先判断状态。
 */
function commitCoalescedEdit<T>(
  draggingRef: MutableRefObject<boolean>,
  baselineRef: MutableRefObject<History<T> | null>,
  setHistory: Dispatch<SetStateAction<History<T>>>,
): void {
  if (!draggingRef.current) return;
  draggingRef.current = false;
  const baseline = baselineRef.current;
  baselineRef.current = null;
  if (!baseline) return;
  setHistory((current) => pushHistory(baseline, current.present));
}

export function ImageMosaicPlugin() {
  const m = useMessages(imageMosaicMessages);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [history, setHistory] = useState<History<readonly Region[]>>(() =>
    initHistory([]),
  );
  const regions = history.present;
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [tool, setTool] = useState<MosaicTool>("rect");
  // 当前工具设置，不是某个区域的属性——见文件顶部注释,不需要经过撤销栈。
  const [brushRadius, setBrushRadius] = useState(DEFAULT_BRUSH_RADIUS);
  const [compareOriginal, setCompareOriginal] = useState(false);
  const [previewBitmap, setPreviewBitmap] = useState<ImageData | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [format, setFormat] = useState<ImageFormat>(DEFAULT_EXPORT_FORMAT);
  const [quality, setQuality] = useState(DEFAULT_EXPORT_QUALITY);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [detecting, setDetecting] = useState(false);
  const [detectProgress, setDetectProgress] = useState<DetectProgress | null>(
    null,
  );
  // 「没有识别到人脸」是信息提示，不是故障——跟 `error`（下载/推理真的失败时
  // 用，role="alert"）分开一个状态，渲染成不同的样式与 role="status"，
  // 避免用户把「模型没找到脸」误当成程序出错了。
  const [noFacesFound, setNoFacesFound] = useState(false);
  // 只在「首次真正创建人脸 worker 的那次点击」弹一次确认，之后同一会话内
  // 不再重复打扰。不用 state：确认与否不影响渲染，只是一次性的守卫。
  //
  // 故意在「用户点了确定」那一刻就置 true，而不是等下载/识别真正成功之后
  // ——即使第一次尝试因为网络问题下载失败，也不会在用户重试时再弹一遍确认。
  // 用户已经对「要不要花这个一次性下载成本」表过态了，下载失败是网络问题，
  // 不是他改变了主意；重试前反复确认只会是多余的摩擦。
  const faceConfirmedRef = useRef(false);

  // usePluginWorker 无法取消一次已发出的请求；单调递增的序号让过时的预览结果
  // 到达时能识别出自己已经作废，而不是覆盖当前更新的画面。
  const previewSeqRef = useRef(0);
  // 同样的问题在人脸识别上更严重：预览错一帧只是画面闪一下，识别错一张图
  // 会把 A 图的人脸框套到 B 图上——用户以为脸已经被遮住了，其实框根本不在
  // 正确位置。复审发现的场景：识别 A 图进行中 → 点「换一张」→ 加载 B 图 →
  // A 图的识别结果才回来 → 直接 push 到了 B 图的 history 里。只禁用「换一张」
  // 按钮不够：文件输入本身也能在识别进行中被重新触发，跟 previewSeqRef
  // 是同一类问题，用同一个模式解：在 addFiles/reset 每次真正换图时递增，
  // handleDetectFaces 发起请求前记下当时的值，await 回来后如果已经变了就
  // 丢弃结果——不单独复用 previewSeqRef，是因为那个序号在「区域变化触发去抖
  // 预览」时也会递增（笔刷画一笔、换个效果），而那些操作不该让一次仍在
  // 进行中的人脸识别作废。
  const detectSeqRef = useRef(0);

  // 拖拽（移动/缩放）合并成一步撤销：手势进行中只替换 present，不 push；
  // draggingRef 标记「当前是否在一次手势中」，dragBaselineRef 存手势开始前
  // 的完整 history，供手势结束时一次性 pushHistory(baseline, 最终 present)。
  const draggingRef = useRef(false);
  const dragBaselineRef = useRef<History<readonly Region[]> | null>(null);
  // 强度滑杆的拖动跟画布手势是同一类问题：<input type="range"> 的 onChange
  // 在拖动过程中每个刻度都触发一次，不在松手时才触发一次——用独立的一对
  // ref，避免跟画布拖拽的状态互相踩踏（虽然两者不会真的同时发生，但概念上
  // 是两件独立的"连续变更"）。
  const strengthDraggingRef = useRef(false);
  const strengthBaselineRef = useRef<History<readonly Region[]> | null>(null);
  // historyRef 镜像每次渲染时的最新 history，供事件处理函数在手势开始那一刻
  // 同步读取——不能直接闭包 `history`（handleChangeShape 用 useCallback([])
  // 固定引用，会拿到过期值），也不能在 setHistory 的更新函数里做这件事
  // （React 的更新函数必须是纯函数，在 StrictMode 下会被调用两次，副作用
  // 不安全）。
  const historyRef = useRef(history);
  historyRef.current = history;

  const { run } = usePluginWorker(
    () =>
      new Worker(new URL("./worker.ts", import.meta.url), { type: "module" }),
  );

  // `usePluginWorker` 的 `run()` 才是真正构造 Worker 的地方（见其 `ensureWorker`）
  // ——这里只是把工厂函数登记进 hook，`new Worker("./face.worker.ts", ...)` 本身
  // 要等 `handleDetectFaces` 真的调用 `runFaceDetection(...)` 才会执行。没点过
  // 「自动识别人脸」的会话因此既不拉取 face.worker.ts 的字节码，也不执行它顶层
  // 的 `onnxruntime-web` import——manifest 的 `optional-model-download` 靠的就是
  // 这一点，改动这段代码前必须再读一遍 `face.worker.ts` 顶部的文件说明。
  const { run: runFaceDetection } = usePluginWorker(
    () =>
      new Worker(new URL("./face.worker.ts", import.meta.url), {
        type: "module",
      }),
  );

  useEffect(() => {
    return () => {
      void run("release", {}).catch(() => {
        /* 卸载时释放失败无从补救，也不影响用户——吞掉即可。 */
      });
    };
  }, [run]);

  // 预览：区域或图片变化后去抖 80ms 再发一次 preview，与 image-adjust 的节奏一致。
  // 没有任何区域时直接展示原图，跳过 worker 往返——这既是优化，也让「刚加载完、
  // 还没画任何区域」时预览能立刻出现，而不用等一次空操作的 preview 请求。
  useEffect(() => {
    if (!loaded) {
      setPreviewBitmap(null);
      return;
    }

    const seq = (previewSeqRef.current += 1);

    if (regions.length === 0) {
      setPreviewBitmap(loaded.original);
      setPreviewError(null);
      return;
    }

    const timer = setTimeout(() => {
      run<PreviewPayload, PreviewResult>("preview", { regions })
        .then((result) => {
          if (seq !== previewSeqRef.current) return; // 已经被后来的变更取代
          setPreviewBitmap(
            toImageData(result.bytes, result.width, result.height),
          );
          setPreviewError(null);
        })
        .catch((caught: unknown) => {
          if (seq !== previewSeqRef.current) return;
          setPreviewError(errorMessage(caught));
        });
    }, PREVIEW_DEBOUNCE_MS);

    return () => clearTimeout(timer);
  }, [loaded, regions, run]);

  // Ctrl+Z / Ctrl+Shift+Z（macOS 上是 Meta）撤销/重做快捷键。跳过原生表单
  // 控件上的按键——颜色选择器、强度滑杆等自己的编辑历史不该被这里劫持。
  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key.toLowerCase() !== "z" || !(event.ctrlKey || event.metaKey))
        return;
      const target = event.target;
      if (
        target instanceof HTMLElement &&
        ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName)
      ) {
        return;
      }
      event.preventDefault();
      setHistory((current) => (event.shiftKey ? redo(current) : undo(current)));
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  async function addFiles(files: FileList | File[] | undefined) {
    const file = (files ? Array.from(files) : [])[0];
    if (!file) return;

    const rejection = validateFile(file);
    if (rejection) {
      setError(m.rejected(file.name, rejection));
      return;
    }

    setError(null);
    setBusy(true);
    try {
      const result = await run<LoadPayload, LoadResult>("load", {
        file,
        maxSide: PREVIEW_MAX_SIDE,
      });
      const original = toImageData(result.bytes, result.width, result.height);
      previewSeqRef.current += 1;
      detectSeqRef.current += 1;
      setLoaded({
        file,
        sourceWidth: result.sourceWidth,
        sourceHeight: result.sourceHeight,
        ratio: result.ratio,
        clamped: result.clamped,
        original,
      });
      setHistory(initHistory([]));
      setSelectedId(null);
      setPreviewBitmap(original);
    } catch (caught) {
      setError(errorMessage(caught));
      setLoaded(null);
    } finally {
      setBusy(false);
    }
  }

  function reset() {
    previewSeqRef.current += 1;
    detectSeqRef.current += 1;
    setLoaded(null);
    setHistory(initHistory([]));
    setSelectedId(null);
    setPreviewBitmap(null);
    setError(null);
    void run("release", {}).catch(() => {
      /* 释放缓存失败不影响后续换图重新 load */
    });
  }

  function handleCreate(shape: Shape) {
    const region = createRegion(shape);
    // 新建区域是一次性的完整动作（onCreate 每次手势只触发一次），直接 push
    // 一步，不需要像拖拽那样合并中间帧。
    setHistory((current) =>
      pushHistory(current, addRegion(current.present, region)),
    );
    setSelectedId(region.id);
    // 工具刻意保持在 rect：主要场景是一张照片里遮住好几张脸，每画完一个都要
    // 切回「选择」再切回「矩形」才能画下一个，会打断连续框选的节奏。新区域
    // 立刻被选中，缩放（拖手柄）与删除因此不用先手动选中它——这两者与 tool
    // 无关，RegionCanvas 的手柄/列表事件都不看 tool 状态。
    //
    // 拖动移动是例外：RegionCanvas 里 tool === "rect" 时任何画布拖拽都会创建
    // 新矩形（这是它跟"点已选中区域来移动"分支互斥的方式），所以刚画完的区域
    // 想靠拖动它本体来移动，仍需先切到「选择」工具——这不是这次改动引入的
    // 限制，是 RegionCanvas 手势状态机本身的设计（见其 beginGesture）。
  }

  // 拖拽（移动/缩放）与键盘微调都经过这里，每次 pointermove 或每次按键都调
  // 一次。第一次调用时记下手势开始前的 history 作为基线，之后只替换
  // present——真正 push 发生在 handleGestureEnd，那时才把"基线 -> 最终
  // present"合并成一步，不管中途 onChangeShape 被调了多少次。
  const handleChangeShape = useCallback((id: string, shape: Shape) => {
    beginCoalescedEdit(draggingRef, dragBaselineRef, historyRef.current);
    setHistory((current) => ({
      ...current,
      present: updateRegion(current.present, id, { shape }),
    }));
  }, []);

  // RegionCanvas 在一次移动/缩放拖拽的 pointerup/cancel,或一次键盘微调之后
  // 调用一次——见 RegionCanvas.tsx 里 onGestureEnd 的注释。
  const handleGestureEnd = useCallback(() => {
    commitCoalescedEdit(draggingRef, dragBaselineRef, setHistory);
  }, []);

  // 效果切换、颜色选择是离散的一次性动作（select/color input 各自只在选定
  // 时触发一次 onChange），照常每次都直接 push 一步。
  function handleUpdateRegion(id: string, patch: Partial<Omit<Region, "id">>) {
    setHistory((current) =>
      pushHistory(current, updateRegion(current.present, id, patch)),
    );
  }

  // 强度滑杆同一次拖动会触发很多次 onChange——跟画布拖拽同一个问题，同一个
  // 解法：拖动过程中只替换 present，松手（或松开键盘按键，见 RegionList 里
  // 的 onPointerUp / onKeyUp）时才合并成一步 push。
  const handleAdjustStrength = useCallback((id: string, strength: number) => {
    beginCoalescedEdit(
      strengthDraggingRef,
      strengthBaselineRef,
      historyRef.current,
    );
    setHistory((current) => ({
      ...current,
      present: updateRegion(current.present, id, { strength }),
    }));
  }, []);

  const handleCommitStrength = useCallback(() => {
    commitCoalescedEdit(strengthDraggingRef, strengthBaselineRef, setHistory);
  }, []);

  function handleDeleteRegion(id: string) {
    setHistory((current) =>
      pushHistory(current, removeRegion(current.present, id)),
    );
    setSelectedId((prev) => (prev === id ? null : prev));
  }

  function handleUndo() {
    setHistory(undo);
  }

  function handleRedo() {
    setHistory(redo);
  }

  // 首次点击才弹确认、才创建 face.worker——见上方 runFaceDetection 声明处的
  // 注释。识别结果整批 push 一次历史（facesToRegions 只是纯转换，不碰
  // history），因此一次撤销能撤掉整批检测结果。
  async function handleDetectFaces() {
    if (!loaded || detecting) return;

    if (!faceConfirmedRef.current) {
      if (!window.confirm(m.faceConfirm)) return;
      faceConfirmedRef.current = true;
    }

    // 换图（reset / addFiles 成功）会递增这个序号——见其声明处的注释。发起
    // 请求前记下当时的值，await 回来后如果已经变了，说明识别进行中用户已经
    // 换了张图：这份结果属于一张已经不在屏幕上的旧图，绝不能套到新图的
    // history 里，直接丢弃（连「没识别到」的提示也不显示，因为那条提示同样
    // 是关于旧图的，此刻显示出来只会误导正在看新图的用户）。
    const seq = detectSeqRef.current;

    setDetecting(true);
    setDetectProgress(null);
    setError(null);
    setNoFacesFound(false);
    try {
      // .slice() 拷贝一份新 buffer 再转移：loaded.original 要留着供预览/
      // 「按住对比原图」复用，转移它本体的 buffer 会把它变成 detached view。
      const rgba = loaded.original.data.slice().buffer;
      const payload: DetectPayload = {
        rgba,
        width: loaded.original.width,
        height: loaded.original.height,
      };
      const result = await runFaceDetection<DetectPayload, DetectResult>(
        "detect",
        payload,
        (progress, message) => {
          // total 未知时 worker 侧的 progress 永远是 0（见 face.worker.ts
          // 的 respondProgress），百分比会卡在 0% 不动；这时用 worker 已经
          // 算好的「N KB」兜底，而不是硬显示一个不会变化的 0%。
          setDetectProgress({ progress, amount: message ?? null });
        },
        [rgba],
      );

      if (seq !== detectSeqRef.current) return; // 已经换图，结果作废

      if (result.faces.length === 0) {
        setNoFacesFound(true);
      } else {
        setHistory((current) =>
          pushHistory(current, facesToRegions(current.present, result.faces)),
        );
      }
    } catch (caught) {
      if (seq === detectSeqRef.current) setError(errorMessage(caught));
    } finally {
      setDetecting(false);
      setDetectProgress(null);
    }
  }

  async function handleExport() {
    if (!loaded) return;
    setBusy(true);
    setError(null);
    try {
      const result = await run<ExportPayload, ExportResult>("export", {
        regions,
        format,
        quality,
      });
      const blob = new Blob([result.bytes as BlobPart], {
        type: IMAGE_FORMATS[format].mime,
      });
      downloadBlob(blob, buildMosaicOutputName(loaded.file.name, format));
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  }

  const source = loaded
    ? { width: loaded.original.width, height: loaded.original.height }
    : null;

  return (
    <div className="app-shell tool-page image-tool image-mosaic-tool">
      <main id="top">
        <section className="hero">
          <div className="hero-copy-group">
            <p className="eyebrow">LOCAL-FIRST IMAGE TOOL</p>
            <h1>{m.title}</h1>
            <p className="hero-copy">{m.intro}</p>
          </div>
        </section>

        <section className="workspace" aria-label={m.workspaceAria}>
          <div className="workspace-main">
            {loaded ? (
              <RegionCanvas
                previewBitmap={previewBitmap}
                source={source}
                regions={regions}
                selectedId={selectedId}
                tool={tool}
                brushRadius={brushRadius}
                ratio={loaded.ratio}
                compareOriginal={compareOriginal}
                originalBitmap={loaded.original}
                onSelect={setSelectedId}
                onCreate={handleCreate}
                onChangeShape={handleChangeShape}
                onDelete={handleDeleteRegion}
                onGestureEnd={handleGestureEnd}
              />
            ) : (
              <ImageDropZone
                itemCount={0}
                accept={ACCEPT}
                multiple={false}
                title={m.dropTitle}
                hint={m.dropHint}
                onFiles={(files) => void addFiles(files)}
              />
            )}

            {error && (
              <div className="error-message" role="alert">
                {localizeError(error)}
              </div>
            )}
            {previewError && (
              <div className="error-message" role="alert">
                {localizeError(previewError)}
              </div>
            )}
            {noFacesFound && (
              <div className="mosaic-notice" role="status">
                {m.noFaces}
              </div>
            )}

            {loaded && (
              <div className="stage-bar">
                <div className="stage-meta">
                  <strong title={loaded.file.name}>{loaded.file.name}</strong>
                  <span>
                    {loaded.sourceWidth} × {loaded.sourceHeight} ·{" "}
                    {formatBytes(loaded.file.size)}
                    {loaded.clamped && m.clampedNote}
                  </span>
                </div>
                <div className="stage-actions">
                  <button
                    type="button"
                    className="ghost-button"
                    onClick={() => void handleDetectFaces()}
                    disabled={detecting}
                  >
                    {detecting ? detectLabel(detectProgress, m) : m.detectFaces}
                  </button>
                  <button
                    type="button"
                    className="ghost-button"
                    onClick={handleUndo}
                    disabled={!canUndo(history)}
                    aria-label={m.undo}
                    title={m.undoTitle}
                  >
                    {m.undo}
                  </button>
                  <button
                    type="button"
                    className="ghost-button"
                    onClick={handleRedo}
                    disabled={!canRedo(history)}
                    aria-label={m.redo}
                    title={m.redoTitle}
                  >
                    {m.redo}
                  </button>
                  <button
                    type="button"
                    className="ghost-button"
                    onPointerDown={() => setCompareOriginal(true)}
                    onPointerUp={() => setCompareOriginal(false)}
                    onPointerLeave={() => setCompareOriginal(false)}
                    disabled={regions.length === 0}
                  >
                    {m.compare}
                  </button>
                  <button
                    type="button"
                    className="ghost-button"
                    onClick={reset}
                  >
                    {m.replace}
                  </button>
                </div>
              </div>
            )}
          </div>

          <aside className="mosaic-controls-aside" aria-label={m.controlsAria}>
            <div className="mode-switch" role="group" aria-label={m.toolsAria}>
              <button
                type="button"
                className={tool === "select" ? "is-active" : ""}
                onClick={() => setTool("select")}
              >
                {m.tools.select}
              </button>
              <button
                type="button"
                className={tool === "rect" ? "is-active" : ""}
                onClick={() => setTool("rect")}
              >
                {m.tools.rect}
              </button>
              <button
                type="button"
                className={tool === "brush" ? "is-active" : ""}
                onClick={() => setTool("brush")}
              >
                {m.tools.brush}
              </button>
            </div>

            {tool === "brush" && (
              <div className="field">
                <label htmlFor="mosaic-brush-radius">
                  <span>{m.brushSize}</span>
                  <b>{brushRadius}</b>
                </label>
                <input
                  id="mosaic-brush-radius"
                  type="range"
                  min={BRUSH_RADIUS_MIN}
                  max={BRUSH_RADIUS_MAX}
                  value={brushRadius}
                  onChange={(event) =>
                    setBrushRadius(Number(event.target.value))
                  }
                />
              </div>
            )}

            <RegionList
              regions={regions}
              selectedId={selectedId}
              onSelect={setSelectedId}
              onUpdate={handleUpdateRegion}
              onAdjustStrength={handleAdjustStrength}
              onCommitStrength={handleCommitStrength}
              onDelete={handleDeleteRegion}
            />

            <div className="field">
              <label htmlFor="mosaic-format">{m.exportFormat}</label>
              <select
                id="mosaic-format"
                value={format}
                onChange={(event) =>
                  setFormat(event.target.value as ImageFormat)
                }
              >
                {(Object.keys(IMAGE_FORMATS) as ImageFormat[]).map((key) => (
                  <option key={key} value={key}>
                    {IMAGE_FORMATS[key].label}
                  </option>
                ))}
              </select>
            </div>

            {IMAGE_FORMATS[format].supportsQuality && (
              <div className="field">
                <label>
                  <span>{m.quality}</span>
                  <b>{quality}</b>
                </label>
                <input
                  type="range"
                  min={0.1}
                  max={1}
                  step={0.05}
                  value={quality}
                  onChange={(event) => setQuality(Number(event.target.value))}
                />
              </div>
            )}

            <button
              type="button"
              className="download-all"
              onClick={() => void handleExport()}
              disabled={!loaded || busy}
            >
              {busy ? m.processing : m.exportImage}
            </button>

            <p className="mosaic-note">
              {m.irreversibleNote.before}
              <b>{m.irreversibleNote.emphasis}</b>
              {m.irreversibleNote.after}
            </p>
            <p className="mosaic-note">
              {m.metadataNote.text}
              <a href="/image-privacy">{m.metadataNote.link}</a>
              {m.metadataNote.end}
            </p>
          </aside>
        </section>
      </main>
    </div>
  );
}
