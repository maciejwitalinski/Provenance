import { Injectable } from '@nestjs/common';
import { Tool } from '@nestjs/mcp';
import type { CallToolResult } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { DOCUMENT_KINDS } from '../documents/document.entity.js';
import { toDocumentView, DocumentView } from '../documents/document.views.js';
import { DocumentsService, OcrOutcome } from '../documents/documents.service.js';

const addDocumentSchema = z.object({
  assetId: z.string().min(1).describe('Id of the asset this document belongs to'),
  fileName: z.string().min(1).describe('Original file name, e.g. "paragon-ibanez.jpg"'),
  mimeType: z.string().min(1).describe('MIME type, e.g. image/jpeg or application/pdf'),
  contentBase64: z.string().min(4).describe('Full file content encoded as base64'),
  kind: z
    .enum(DOCUMENT_KINDS)
    .nullish()
    .describe('Document category; defaults to "other"'),
  ocrText: z
    .string()
    .nullish()
    .describe('Pre-extracted text, e.g. from a receipt. When omitted and the file is an image, OCR runs automatically if tesseract is installed.'),
});

const readDocumentSchema = z.object({
  id: z.string().min(1).describe('Document id'),
  includeContent: z
    .boolean()
    .nullish()
    .describe('Include the file content: a native image block for images, base64 in JSON otherwise'),
});

@Injectable()
export class DocumentTools {
  constructor(private readonly documents: DocumentsService) {}

  @Tool({
    name: 'add_document',
    description:
      'Attach a document (receipt, warranty card, manual, photo) to an asset. The file is stored and its text indexed for full-text search; images are OCR-ed automatically when possible. Maximum size 25 MiB.',
    inputSchema: addDocumentSchema,
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  })
  async addDocument(
    input: z.infer<typeof addDocumentSchema>,
  ): Promise<{ document: DocumentView; ocr: OcrOutcome }> {
    const { document, ocr } = await this.documents.add(input);
    return { document: toDocumentView(document), ocr };
  }

  @Tool({
    name: 'read_document',
    description:
      'Get a document by id, optionally including its file content. For images the content is returned as a native image block so vision-capable agents can look at it, e.g. a receipt photo.',
    inputSchema: readDocumentSchema,
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  })
  async readDocument(input: z.infer<typeof readDocumentSchema>): Promise<DocumentView | CallToolResult> {
    const { document, content } = await this.documents.readContent(input.id);
    if (!input.includeContent) {
      return toDocumentView(document);
    }
    if (document.mimeType.startsWith('image/')) {
      return {
        content: [
          { type: 'text', text: JSON.stringify(toDocumentView(document)) },
          { type: 'image', data: content.toString('base64'), mimeType: document.mimeType },
        ],
      };
    }
    return { ...toDocumentView(document), contentBase64: content.toString('base64') };
  }

  @Tool({
    name: 'delete_document',
    description: 'Delete a document and remove its stored file.',
    inputSchema: z.object({ id: z.string().min(1).describe('Document id') }),
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false },
  })
  async deleteDocument(input: { id: string }): Promise<{ deleted: boolean; id: string }> {
    await this.documents.remove(input.id);
    return { deleted: true, id: input.id };
  }
}