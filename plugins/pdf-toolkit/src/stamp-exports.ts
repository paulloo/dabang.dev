import type { WatermarkSettings } from "@repo/watermark-core/render";
import { download } from "./download";
import { pdfError } from "./lib/errors";
import type { RunWorker } from "./exports";
import {
  validatePageNumberOptions,
  type PageNumberOptions,
} from "./lib/page-number-options";
import { buildOutputName } from "./lib/pdf-batch";
import { validateWatermark } from "./lib/watermark-options";
import type {
  PageNumberPayload,
  PageNumberResult,
  WatermarkPayload,
  WatermarkResult,
} from "./protocol";

export async function exportWatermark(
  run: RunWorker,
  file: File,
  pages: number[],
  settings: WatermarkSettings,
  logo: File | null,
): Promise<void> {
  const invalid = validateWatermark(settings, logo !== null);
  if (invalid) throw pdfError(invalid);
  const fileBytes = await file.arrayBuffer();
  // Logo 只在 Logo 模式下传输：文字水印不需要解码一张用不到的图。
  const logoPayload =
    settings.source.kind === "logo" && logo
      ? { bytes: await logo.arrayBuffer(), type: logo.type }
      : null;
  const transfer = logoPayload ? [fileBytes, logoPayload.bytes] : [fileBytes];
  const result = await run<WatermarkPayload, WatermarkResult>(
    "watermark",
    { fileBytes, pages, settings, logo: logoPayload },
    undefined,
    transfer,
  );
  download(
    result.bytes,
    buildOutputName(file.name, "watermarked"),
    "application/pdf",
  );
}

export async function exportPageNumbers(
  run: RunWorker,
  file: File,
  pages: number[],
  options: PageNumberOptions,
): Promise<void> {
  const invalid = validatePageNumberOptions(options);
  if (invalid) throw pdfError(invalid);
  const fileBytes = await file.arrayBuffer();
  const result = await run<PageNumberPayload, PageNumberResult>(
    "page-numbers",
    { fileBytes, pages, options },
    undefined,
    [fileBytes],
  );
  download(
    result.bytes,
    buildOutputName(file.name, "numbered"),
    "application/pdf",
  );
}
