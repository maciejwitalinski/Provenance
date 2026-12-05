import { addMonths, isIsoDate, todayIso } from '../common/dates.js';
import { Asset } from './asset.entity.js';

export const WARRANTY_STATUSES = {
  active: 'active',
  expired: 'expired',
  unknown: 'unknown',
} as const;

export type WarrantyStatus = (typeof WARRANTY_STATUSES)[keyof typeof WARRANTY_STATUSES];

export interface WarrantyInfo {
  status: WarrantyStatus;
  purchaseDate: string | null;
  endsAt: string | null;
  months: number | null;
}

export const resolveWarrantyEnd = (asset: Asset): string | null => {
  if (asset.warrantyExpiresAt && isIsoDate(asset.warrantyExpiresAt)) {
    return asset.warrantyExpiresAt;
  }
  if (
    asset.purchaseDate &&
    isIsoDate(asset.purchaseDate) &&
    asset.warrantyMonths !== null &&
    asset.warrantyMonths > 0
  ) {
    return addMonths(asset.purchaseDate, asset.warrantyMonths);
  }
  return null;
};

export const describeWarranty = (asset: Asset): WarrantyInfo => {
  const endsAt = resolveWarrantyEnd(asset);
  const status: WarrantyStatus =
    endsAt === null
      ? WARRANTY_STATUSES.unknown
      : endsAt < todayIso()
        ? WARRANTY_STATUSES.expired
        : WARRANTY_STATUSES.active;
  return {
    status,
    purchaseDate: asset.purchaseDate,
    endsAt,
    months: asset.warrantyMonths,
  };
};