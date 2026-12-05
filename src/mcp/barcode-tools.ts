import { Injectable } from '@nestjs/common';
import { Tool } from '@nestjs/mcp';
import { z } from 'zod';
import { AssetsService } from '../assets/assets.service.js';
import {
  OUTER_LOOKUP_SOURCES,
  OuterLookupResult,
  OuterProduct,
  OuterProductService,
} from '../barcodes/outer-product.service.js';

const lookupBarcodeSchema = z.object({
  barcode: z
    .string()
    .min(1)
    .describe('Barcode value as printed under the bars, e.g. an EAN-13 or UPC-A code'),
});

export const BARCODE_SOURCES = {
  local: 'local',
  ...OUTER_LOOKUP_SOURCES,
} as const;

export type BarcodeLookupSource = (typeof BARCODE_SOURCES)[keyof typeof BARCODE_SOURCES];

export interface BarcodeMatch {
  id: string;
  name: string;
  type: string;
}

export interface LookupBarcodeResult {
  barcode: string;
  matches: BarcodeMatch[];
  product: OuterProduct | null;
  source: BarcodeLookupSource;
  hint: string;
}

const NOT_FOUND_HINT =
  'Not found in the registry or in public product databases. Household appliance barcodes are rarely in public databases: read the model number from the rating plate, search the web for it (manual, specs, firmware), and store the findings with create_asset or add_document.';

@Injectable()
export class BarcodeTools {
  constructor(
    private readonly assets: AssetsService,
    private readonly outer: OuterProductService,
  ) {}

  @Tool({
    name: 'lookup_barcode',
    description:
      'Look up a product barcode. First checks the registry for assets already stored with this barcode, then asks the public Open Food Facts database, which covers food and cosmetics but rarely household electronics. If nothing is found, use the model number from the rating plate and search the web for it instead.',
    inputSchema: lookupBarcodeSchema,
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: true,
    },
  })
  async lookupBarcode(input: z.infer<typeof lookupBarcodeSchema>): Promise<LookupBarcodeResult> {
    const barcode = input.barcode.trim();
    const matches = await this.assets.findByBarcode(barcode);
    if (matches.length > 0) {
      return {
        barcode,
        matches: matches.map((asset) => ({ id: asset.id, name: asset.name, type: asset.type })),
        product: null,
        source: BARCODE_SOURCES.local,
        hint: 'Already registered in the registry — call get_asset with the matching id for full details.',
      };
    }
    const outer = await this.outer.lookup(barcode);
    return {
      barcode,
      matches: [],
      product: outer.product,
      source: outer.source,
      hint: outer.product
        ? 'Found in Open Food Facts, a public user-edited database — verify before trusting.'
        : NOT_FOUND_HINT,
    };
  }
}