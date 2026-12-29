import { PDFName } from "pdf-lib";
import { loadPdf } from "./pdf-load";

export type StripPdfMetadataResult = {
  bytes: Uint8Array;
  removedFields: string[];
  hadXmpMetadata: boolean;
  originalBytes: number;
  outputBytes: number;
};

/**
 * Strips document-level PII metadata (Title, Author, Subject, Keywords,
 * Creator, Producer, CreationDate, ModDate) and removes any embedded Catalog
 * `/Metadata` XMP stream.
 */
export async function stripPdfMetadata(
  bytes: Uint8Array,
): Promise<StripPdfMetadataResult> {
  const doc = await loadPdf(bytes);
  const removedFields: string[] = [];

  if (doc.getTitle()) removedFields.push("title");
  if (doc.getAuthor()) removedFields.push("author");
  if (doc.getSubject()) removedFields.push("subject");
  if (doc.getKeywords()) removedFields.push("keywords");
  if (doc.getCreator()) removedFields.push("creator");
  if (doc.getProducer()) removedFields.push("producer");
  try {
    if (doc.getCreationDate()) removedFields.push("creationDate");
  } catch {
    removedFields.push("creationDate");
  }
  try {
    if (doc.getModificationDate()) removedFields.push("modificationDate");
  } catch {
    removedFields.push("modificationDate");
  }

  const metadataKey = PDFName.of("Metadata");
  const hadXmpMetadata = doc.catalog.has(metadataKey);
  if (hadXmpMetadata) {
    doc.catalog.delete(metadataKey);
    removedFields.push("xmpMetadata");
  }

  doc.setTitle("");
  doc.setAuthor("");
  doc.setSubject("");
  doc.setKeywords([]);
  doc.setCreator("");
  doc.setProducer("");

  // Remove the raw Info dictionary from the trailer so no timestamps/producers leak.
  const infoKey = PDFName.of("Info");
  if (doc.context.trailerInfo.Info) {
    delete doc.context.trailerInfo.Info;
  }
  if (doc.catalog.has(infoKey)) {
    doc.catalog.delete(infoKey);
  }

  const outputBytes = await doc.save({ updateFieldAppearances: false });
  return {
    bytes: outputBytes,
    removedFields,
    hadXmpMetadata,
    originalBytes: bytes.byteLength,
    outputBytes: outputBytes.byteLength,
  };
}
