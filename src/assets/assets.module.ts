import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AssetsService } from './assets.service.js';
import { Asset } from './asset.entity.js';
import { DocumentsModule } from '../documents/documents.module.js';

@Module({
  imports: [TypeOrmModule.forFeature([Asset]), DocumentsModule],
  providers: [AssetsService],
  exports: [AssetsService],
})
export class AssetsModule {}