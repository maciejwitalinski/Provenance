import { Injectable } from '@nestjs/common';
import { Tool } from '@nestjs/mcp';
import { z } from 'zod';
import { AssetsService } from '../assets/assets.service.js';
import { AssetDetail, AssetView, toAssetView } from '../assets/asset.views.js';

const idSchema = z.string().min(1).describe('Asset id');

const createAssetSchema = z.object({
  name: z
    .string()
    .min(1)
    .describe('Asset name, e.g. "Ibanez AS53C" or "Home-built drone"'),
  type: z
    .string()
    .min(1)
    .nullish()
    .describe('Category such as drone, guitar, laptop, tool, appliance; defaults to "item"'),
  description: z.string().nullish().describe('Free-form description'),
  notes: z.string().nullish().describe('Free-form notes, e.g. maintenance history or modifications'),
  purchaseDate: z.string().nullish().describe('Purchase date as ISO date YYYY-MM-DD'),
  warrantyMonths: z
    .number()
    .int()
    .positive()
    .nullish()
    .describe('Warranty length in months; the end date is computed from purchaseDate when warrantyExpiresAt is absent'),
  warrantyExpiresAt: z.string().nullish().describe('Explicit warranty end date as ISO date YYYY-MM-DD'),
  serialNumber: z.string().nullish().describe('Serial number, if any'),
  barcode: z
    .string()
    .nullish()
    .describe('Product barcode (EAN/UPC/GTIN) printed on the packaging or rating plate'),
  location: z.string().nullish().describe('Where the asset is kept, e.g. "shelf in the garage"'),
  parentId: z
    .string()
    .nullish()
    .describe('Id of the parent asset; use this to register parts and components of a bigger asset'),
  tags: z.array(z.string()).nullish().describe('Free-form tags for filtering'),
  metadata: z
    .record(z.string(), z.unknown())
    .nullish()
    .describe('Arbitrary extra attributes, e.g. {"propellers": "5x4.5", "frame": "250"}'),
});

const updateAssetSchema = createAssetSchema.partial().extend({ id: idSchema });

const deleteAssetSchema = z.object({
  id: idSchema,
  cascade: z
    .boolean()
    .nullish()
    .describe('Delete the asset together with its parts (whole subtree) and documents; without it the call fails when parts or documents exist'),
});

const listAssetsSchema = z.object({
  query: z.string().nullish().describe('Substring matched against name and description'),
  type: z.string().nullish().describe('Filter by category, e.g. "drone"'),
  tag: z.string().nullish().describe('Filter by tag'),
  parentId: z
    .string()
    .nullish()
    .describe('Filter by parent: pass an asset id for its parts, null for top-level assets only, omit to skip this filter'),
  limit: z.number().int().positive().max(200).nullish().describe('Page size, default 50'),
  offset: z.number().int().min(0).nullish().describe('Items to skip, default 0'),
});

const getAssetSchema = z.object({ id: idSchema });

@Injectable()
export class AssetTools {
  constructor(private readonly assets: AssetsService) {}

  @Tool({
    name: 'create_asset',
    description:
      'Create an asset: a device, gadget or possession (drone, guitar, laptop, tool...). Register parts and components by passing parentId of the parent asset. Store purchaseDate, warrantyMonths/warrantyExpiresAt, serialNumber and barcode here so questions like "when was it bought and is the warranty still valid?" can be answered later.',
    inputSchema: createAssetSchema,
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  })
  async createAsset(input: z.infer<typeof createAssetSchema>): Promise<AssetView> {
    return toAssetView(await this.assets.create(input));
  }

  @Tool({
    name: 'update_asset',
    description:
      'Update fields of an existing asset. Only provided fields change; pass null to clear an optional field.',
    inputSchema: updateAssetSchema,
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  })
  async updateAsset(input: z.infer<typeof updateAssetSchema>): Promise<AssetView> {
    const { id, ...patch } = input;
    return toAssetView(await this.assets.update(id, patch));
  }

  @Tool({
    name: 'delete_asset',
    description:
      'Delete an asset. Without cascade=true the call fails when the asset has parts or documents.',
    inputSchema: deleteAssetSchema,
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false },
  })
  async deleteAsset(input: z.infer<typeof deleteAssetSchema>): Promise<{ deleted: boolean; id: string }> {
    await this.assets.remove(input.id, input.cascade ?? false);
    return { deleted: true, id: input.id };
  }

  @Tool({
    name: 'get_asset',
    description:
      'Get one asset with its computed warranty block (status active/expired/unknown, endsAt), its direct parts, its parent and its documents including OCR text. Use this to answer questions like "when was my guitar bought and until when is the warranty valid?".',
    inputSchema: getAssetSchema,
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  })
  async getAsset(input: z.infer<typeof getAssetSchema>): Promise<AssetDetail> {
    return this.assets.getDetail(input.id);
  }

  @Tool({
    name: 'list_assets',
    description:
      'List assets with optional filters (name/description substring, category, tag, parent). Returns matching items, newest first, plus the total count.',
    inputSchema: listAssetsSchema,
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  })
  async listAssets(input: z.infer<typeof listAssetsSchema>): Promise<{ items: AssetView[]; total: number }> {
    const { items, total } = await this.assets.list(input);
    return { items: items.map(toAssetView), total };
  }
}