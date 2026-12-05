import { Injectable, OnModuleInit } from '@nestjs/common';
import { DataSource, In } from 'typeorm';
import { Asset } from '../assets/asset.entity.js';
import { Document } from '../documents/document.entity.js';
import { DocumentPage } from '../documents/document-page.entity.js';
import { buildMatchExpression } from './query.js';

export interface AssetSearchHit {
  id: string;
  name: string;
  type: string;
  snippet: string;
}

export interface DocumentSearchHit {
  id: string;
  assetId: string;
  assetName: string | null;
  fileName: string | null;
  pageNumber: number;
  snippet: string;
}

export interface SearchResults {
  query: string;
  assets: AssetSearchHit[];
  documents: DocumentSearchHit[];
}

interface AssetSearchRow {
  id: string;
  snippet: string;
}

interface DocumentSearchRow {
  id: string;
  asset_id: string;
  page_number: number;
  snippet: string;
}

const DOCUMENT_SEARCH_COLUMNS = ['document_id', 'asset_id', 'page_number', 'text'];

@Injectable()
export class SearchService implements OnModuleInit {
  constructor(private readonly dataSource: DataSource) {}

  async onModuleInit(): Promise<void> {
    await this.ensureSchema();
  }

  async ensureSchema(): Promise<void> {
    await this.dataSource.query(
      'CREATE VIRTUAL TABLE IF NOT EXISTS asset_search USING fts5(asset_id UNINDEXED, name, body)',
    );
    const columns = await this.dataSource.query<{ name: string }[]>(
      "SELECT name FROM pragma_table_info('document_search')",
    );
    const names = columns.map((column) => column.name);
    if (names.length === 0) {
      await this.createDocumentSearch();
      return;
    }
    const outdated =
      names.length !== DOCUMENT_SEARCH_COLUMNS.length ||
      DOCUMENT_SEARCH_COLUMNS.some((column) => !names.includes(column));
    if (outdated) {
      await this.dataSource.query('DROP TABLE document_search');
      await this.createDocumentSearch();
      await this.rebuild();
    }
  }

  private async createDocumentSearch(): Promise<void> {
    await this.dataSource.query(
      'CREATE VIRTUAL TABLE document_search USING fts5(document_id UNINDEXED, asset_id UNINDEXED, page_number UNINDEXED, text)',
    );
  }

  async rebuild(): Promise<void> {
    const [assets, documents, pages] = await Promise.all([
      this.dataSource.getRepository(Asset).find(),
      this.dataSource.getRepository(Document).find(),
      this.dataSource.getRepository(DocumentPage).find(),
    ]);
    const pagesByDocument = new Map<string, DocumentPage[]>();
    for (const page of pages) {
      const list = pagesByDocument.get(page.documentId) ?? [];
      list.push(page);
      pagesByDocument.set(page.documentId, list);
    }
    for (const asset of assets) {
      await this.indexAsset(asset);
    }
    for (const document of documents) {
      await this.indexDocument(
        document,
        pagesByDocument.get(document.id) ?? [],
      );
    }
  }

  async indexAsset(asset: Asset): Promise<void> {
    await this.dataSource.query('DELETE FROM asset_search WHERE asset_id = ?', [asset.id]);
    const body = [
      asset.description,
      asset.notes,
      asset.tags.join(' '),
      asset.serialNumber,
      asset.barcode,
      asset.location,
    ]
      .filter((part): part is string => Boolean(part))
      .join('\n');
    await this.dataSource.query(
      'INSERT INTO asset_search(asset_id, name, body) VALUES (?, ?, ?)',
      [asset.id, asset.name, body],
    );
  }

  async unindexAsset(assetId: string): Promise<void> {
    await this.dataSource.query('DELETE FROM asset_search WHERE asset_id = ?', [assetId]);
    await this.dataSource.query('DELETE FROM document_search WHERE asset_id = ?', [assetId]);
  }

