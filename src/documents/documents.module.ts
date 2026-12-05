import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Asset } from '../assets/asset.entity.js';
import { Document } from './document.entity.js';
import { DocumentPage } from './document-page.entity.js';
import { DocumentsService } from './documents.service.js';
import { OcrService } from './ocr.service.js';
import { StorageService } from './storage.service.js';

@Module({
  imports: [TypeOrmModule.forFeature([Document, DocumentPage, Asset])],
  providers: [DocumentsService, StorageService, OcrService],
  exports: [DocumentsService],
})
export class DocumentsModule {}