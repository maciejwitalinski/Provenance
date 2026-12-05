import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, In } from 'typeorm';
import { basename } from 'node:path';
import { Asset } from '../assets/asset.entity.js';
import { SearchService } from '../search/search.service.js';
import { Document, DOCUMENT_KINDS, DocumentKind } from './document.entity.js';
import { DocumentPage } from './document-page.entity.js';
import { OcrService } from './ocr.service.js';
import { StorageService } from './storage.service.js';

export const MAX_DOCUMENT_BYTES = 25 * 1024 * 1024;

export interface AddDocumentPageInput {
  pageNumber?: number | null;
  contentBase64?: string | null;
  mimeType?: string | null;
  ocrText?: string | null;
}

export interface AddDocumentInput {
  assetId: string;
  fileName?: string | null;
  mimeType?: string | null;
  contentBase64?: string | null;
  kind?: DocumentKind | null;
  ocrText?: string | null;
  pages?: AddDocumentPageInput[] | null;
}

export const OCR_OUTCOMES = {
  done: 'done',
  skipped: 'skipped',
  failed: 'failed',
} as const;

export type OcrOutcome = (typeof OCR_OUTCOMES)[keyof typeof OCR_OUTCOMES];

export interface PageOcrOutcome {
  pageNumber: number;
  ocr: OcrOutcome;
}

export interface AddDocumentResult {
  document: Document;
  pages: DocumentPage[];
  ocr: OcrOutcome;
  pagesOcr: PageOcrOutcome[];
}

const decodeBase64 = (value: string): Buffer => {
  const normalized = value.replace(/\s+/g, '');
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(normalized) || normalized.length % 4 !== 0) {
    throw new BadRequestException('contentBase64 is not valid base64');
  }
  return Buffer.from(normalized, 'base64');
};

const decodeContent = (value: string | null | undefined, field: string): Buffer | null => {
  if (value === undefined || value === null) {
    return null;
  }
  const content = decodeBase64(value);
  if (content.byteLength === 0) {
    throw new BadRequestException(`${field} is empty`);
  }
  if (content.byteLength > MAX_DOCUMENT_BYTES) {
    throw new BadRequestException(`${field} exceeds ${MAX_DOCUMENT_BYTES} bytes`);
  }
  return content;
};

@Injectable()
export class DocumentsService {
  constructor(
    @InjectRepository(Document) private readonly documents: Repository<Document>,
    @InjectRepository(DocumentPage) private readonly pages: Repository<DocumentPage>,
    @InjectRepository(Asset) private readonly assets: Repository<Asset>,
    private readonly storage: StorageService,
    private readonly ocr: OcrService,
    private readonly search: SearchService,
  ) {}

  async add(input: AddDocumentInput): Promise<AddDocumentResult> {
    const asset = await this.assets.findOneBy({ id: input.assetId });
    if (!asset) {
      throw new NotFoundException(`Asset not found: ${input.assetId}`);
    }
    const kind = input.kind ?? 'other';
    if (!DOCUMENT_KINDS.includes(kind)) {
      throw new BadRequestException(`Invalid document kind: ${String(input.kind)}`);
    }
    const pagesInput = input.pages ?? [];
    const hasMainFile = input.contentBase64 !== undefined && input.contentBase64 !== null;
    if (!hasMainFile && pagesInput.length === 0) {
      throw new BadRequestException('Provide contentBase64 or pages');
    }
    const seenPageNumbers = new Set<number>();
    for (const [index, page] of pagesInput.entries()) {
      const pageNumber = page.pageNumber ?? index + 1;
      if (seenPageNumbers.has(pageNumber)) {
        throw new BadRequestException(`Duplicate pageNumber: ${pageNumber}`);
      }
      seenPageNumbers.add(pageNumber);
    }

    const document = hasMainFile
      ? await this.addMainFile(asset, input)
      : await this.documents.save(
          this.documents.create({
            assetId: asset.id,
            fileName: input.fileName?.trim() || null,
            mimeType: input.mimeType ?? null,
            kind,
            sizeBytes: null,
            storagePath: null,
            ocrText: input.ocrText?.trim() ? input.ocrText : null,
          }),
        );
    const ocr = await this.applyMainFileOcr(document);

    const pages: DocumentPage[] = [];
    const pagesOcr: PageOcrOutcome[] = [];
    for (const [index, pageInput] of pagesInput.entries()) {
      const pageNumber = pageInput.pageNumber ?? index + 1;
      const page = await this.addPage(asset.id, document.id, pageNumber, pageInput);
      pages.push(page);
      pagesOcr.push({ pageNumber, ocr: await this.applyPageOcr(page) });
    }

    await this.search.indexDocument(document, pages);
    return { document, pages, ocr, pagesOcr };
  }

