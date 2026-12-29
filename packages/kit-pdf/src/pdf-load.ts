import { PdfToolkitError, pdfError } from "./errors";
import { EncryptedPDFError, PDFDocument } from "pdf-lib";

export async function loadPdf(bytes: Uint8Array): Promise<PDFDocument> {
  try {
    const document = await PDFDocument.load(bytes);
    if (document.getPageCount() === 0) throw pdfError({ code: "empty" });
    return document;
  } catch (error) {
    if (error instanceof EncryptedPDFError) {
      throw pdfError({ code: "encrypted" }, error);
    }
    if (error instanceof PdfToolkitError && error.detail.code === "empty")
      throw error;
    throw pdfError({ code: "invalid" }, error);
  }
}
