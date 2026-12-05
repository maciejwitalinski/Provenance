import { Document } from './document.entity.js';
import { DocumentPage } from './document-page.entity.js';

export interface DocumentPageView {
  id: string;
  pageNumber: number;
  mimeType: string | null;
  sizeBytes: number | null;
  ocrText: string | null;
  createdAt: Date;
}

export interface DocumentView {
  id: string;
  assetId: string;
  fileName: string | null;
  mimeType: string | null;
  kind: string;
  sizeBytes: number | null;
  ocrText: string | null;
  pages: DocumentPageView[];
  createdAt: Date;
}

export const toDocumentPageView = (page: DocumentPage): DocumentPageView => ({
  id: page.id,
  pageNumber: page.pageNumber,
  mimeType: page.mimeType,
  sizeBytes: page.sizeBytes,
  ocrText: page.ocrText,
  createdAt: page.createdAt,
});

export const toDocumentView = (document: Document, pages: DocumentPage[] = []): DocumentView => ({
  id: document.id,
  assetId: document.assetId,
  fileName: document.fileName,
  mimeType: document.mimeType,
  kind: document.kind,
  sizeBytes: document.sizeBytes,
  ocrText: document.ocrText,
  pages: pages.map(toDocumentPageView),
  createdAt: document.createdAt,
});