  private async addMainFile(
    asset: Asset,
    input: AddDocumentInput,
  ): Promise<Document> {
    const content = decodeContent(input.contentBase64, 'contentBase64');
    if (!content) {
      throw new BadRequestException('Provide contentBase64 or pages');
    }
    if (!input.fileName?.trim()) {
      throw new BadRequestException('fileName is required when contentBase64 is provided');
    }
    const { storagePath, sizeBytes } = await this.storage.save(
      asset.id,
      input.fileName,
      content,
    );
    return this.documents.save(
      this.documents.create({
        assetId: asset.id,
        fileName: basename(input.fileName) || 'file',
        mimeType: input.mimeType ?? null,
        kind: input.kind ?? 'other',
        sizeBytes,
        storagePath,
        ocrText: input.ocrText?.trim() ? input.ocrText : null,
      }),
    );
  }

  private async addPage(
    assetId: string,
    documentId: string,
    pageNumber: number,
    input: AddDocumentPageInput,
  ): Promise<DocumentPage> {
    const content = decodeContent(input.contentBase64, `pages[${pageNumber}].contentBase64`);
    if (content && !input.mimeType) {
      throw new BadRequestException(
        `mimeType is required for page ${pageNumber} when contentBase64 is provided`,
      );
    }
    const stored = content
      ? await this.storage.save(assetId, `page-${pageNumber}`, content)
      : { storagePath: null, sizeBytes: null };
    return this.pages.save(
      this.pages.create({
        documentId,
        pageNumber,
        storagePath: stored.storagePath,
        mimeType: input.mimeType ?? null,
        sizeBytes: stored.sizeBytes,
        ocrText: input.ocrText?.trim() ? input.ocrText : null,
      }),
    );
  }

  private async applyMainFileOcr(document: Document): Promise<OcrOutcome> {
    if (document.ocrText) {
      return OCR_OUTCOMES.done;
    }
    if (!document.storagePath || !document.mimeType?.startsWith('image/')) {
      return OCR_OUTCOMES.skipped;
    }
    try {
      const text = await this.ocr.extract(this.storage.resolve(document.storagePath));
      if (!text) {
        return OCR_OUTCOMES.skipped;
      }
      document.ocrText = text;
      await this.documents.save(document);
      return OCR_OUTCOMES.done;
    } catch {
      return OCR_OUTCOMES.failed;
    }
  }

  private async applyPageOcr(page: DocumentPage): Promise<OcrOutcome> {
    if (page.ocrText) {
      return OCR_OUTCOMES.done;
    }
    if (!page.storagePath || !page.mimeType?.startsWith('image/')) {
      return OCR_OUTCOMES.skipped;
    }
    try {
      const text = await this.ocr.extract(this.storage.resolve(page.storagePath));
      if (!text) {
        return OCR_OUTCOMES.skipped;
      }
      page.ocrText = text;
      await this.pages.save(page);
      return OCR_OUTCOMES.done;
    } catch {
      return OCR_OUTCOMES.failed;
    }
  }

  async listByAsset(assetId: string): Promise<Document[]> {
    return this.documents.find({ where: { assetId }, order: { createdAt: 'DESC' } });
  }

  async listPages(documentIds: string[]): Promise<DocumentPage[]> {
    if (documentIds.length === 0) {
      return [];
    }
    return this.pages.find({
      where: { documentId: In(documentIds) },
      order: { documentId: 'ASC', pageNumber: 'ASC' },
    });
  }

  async getOrFail(id: string): Promise<Document> {
    const document = await this.documents.findOneBy({ id });
    if (!document) {
      throw new NotFoundException(`Document not found: ${id}`);
    }
    return document;
  }

  async findPage(documentId: string, pageNumber: number): Promise<DocumentPage> {
    const page = await this.pages.findOneBy({ documentId, pageNumber });
    if (!page) {
      throw new NotFoundException(`Page ${pageNumber} not found for document ${documentId}`);
    }
    return page;
  }

  async readContent(id: string): Promise<{ document: Document; content: Buffer }> {
    const document = await this.getOrFail(id);
    if (!document.storagePath) {
      throw new BadRequestException('Document has no stored file');
    }
    const content = await this.storage.read(document.storagePath);
    return { document, content };
  }

  async readPageContent(page: DocumentPage): Promise<Buffer> {
    if (!page.storagePath) {
      throw new BadRequestException(`Page ${page.pageNumber} has no stored file`);
    }
    return this.storage.read(page.storagePath);
  }

  async remove(id: string): Promise<void> {
    const document = await this.getOrFail(id);
    const pages = await this.pages.find({ where: { documentId: id } });
    if (document.storagePath) {
      await this.storage.remove(document.storagePath);
    }
    for (const page of pages) {
      if (page.storagePath) {
        await this.storage.remove(page.storagePath);
      }
    }
    await this.pages.delete({ documentId: id });
    await this.documents.delete(id);
    await this.search.unindexDocument(id);
  }
}