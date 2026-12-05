import { Injectable } from '@nestjs/common';
import { Tool } from '@nestjs/mcp';
import type { CallToolResult } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { DOCUMENT_KINDS } from '../documents/document.entity.js';
import {
  DocumentView,
  toDocumentPageView,
  toDocumentView,
} from '../documents/document.views.js';
import { DocumentsService, OcrOutcome, PageOcrOutcome } from '../documents/documents.service.js';

const addDocumentPageSchema = z.object({
  pageNumber: z
    .number()
    .int()
    .positive()
    .nullish()
    .describe('1-based page number; defaults to the position of the page in the pages array'),
  contentBase64: z.string().nullish().describe('Page image as base64, e.g. a scan of the page'),
  mimeType: z
    .string()
    .nullish()
    .describe('Required when contentBase64 is provided, e.g. image/png'),
  ocrText: z.string().nullish().describe('Text extracted from this page, e.g. by the agent'),
});

const addDocumentSchema = z
  .object({
    assetId: z.string().min(1).describe('Id of the asset this document belongs to'),
    fileName: z
      .string()
      .nullish()
      .describe('File name, e.g. "instrukcja.pdf"; required when contentBase64 is provided'),
    mimeType: z.string().nullish().describe('MIME type of the main file, e.g. application/pdf'),
    contentBase64: z
      .string()
      .nullish()
      .describe('Main file content as base64; provide this or pages (or both)'),
    kind: z.enum(DOCUMENT_KINDS).nullish().describe('Document category; defaults to "other"'),
    ocrText: z
      .string()
      .nullish()
      .describe('Pre-extracted text for the document as a whole; images are OCR-ed automatically when possible'),
    pages: z
      .array(addDocumentPageSchema)
      .nullish()
      .describe('Pages of a multi-page document, in order; each page can carry an image, extracted text, or both'),
  })
  .refine((input) => input.contentBase64 != null || (input.pages?.length ?? 0) > 0, {
    message: 'Provide contentBase64 or pages',
  });

const readDocumentSchema = z.object({
  id: z.string().min(1).describe('Document id'),
  includeContent: z
    .boolean()
    .nullish()
    .describe('Include the file content: a native image block for images, base64 in JSON otherwise'),
  page: z
    .number()
    .int()
    .positive()
    .nullish()
    .describe('Read a specific page of a multi-page document instead of the main file'),
});

interface ReadDocumentPayload {
  document: DocumentView;
  page?: ReturnType<typeof toDocumentPageView>;
  contentBase64?: string;
}

@Injectable()
export class DocumentTools {
  constructor(private readonly documents: DocumentsService) {}

  @Tool({
    name: 'add_document',
    description:
      'Attach a document (receipt, warranty card, manual, photo) to an asset. Provide a single file via contentBase64, a multi-page document via pages (in order; each page can carry an image and/or extracted text), or both. The text is indexed for full-text search; images are OCR-ed automatically when possible. Maximum size per file 25 MiB.',
    inputSchema: addDocumentSchema,
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  })
  async addDocument(
    input: z.infer<typeof addDocumentSchema>,
  ): Promise<{
    document: DocumentView;
    pages: ReturnType<typeof toDocumentPageView>[];
    ocr: OcrOutcome;
    pagesOcr: PageOcrOutcome[];
  }> {
    const { document, pages, ocr, pagesOcr } = await this.documents.add(input);
    return {
      document: toDocumentView(document, pages),
      pages: pages.map(toDocumentPageView),
      ocr,
      pagesOcr,
    };
  }

  @Tool({
    name: 'read_document',
    description:
      'Get a document by id with its pages and OCR text, optionally including file content: the main file, or one specific page with the page parameter. Image content is returned as a native image block so vision-capable agents can look at it.',
    inputSchema: readDocumentSchema,
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  })
  async readDocument(
    input: z.infer<typeof readDocumentSchema>,
  ): Promise<ReadDocumentPayload | CallToolResult> {
    if (input.page) {
      const document = await this.documents.getOrFail(input.id);
      const page = await this.documents.findPage(input.id, input.page);
      const allPages = await this.documents.listPages([input.id]);
      const payload: ReadDocumentPayload = {
        document: toDocumentView(document, allPages),
        page: toDocumentPageView(page),
      };
      if (!input.includeContent) {
        return payload;
      }
      const content = await this.documents.readPageContent(page);
      return this.withContent(payload, page.mimeType, content);
    }

    const { document, content } = await this.documents.readContent(input.id);
    const allPages = await this.documents.listPages([input.id]);
    const payload: ReadDocumentPayload = { document: toDocumentView(document, allPages) };
    if (!input.includeContent) {
      return payload;
    }
    return this.withContent(payload, document.mimeType, content);
  }

  private withContent(
    payload: ReadDocumentPayload,
    mimeType: string | null,
    content: Buffer,
  ): ReadDocumentPayload | CallToolResult {
    if (mimeType?.startsWith('image/')) {
      return {
        content: [
          { type: 'text', text: JSON.stringify(payload) },
          { type: 'image', data: content.toString('base64'), mimeType },
        ],
      };
    }
    return { ...payload, contentBase64: content.toString('base64') };
  }

  @Tool({
    name: 'delete_document',
    description: 'Delete a document, its pages and their stored files.',
    inputSchema: z.object({ id: z.string().min(1).describe('Document id') }),
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false },
  })
  async deleteDocument(input: { id: string }): Promise<{ deleted: boolean; id: string }> {
    await this.documents.remove(input.id);
    return { deleted: true, id: input.id };
  }
}