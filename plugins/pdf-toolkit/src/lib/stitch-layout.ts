import { pdfError } from "./errors";
import { dpiToScale } from "./render-options";

export type ImageOutputMode = "per-page" | "stitch";
export type StitchDirection = "vertical" | "horizontal" | "grid";

export const STITCH_GAP_PRESETS = [0, 12, 24] as const;
export const DEFAULT_STITCH_GAP = 12;

export const DEFAULT_GRID_COLUMNS = 2;
export const MAX_GRID_TRACKS = 20;

export const GRID_PRESETS = [
  { columns: 2, rows: 2 },
  { columns: 2, rows: 3 },
  { columns: 3, rows: 2 },
  { columns: 3, rows: 3 },
] as const;

/**
 * Browser 2D canvas hard safety bounds for stitched output.
 * Matches `MAX_PAGE_SIDE` (10,000 px) and caps composite area at 24 MP (~96 MB RGBA)
 * so CPU-backed canvases never hit browser tile/VRAM ceilings or silently blank out pages.
 */
export const MAX_STITCH_SIDE = 10_000;
export const MAX_STITCH_PIXELS = 24_000_000;

export type PageSizePt = {
  widthPt: number;
  heightPt: number;
};

export type StitchSlot = {
  x: number;
  y: number;
  width: number;
  height: number;
  scale: number;
  row: number;
  col: number;
};

export type StitchPlan = {
  width: number;
  height: number;
  gap: number;
  columns: number;
  rows: number;
  slots: StitchSlot[];
  /** True when overall stitched dimensions exceeded browser limits and were scaled down proportionally. */
  clamped: boolean;
  /** True when user-supplied rows * columns could not hold all pages and rows was expanded automatically. */
  expandedRows: boolean;
};

export function clampGridCount(value: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.min(MAX_GRID_TRACKS, Math.max(1, Math.floor(value)));
}

/**
 * Resolves effective grid columns & rows for a given page count.
 * Never drops pages: if `columns * requestedRows < pageCount`, rows expands to fit all pages.
 */
export function resolveGridDimensions(
  pageCount: number,
  requestedColumns: number,
  requestedRows?: number | null,
): { columns: number; rows: number; expandedRows: boolean } {
  const safeCount = Math.max(1, Math.floor(pageCount));
  const columns = clampGridCount(requestedColumns, DEFAULT_GRID_COLUMNS);
  const minRows = Math.ceil(safeCount / columns);
  if (
    requestedRows === undefined ||
    requestedRows === null ||
    !Number.isFinite(requestedRows) ||
    requestedRows <= 0
  ) {
    return { columns, rows: minRows, expandedRows: false };
  }
  const desiredRows = clampGridCount(requestedRows, minRows);
  if (desiredRows < minRows) {
    return { columns, rows: minRows, expandedRows: true };
  }
  return { columns, rows: desiredRows, expandedRows: false };
}

