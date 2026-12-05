import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { McpModule } from '@nestjs/mcp';
import { AssetsModule } from './assets/assets.module.js';
import { configuration } from './config/configuration.js';
import { DatabaseModule } from './database/database.module.js';
import { DocumentsModule } from './documents/documents.module.js';
import { McpToolsModule } from './mcp/mcp-tools.module.js';
import { SearchModule } from './search/search.module.js';

const serveHttp = process.env.MCP_TRANSPORT === 'http';

const SERVER_INSTRUCTIONS = [
  'Registry of household devices and possessions (drones, guitars, appliances, tools).',
  '',
  'Model:',
  '- An asset is anything worth tracking. Parts and components of a bigger asset are assets themselves, linked with parentId (e.g. a drone with motor and propeller children).',
  '- Purchase facts live on the asset: purchaseDate, warrantyMonths or warrantyExpiresAt, serialNumber. get_asset returns a computed warranty block (status active/expired/unknown, endsAt).',
  '- Documents (receipts, warranty cards, manuals, photos) attach to assets via add_document, either as a single file or as a multi-page document via the pages parameter; their text, including OCR of receipt photos and per-page text of manuals, is indexed by the search tool.',
  '- Barcodes: store the code from the packaging or rating plate in the barcode field (create_asset/update_asset). lookup_barcode checks the registry first and then public databases, which cover food but rarely household electronics — for appliances, search the web by the model number from the rating plate. Every lookup_barcode result carries a hint field with the recommended next step.',
  '',
  'Tool names are exactly: create_asset, update_asset, delete_asset, get_asset, list_assets, search, lookup_barcode, add_document, read_document, delete_document. Full-text search is the tool named "search" — there is no search_assets tool.',
  '',
  'Workflow for questions like "when was my guitar bought and until when is the warranty valid?": call search with the item name, then get_asset with the returned id, read asset.warranty and asset.purchaseDate, then answer.',
].join('\n');

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, load: [configuration] }),
    DatabaseModule,
    SearchModule,
    DocumentsModule,
    AssetsModule,
    McpModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        name: config.getOrThrow<string>('mcp.name'),
        version: config.getOrThrow<string>('mcp.version'),
        title: 'Provenance',
        description: 'Registry of household devices, parts and purchase documents',
        instructions: SERVER_INSTRUCTIONS,
      }),
      path: serveHttp ? 'mcp' : false,
    }),
    McpToolsModule,
  ],
})
export class AppModule {}