import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ConfigService } from '@nestjs/config';
import { DataSource } from 'typeorm';
import { AssetsService } from '../assets/assets.service.js';
import { Asset } from '../assets/asset.entity.js';
import { Document } from '../documents/document.entity.js';
import { DocumentPage } from '../documents/document-page.entity.js';
import { DocumentsService } from '../documents/documents.service.js';
import { OcrService } from '../documents/ocr.service.js';
import { StorageService } from '../documents/storage.service.js';
import { SearchService } from '../search/search.service.js';

export interface TestContext {
  dataSource: DataSource;
  assets: AssetsService;
  documents: DocumentsService;
  search: SearchService;
  documentsDir: string;
  cleanup: () => Promise<void>;
}

const stubConfig = (values: Record<string, unknown>): ConfigService =>
  ({
    getOrThrow: <T>(key: string): T => {
      if (!(key in values)) {
        throw new Error(`Missing config key: ${key}`);
      }
      return values[key] as T;
    },
  }) as unknown as ConfigService;

export const createTestContext = async (): Promise<TestContext> => {
  const documentsDir = mkdtempSync(join(tmpdir(), 'assets-storage-test-'));
  const dataSource = new DataSource({
    type: 'better-sqlite3',
    database: ':memory:',
    entities: [Asset, Document, DocumentPage],
    synchronize: true,
  });
  await dataSource.initialize();
  const search = new SearchService(dataSource);
  await search.onModuleInit();
  const storage = new StorageService(stubConfig({ 'storage.documentsDir': documentsDir }));
  const ocr = new OcrService(stubConfig({ 'ocr.enabled': false, 'ocr.languages': 'eng' }));
  const documents = new DocumentsService(
    dataSource.getRepository(Document),
    dataSource.getRepository(DocumentPage),
    dataSource.getRepository(Asset),
    storage,
    ocr,
    search,
  );
  const assets = new AssetsService(dataSource.getRepository(Asset), documents, search);
  return {
    dataSource,
    assets,
    documents,
    search,
    documentsDir,
    cleanup: async () => {
      rmSync(documentsDir, { recursive: true, force: true });
      await dataSource.destroy();
    },
  };
};