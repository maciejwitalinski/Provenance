import { Module } from '@nestjs/common';
import { AssetsModule } from '../assets/assets.module.js';
import { BarcodesModule } from '../barcodes/barcodes.module.js';
import { DocumentsModule } from '../documents/documents.module.js';
import { AssetTools } from './asset-tools.js';
import { BarcodeTools } from './barcode-tools.js';
import { DocumentTools } from './document-tools.js';
import { SearchTools } from './search-tools.js';

@Module({
  imports: [AssetsModule, DocumentsModule, BarcodesModule],
  providers: [AssetTools, BarcodeTools, DocumentTools, SearchTools],
})
export class McpToolsModule {}