export function planStitchLayout(
  pages: readonly PageSizePt[],
  options: {
    dpi: number;
    direction: StitchDirection;
    gapPx: number;
    columns?: number;
    rows?: number | null;
  },
): StitchPlan {
  if (pages.length === 0) {
    throw pdfError({ code: "selectOnePage" });
  }
  for (const p of pages) {
    if (
      !Number.isFinite(p.widthPt) ||
      !Number.isFinite(p.heightPt) ||
      p.widthPt <= 0 ||
      p.heightPt <= 0
    ) {
      throw pdfError({ code: "pageSizeUnreadable" });
    }
  }

  const baseScale = dpiToScale(options.dpi);
  const rawGap = Math.max(0, Math.round(options.gapPx));
  const rawPages = pages.map((p) => ({
    w: p.widthPt * baseScale,
    h: p.heightPt * baseScale,
  }));

  const grid =
    options.direction === "vertical"
      ? { columns: 1, rows: pages.length, expandedRows: false }
      : options.direction === "horizontal"
        ? { columns: pages.length, rows: 1, expandedRows: false }
        : resolveGridDimensions(
            pages.length,
            options.columns ?? DEFAULT_GRID_COLUMNS,
            options.rows,
          );

  const fallbackColW = Math.max(...rawPages.map((p) => p.w));
  const fallbackRowH = Math.max(...rawPages.map((p) => p.h));

  const computeTracks = (
    scale: number,
    gap: number,
    floorSizes: boolean,
  ): {
    colWidths: number[];
    rowHeights: number[];
    totalWidth: number;
    totalHeight: number;
    sized: { width: number; height: number }[];
  } => {
    const sized = pages.map((p) => ({
      width: floorSizes
        ? Math.max(1, Math.floor(p.widthPt * scale))
        : p.widthPt * scale,
      height: floorSizes
        ? Math.max(1, Math.floor(p.heightPt * scale))
        : p.heightPt * scale,
    }));
    const colWidths = Array.from({ length: grid.columns }, () => 0);
    const rowHeights = Array.from({ length: grid.rows }, () => 0);

    for (const [idx, item] of sized.entries()) {
      const row = Math.floor(idx / grid.columns);
      const col = idx % grid.columns;
      if (item.width > colWidths[col]!) colWidths[col] = item.width;
      if (item.height > rowHeights[row]!) rowHeights[row] = item.height;
    }

    const fbW = floorSizes
      ? Math.max(1, Math.floor((fallbackColW / baseScale) * scale))
      : (fallbackColW / baseScale) * scale;
    const fbH = floorSizes
      ? Math.max(1, Math.floor((fallbackRowH / baseScale) * scale))
      : (fallbackRowH / baseScale) * scale;

    for (let c = 0; c < colWidths.length; c++) {
      if (colWidths[c] === 0) colWidths[c] = fbW;
    }
    for (let r = 0; r < rowHeights.length; r++) {
      if (rowHeights[r] === 0) rowHeights[r] = fbH;
    }

    const totalWidth =
      colWidths.reduce((sum, w) => sum + w, 0) +
      gap * Math.max(0, grid.columns - 1);
    const totalHeight =
      rowHeights.reduce((sum, h) => sum + h, 0) +
      gap * Math.max(0, grid.rows - 1);

    return { colWidths, rowHeights, totalWidth, totalHeight, sized };
  };

  const rawTracks = computeTracks(baseScale, rawGap, false);
  const bySide =
    MAX_STITCH_SIDE / Math.max(rawTracks.totalWidth, rawTracks.totalHeight);
  const byArea = Math.sqrt(
    MAX_STITCH_PIXELS / (rawTracks.totalWidth * rawTracks.totalHeight),
  );
  const fitFactor = Math.min(1, bySide, byArea);
  const clamped = fitFactor < 1;

  const effectiveScale = baseScale * fitFactor;
  const effectiveGap = clamped ? Math.floor(rawGap * fitFactor) : rawGap;
  const finalTracks = computeTracks(effectiveScale, effectiveGap, true);

  const colOffsets: number[] = [];
  let xCursor = 0;
  for (const w of finalTracks.colWidths) {
    colOffsets.push(xCursor);
    xCursor += w + effectiveGap;
  }

  const rowOffsets: number[] = [];
  let yCursor = 0;
  for (const h of finalTracks.rowHeights) {
    rowOffsets.push(yCursor);
    yCursor += h + effectiveGap;
  }

  const slots: StitchSlot[] = finalTracks.sized.map((item, idx) => {
    const row = Math.floor(idx / grid.columns);
    const col = idx % grid.columns;
    const cellW = finalTracks.colWidths[col]!;
    const cellH = finalTracks.rowHeights[row]!;
    return {
      x: colOffsets[col]! + Math.floor((cellW - item.width) / 2),
      y: rowOffsets[row]! + Math.floor((cellH - item.height) / 2),
      width: item.width,
      height: item.height,
      scale: effectiveScale,
      row,
      col,
    };
  });

  return {
    width: Math.max(1, finalTracks.totalWidth),
    height: Math.max(1, finalTracks.totalHeight),
    gap: effectiveGap,
    columns: grid.columns,
    rows: grid.rows,
    slots,
    clamped,
    expandedRows: grid.expandedRows,
  };
}
