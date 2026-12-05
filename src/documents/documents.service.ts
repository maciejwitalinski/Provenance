import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { basename } from 'node:path';
import { Asset } from '../assets/asset.entity.js';
import { SearchService } from '../search/search.service.js';
import { Document, DOCUMENT_KINDS, DocumentKind } from './document.entity.js';
import { OcrService } from './ocr.service.js';
import { StorageService } from './storage.service.js';

export const MAX_DOCUMENT_BYTES = 25 * 1024 * 1024;

export interface AddDocumentInput {
  assetId: string;
  fileName: string;
  mimeType: string;
  contentBase64: string;
  kind?: DocumentKind | null;
  ocrText?: string | null;
}

export type OcrOutcome = 'done' | 'skipped' | 'failed';

export interface AddDocumentResult {
  document: Document;
  ocr: OcrOutcome;
}

const decodeBase64 = (value: string): Buffer => {
  const normalized = value.replace(/\s+/g, '');
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(normalized) || normalized.length % 4 !== 0) {
    throw new BadRequestException('contentBase64 is not valid base64');
  }
  return Buffer.from(normalized, 'base64');
};

@Injectable()
export class DocumentsService {
  constructor(
    @InjectRepository(Document) private readonly documents: Repository<Document>,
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
    const content = decodeBase64(input.contentBase64);
    if (content.byteLength === 0) {
      throw new BadRequestException('Document content is empty');
    }
    if (content.byteLength > MAX_DOCUMENT_BYTES) {
      throw new BadRequestException(`Document exceeds ${MAX_DOCUMENT_BYTES} bytes`);
    }
    const { storagePath, sizeBytes } = await this.storage.save(asset.id, input.fileName, content);
    const document = await this.documents.save(
      this.documents.create({
        assetId: asset.id,
        fileName: basename(input.fileName) || 'file',
        mimeType: input.mimeType,
        kind,
        sizeBytes,
        storagePath,
        ocrText: input.ocrText?.trim() ? input.ocrText : null,
      }),
    );
    const ocr = await this.applyOcr(document);
    await this.search.indexDocument(document);
    return { document, ocr };
  }

  private async applyOcr(document: Document): Promise<OcrOutcome> {
    if (document.ocrText) {
      return 'done';
    }
    if (!document.mimeType.startsWith('image/')) {
      return 'skipped';
    }
    try {
      const text = await this.ocr.extract(this.storage.resolve(document.storagePath));
      if (!text) {
        return 'skipped';
      }
      document.ocrText = text;
      await this.documents.save(document);
      return 'done';
    } catch {
      return 'failed';
    }
  }

  async listByAsset(assetId: string): Promise<Document[]> {
    return this.documents.find({ where: { assetId }, order: { createdAt: 'DESC' } });
  }

  async getOrFail(id: string): Promise<Document> {
    const document = await this.documents.findOneBy({ id });
    if (!document) {
      throw new NotFoundException(`Document not found: ${id}`);
    }
    return document;
  }

  async readContent(id: string): Promise<{ document: Document; content: Buffer }> {
    const document = await this.getOrFail(id);
    const content = await this.storage.read(document.storagePath);
    return { document, content };
  }

  async remove(id: string): Promise<void> {
    const document = await this.getOrFail(id);
    await this.storage.remove(document.storagePath);
    await this.documents.delete(id);
    await this.search.unindexDocument(id);
  }
}