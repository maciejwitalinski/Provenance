import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { isIsoDate } from '../common/dates.js';
import { toDocumentView } from '../documents/document.views.js';
import { DocumentsService } from '../documents/documents.service.js';
import { SearchService } from '../search/search.service.js';
import { Asset } from './asset.entity.js';
import { AssetDetail, toAssetView } from './asset.views.js';

export interface CreateAssetInput {
  name: string;
  type?: string | null;
  description?: string | null;
  notes?: string | null;
  purchaseDate?: string | null;
  warrantyMonths?: number | null;
  warrantyExpiresAt?: string | null;
  serialNumber?: string | null;
  barcode?: string | null;
  location?: string | null;
  parentId?: string | null;
  tags?: string[] | null;
  metadata?: Record<string, unknown> | null;
}

export type UpdateAssetInput = {
  [K in keyof CreateAssetInput]?: CreateAssetInput[K] | null;
};

export interface ListAssetsFilter {
  query?: string | null;
  type?: string | null;
  tag?: string | null;
  parentId?: string | null;
  limit?: number | null;
  offset?: number | null;
}

export interface PagedAssets {
  items: Asset[];
  total: number;
}

const normalizeText = (value: string | null | undefined): string | null => value?.trim() || null;

const normalizeTags = (tags: string[] | null | undefined): string[] =>
  (tags ?? []).map((tag) => tag.trim()).filter(Boolean);

const normalizeDate = (value: string | null | undefined, field: string): string | null => {
  const trimmed = value?.trim();
  if (!trimmed) {
    return null;
  }
  if (!isIsoDate(trimmed)) {
    throw new BadRequestException(`${field} must be an ISO date (YYYY-MM-DD)`);
  }
  return trimmed;
};

const normalizeWarrantyMonths = (value: number | null | undefined): number | null => {
  if (value === undefined || value === null) {
    return null;
  }
  if (!Number.isInteger(value) || value <= 0) {
    throw new BadRequestException('warrantyMonths must be a positive integer');
  }
  return value;
};

@Injectable()
export class AssetsService {
  constructor(
    @InjectRepository(Asset) private readonly assets: Repository<Asset>,
    private readonly documents: DocumentsService,
    private readonly search: SearchService,
  ) {}

  async create(input: CreateAssetInput): Promise<Asset> {
    const name = input.name?.trim();
    if (!name) {
      throw new BadRequestException('name is required');
    }
    const parentId = normalizeText(input.parentId);
    if (parentId) {
      await this.getOrFail(parentId);
    }
    const asset = await this.assets.save(
      this.assets.create({
        name,
        type: normalizeText(input.type) ?? 'item',
        description: normalizeText(input.description),
        notes: normalizeText(input.notes),
        purchaseDate: normalizeDate(input.purchaseDate, 'purchaseDate'),
        warrantyMonths: normalizeWarrantyMonths(input.warrantyMonths),
        warrantyExpiresAt: normalizeDate(input.warrantyExpiresAt, 'warrantyExpiresAt'),
        serialNumber: normalizeText(input.serialNumber),
        barcode: normalizeText(input.barcode),
        location: normalizeText(input.location),
        parentId,
        tags: normalizeTags(input.tags),
        metadata: input.metadata ?? null,
      }),
    );
    await this.search.indexAsset(asset);
    return asset;
  }

  async update(id: string, patch: UpdateAssetInput): Promise<Asset> {
    const asset = await this.getOrFail(id);
    if (patch.name !== undefined) {
      const name = patch.name?.trim();
      if (!name) {
        throw new BadRequestException('name cannot be empty');
      }
      asset.name = name;
    }
    if (patch.type !== undefined) {
      asset.type = normalizeText(patch.type) ?? 'item';
    }
    if (patch.description !== undefined) {
      asset.description = normalizeText(patch.description);
    }
    if (patch.notes !== undefined) {
      asset.notes = normalizeText(patch.notes);
    }
    if (patch.purchaseDate !== undefined) {
      asset.purchaseDate = normalizeDate(patch.purchaseDate, 'purchaseDate');
    }
    if (patch.warrantyMonths !== undefined) {
      asset.warrantyMonths = normalizeWarrantyMonths(patch.warrantyMonths);
    }
    if (patch.warrantyExpiresAt !== undefined) {
      asset.warrantyExpiresAt = normalizeDate(patch.warrantyExpiresAt, 'warrantyExpiresAt');
    }
    if (patch.serialNumber !== undefined) {
      asset.serialNumber = normalizeText(patch.serialNumber);
    }
    if (patch.barcode !== undefined) {
      asset.barcode = normalizeText(patch.barcode);
    }
    if (patch.location !== undefined) {
      asset.location = normalizeText(patch.location);
    }
    if (patch.parentId !== undefined) {
      const parentId = normalizeText(patch.parentId);
      if (parentId) {
        if (parentId === id) {
          throw new BadRequestException('An asset cannot be its own parent');
        }
        await this.getOrFail(parentId);
        await this.assertNoCycle(id, parentId);
      }
      asset.parentId = parentId;
    }
    if (patch.tags !== undefined) {
      asset.tags = normalizeTags(patch.tags);
    }
    if (patch.metadata !== undefined) {
      asset.metadata = patch.metadata;
    }
    const saved = await this.assets.save(asset);
    await this.search.indexAsset(saved);
    return saved;
  }

