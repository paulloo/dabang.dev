import { pdfError } from "./errors";
import { PDFDocument, degrees, type PDFPage } from "pdf-lib";
import type { OrganizeOp } from "../protocol";
import { normalizeQuarter } from "./page-edits";
import { loadPdf } from "./pdf-load";

function assertInRange(page: number, pageCount: number): void {
  if (!Number.isInteger(page) || page < 1 || page > pageCount) {
    throw pdfError({ code: "pageOutOfRange", page, pageCount });
  }
}

/** 页面在阅读器中呈现的宽高：/Rotate 为 90 或 270 时交换。 */
function visibleSize(page: PDFPage): [number, number] {
  const { width, height } = page.getCropBox();
  return normalizeQuarter(page.getRotation().angle) % 180 === 0
    ? [width, height]
    : [height, width];
}

export async function organizePdf(
  bytes: Uint8Array,
  ops: readonly OrganizeOp[],
): Promise<Uint8Array> {
  if (ops.length === 0) throw pdfError({ code: "keepOnePage" });
  const source = await loadPdf(bytes);
  const pageCount = source.getPageCount();
  for (const op of ops)
    assertInRange(
      op.kind === "source" ? op.sourcePage : op.sizeFrom,
      pageCount,
    );

  const output = await PDFDocument.create();
  const uniquePages = [
    ...new Set(
      ops.flatMap((op) => (op.kind === "source" ? [op.sourcePage] : [])),
    ),
  ];
  const batch = await output.copyPages(
    source,
    uniquePages.map((page) => page - 1),
  );
  // 同一源页第二次出现时必须单独复制——复用同一个页对象会让两处共享旋转等属性。
  const unused = new Map(
    uniquePages.map((page, index) => [page, batch[index]]),
  );

  for (const op of ops) {
    if (op.kind === "blank") {
      const blank = output.addPage(
        visibleSize(source.getPage(op.sizeFrom - 1)),
      );
      blank.setRotation(degrees(op.rotationDelta));
      continue;
    }
    const first = unused.get(op.sourcePage);
    unused.delete(op.sourcePage);
    const page =
      first ?? (await output.copyPages(source, [op.sourcePage - 1]))[0];
    // 叠加而非覆盖：扫描件常自带 /Rotate，直接写 delta 会把正向显示的页转歪。
    const base = normalizeQuarter(page.getRotation().angle);
    page.setRotation(degrees(normalizeQuarter(base + op.rotationDelta)));
    output.addPage(page);
  }
  return output.save();
}
