import { DocumentView } from '../documents/document.views.js';
import { Asset } from './asset.entity.js';
import { describeWarranty, WarrantyInfo } from './warranty.js';

export interface AssetView {
  id: string;
  name: string;
  type: string;
  description: string | null;
  notes: string | null;
  purchaseDate: string | null;
  warrantyMonths: number | null;
  warrantyExpiresAt: string | null;
  warranty: WarrantyInfo;
  serialNumber: string | null;
  barcode: string | null;
  location: string | null;
  parentId: string | null;
  tags: string[];
  metadata: Record<string, unknown> | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface AssetDetail {
  asset: AssetView;
  parts: AssetView[];
  parent: { id: string; name: string } | null;
  documents: DocumentView[];
}

export const toAssetView = (asset: Asset): AssetView => ({
  id: asset.id,
  name: asset.name,
  type: asset.type,
  description: asset.description,
  notes: asset.notes,
  purchaseDate: asset.purchaseDate,
  warrantyMonths: asset.warrantyMonths,
  warrantyExpiresAt: asset.warrantyExpiresAt,
  warranty: describeWarranty(asset),
  serialNumber: asset.serialNumber,
  barcode: asset.barcode,
  location: asset.location,
  parentId: asset.parentId,
  tags: asset.tags,
  metadata: asset.metadata,
  createdAt: asset.createdAt,
  updatedAt: asset.updatedAt,
});