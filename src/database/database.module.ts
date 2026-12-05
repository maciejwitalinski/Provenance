import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { Asset } from '../assets/asset.entity.js';
import { AppConfig } from '../config/configuration.js';
import { Document } from '../documents/document.entity.js';
import { DocumentPage } from '../documents/document-page.entity.js';

@Module({
  imports: [
    TypeOrmModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => {
        const database = config.getOrThrow<string>('database.path');
        if (database !== ':memory:') {
          mkdirSync(dirname(resolve(database)), { recursive: true });
        }
        return {
          type: 'better-sqlite3' as const,
          database,
          entities: [Asset, Document, DocumentPage],
          synchronize: config.getOrThrow<boolean>('database.synchronize'),
        };
      },
    }),
  ],
})
export class DatabaseModule {}