  async getOrFail(id: string): Promise<Asset> {
    const asset = await this.assets.findOneBy({ id });
    if (!asset) {
      throw new NotFoundException(`Asset not found: ${id}`);
    }
    return asset;
  }

  async getDetail(id: string): Promise<AssetDetail> {
    const asset = await this.getOrFail(id);
    const [parts, documents, parent] = await Promise.all([
      this.findChildren(id),
      this.documents.listByAsset(id),
      asset.parentId ? this.assets.findOneBy({ id: asset.parentId }) : Promise.resolve(null),
    ]);
    const pages = await this.documents.listPages(documents.map((document) => document.id));
    const pagesByDocument = new Map<string, typeof pages>();
    for (const page of pages) {
      const list = pagesByDocument.get(page.documentId) ?? [];
      list.push(page);
      pagesByDocument.set(page.documentId, list);
    }
    return {
      asset: toAssetView(asset),
      parts: parts.map(toAssetView),
      parent: parent ? { id: parent.id, name: parent.name } : null,
      documents: documents.map((document) =>
        toDocumentView(
          document,
          pagesByDocument.get(document.id) ?? [],
        ),
      ),
    };
  }

  async findChildren(parentId: string): Promise<Asset[]> {
    return this.assets.find({ where: { parentId }, order: { name: 'ASC' } });
  }

  async findByBarcode(barcode: string): Promise<Asset[]> {
    const trimmed = barcode?.trim();
    if (!trimmed) {
      return [];
    }
    return this.assets.find({ where: { barcode: trimmed }, order: { createdAt: 'DESC' } });
  }

  async list(filter: ListAssetsFilter): Promise<PagedAssets> {
    const builder = this.assets.createQueryBuilder('asset');
    const query = filter.query?.trim();
    if (query) {
      builder.andWhere('(asset.name LIKE :query OR asset.description LIKE :query)', {
        query: `%${query}%`,
      });
    }
    const type = filter.type?.trim();
    if (type) {
      builder.andWhere('asset.type = :type', { type });
    }
    const tag = filter.tag?.trim();
    if (tag) {
      builder.andWhere('asset.tags LIKE :tag', { tag: `%"${tag}"%` });
    }
    if (filter.parentId !== undefined) {
      if (filter.parentId === null) {
        builder.andWhere('asset.parentId IS NULL');
      } else {
        builder.andWhere('asset.parentId = :parentId', { parentId: filter.parentId });
      }
    }
    builder.orderBy('asset.createdAt', 'DESC');
    const total = await builder.getCount();
    const limit = Math.min(Math.max(filter.limit ?? 50, 1), 200);
    const offset = Math.max(filter.offset ?? 0, 0);
    const items = await builder.skip(offset).take(limit).getMany();
    return { items, total };
  }

  async remove(id: string, cascade: boolean): Promise<void> {
    await this.getOrFail(id);
    const subtree = await this.collectSubtreeIds(id);
    const documents = await Promise.all(subtree.map((assetId) => this.documents.listByAsset(assetId)));
    const documentCount = documents.flat().length;
    if (!cascade && (subtree.length > 1 || documentCount > 0)) {
      throw new BadRequestException(
        `Asset has ${subtree.length - 1} part(s) and ${documentCount} document(s); pass cascade=true to delete the whole subtree`,
      );
    }
    for (const assetId of subtree) {
      for (const document of await this.documents.listByAsset(assetId)) {
        await this.documents.remove(document.id);
      }
      await this.assets.delete({ id: assetId });
      await this.search.unindexAsset(assetId);
    }
  }

  private async collectSubtreeIds(rootId: string): Promise<string[]> {
    const visited = new Set<string>();
    const queue = [rootId];
    while (queue.length > 0) {
      const current = queue.shift() as string;
      if (visited.has(current)) {
        continue;
      }
      visited.add(current);
      const children = await this.assets.find({
        where: { parentId: current },
        select: ['id'],
      });
      queue.push(...children.map((child) => child.id));
    }
    return [...visited];
  }

  private async assertNoCycle(assetId: string, newParentId: string): Promise<void> {
    let currentId: string | null = newParentId;
    const seen = new Set<string>();
    while (currentId) {
      if (currentId === assetId) {
        throw new BadRequestException('Circular parent relationship');
      }
      if (seen.has(currentId)) {
        break;
      }
      seen.add(currentId);
      const parent = await this.assets.findOneBy({ id: currentId });
      currentId = parent?.parentId ?? null;
    }
  }
}