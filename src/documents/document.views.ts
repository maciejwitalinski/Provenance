import { Document } from './document.entity.js';

export interface DocumentView {
  id: string;
  assetId: string;
  fileName: string;
  mimeType: string;
  kind: string;
  sizeBytes: number;
  ocrText: string | null;
  createdAt: Date;
}

export const toDocumentView = (document: Document): DocumentView => ({
  id: document.id,
  assetId: document.assetId,
  fileName: document.fileName,
  mimeType: document.mimeType,
  kind: document.kind,
  sizeBytes: document.sizeBytes,
  ocrText: document.ocrText,
  createdAt: document.createdAt,
});