  async indexDocument(document: Document, pages: DocumentPage[] = []): Promise<void> {
    await this.dataSource.query('DELETE FROM document_search WHERE document_id = ?', [
      document.id,
    ]);
    const documentText = [document.fileName, document.ocrText]
      .filter((part): part is string => Boolean(part))
      .join('\n');
    const rows: Array<[string, string, number, string]> = [];
    if (documentText) {
      rows.push([document.id, document.assetId, 0, documentText]);
    }
    for (const page of pages) {
      if (page.ocrText?.trim()) {
        rows.push([document.id, document.assetId, page.pageNumber, page.ocrText]);
      }
    }
    for (const row of rows) {
      await this.dataSource.query(
        'INSERT INTO document_search(document_id, asset_id, page_number, text) VALUES (?, ?, ?, ?)',
        row,
      );
    }
  }

  async unindexDocument(documentId: string): Promise<void> {
    await this.dataSource.query('DELETE FROM document_search WHERE document_id = ?', [
      documentId,
    ]);
  }

  async search(rawQuery: string, limit = 10): Promise<SearchResults> {
    const match = buildMatchExpression(rawQuery);
    if (!match) {
      return { query: rawQuery, assets: [], documents: [] };
    }
    const capped = Math.min(Math.max(limit, 1), 50);
    const [assetRows, documentRows] = await Promise.all([
      this.dataSource.query<AssetSearchRow[]>(
        `SELECT s.asset_id AS id,
                snippet(asset_search, 2, '[', ']', '...', 8) AS snippet
         FROM asset_search s
         WHERE asset_search MATCH ?
         ORDER BY bm25(asset_search)
         LIMIT ?`,
        [match, capped],
      ),
      this.dataSource.query<DocumentSearchRow[]>(
        `SELECT s.document_id AS id,
                s.asset_id AS asset_id,
                s.page_number AS page_number,
                snippet(document_search, 3, '[', ']', '...', 8) AS snippet
         FROM document_search s
         WHERE document_search MATCH ?
         ORDER BY bm25(document_search)
         LIMIT ?`,
        [match, capped],
      ),
    ]);
    const [assets, documents] = await Promise.all([
      this.loadAssets(assetRows),
      this.loadDocuments(documentRows),
    ]);
    return { query: rawQuery, assets, documents };
  }

  private async loadAssets(rows: AssetSearchRow[]): Promise<AssetSearchHit[]> {
    if (rows.length === 0) {
      return [];
    }
    const assets = await this.dataSource
      .getRepository(Asset)
      .find({ where: { id: In(rows.map((row) => row.id)) } });
    const byId = new Map(assets.map((asset) => [asset.id, asset]));
    return rows.flatMap((row) => {
      const asset = byId.get(row.id);
      return asset
        ? [{ id: asset.id, name: asset.name, type: asset.type, snippet: row.snippet }]
        : [];
    });
  }

  private async loadDocuments(rows: DocumentSearchRow[]): Promise<DocumentSearchHit[]> {
    if (rows.length === 0) {
      return [];
    }
    const documentIds = [...new Set(rows.map((row) => row.id))];
    const [documents, assets] = await Promise.all([
      this.dataSource.getRepository(Document).find({ where: { id: In(documentIds) } }),
      this.dataSource
        .getRepository(Asset)
        .find({ where: { id: In([...new Set(rows.map((row) => row.asset_id))]) } }),
    ]);
    const fileNameById = new Map(documents.map((document) => [document.id, document.fileName]));
    const nameByAssetId = new Map(assets.map((asset) => [asset.id, asset.name]));
    return rows.map((row) => ({
      id: row.id,
      assetId: row.asset_id,
      assetName: nameByAssetId.get(row.asset_id) ?? null,
      fileName: fileNameById.get(row.id) ?? null,
      pageNumber: row.page_number,
      snippet: row.snippet,
    }));
  }
}