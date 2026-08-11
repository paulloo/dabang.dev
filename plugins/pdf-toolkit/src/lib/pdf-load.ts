import { EncryptedPDFError, PDFDocument } from "pdf-lib";

// 渲染路径走 pdf.js 而非 pdf-lib，但用户看到的文案必须一致，所以共用这几条。
export const ENCRYPTED_ERROR = "该 PDF 已加密，请先解除密码保护后再试。";
export const INVALID_ERROR = "无法解析该 PDF，文件可能已损坏。";
export const EMPTY_ERROR = "该 PDF 不含任何页面。";

export async function loadPdf(bytes: Uint8Array): Promise<PDFDocument> {
  try {
    const document = await PDFDocument.load(bytes);
    if (document.getPageCount() === 0) throw new Error(EMPTY_ERROR);
    return document;
  } catch (error) {
    if (error instanceof EncryptedPDFError) {
      throw new Error(ENCRYPTED_ERROR, { cause: error });
    }
    if (error instanceof Error && error.message === EMPTY_ERROR) throw error;
    throw new Error(INVALID_ERROR, { cause: error });
  }
}
