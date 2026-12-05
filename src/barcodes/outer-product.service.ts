import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

const OPEN_FOOD_FACTS_URL = 'https://world.openfoodfacts.org/api/v2/product';
const REQUEST_TIMEOUT_MS = 5000;
const USER_AGENT = 'provenance-mcp/0.1 (household asset registry)';

export interface OuterProduct {
  name: string | null;
  brand: string | null;
  quantity: string | null;
  categories: string[];
  imageUrl: string | null;
}

export const OUTER_LOOKUP_SOURCES = {
  openfoodfacts: 'openfoodfacts',
  disabled: 'disabled',
  unavailable: 'unavailable',
} as const;

export type OuterLookupSource = (typeof OUTER_LOOKUP_SOURCES)[keyof typeof OUTER_LOOKUP_SOURCES];

export interface OuterLookupResult {
  source: OuterLookupSource;
  product: OuterProduct | null;
}

export const normalizeOffProduct = (data: unknown): OuterProduct | null => {
  if (typeof data !== 'object' || data === null) {
    return null;
  }
  const payload = data as { status?: number; product?: Record<string, unknown> };
  if (payload.status !== 1 || typeof payload.product !== 'object' || payload.product === null) {
    return null;
  }
  const product = payload.product;
  const text = (value: unknown): string | null =>
    typeof value === 'string' && value.trim() ? value.trim() : null;
  const categories = Array.isArray(product.categories_tags)
    ? product.categories_tags.filter((tag): tag is string => typeof tag === 'string').slice(0, 5)
    : [];
  return {
    name: text(product.product_name),
    brand: text(product.brands),
    quantity: text(product.quantity),
    categories,
    imageUrl: text(product.image_front_url),
  };
};

@Injectable()
export class OuterProductService {
  constructor(private readonly config: ConfigService) {}

  async lookup(barcode: string): Promise<OuterLookupResult> {
    if (!this.config.getOrThrow<boolean>('barcode.outerEnabled')) {
      return { source: OUTER_LOOKUP_SOURCES.disabled, product: null };
    }
    try {
      const response = await fetch(
        `${OPEN_FOOD_FACTS_URL}/${encodeURIComponent(barcode)}.json`,
        {
          headers: { 'User-Agent': USER_AGENT },
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        },
      );
      if (response.status === 404) {
        return { source: OUTER_LOOKUP_SOURCES.openfoodfacts, product: null };
      }
      if (!response.ok) {
        return { source: OUTER_LOOKUP_SOURCES.unavailable, product: null };
      }
      return { source: OUTER_LOOKUP_SOURCES.openfoodfacts, product: normalizeOffProduct(await response.json()) };
    } catch {
      return { source: OUTER_LOOKUP_SOURCES.unavailable, product: null };
    }
  }
}