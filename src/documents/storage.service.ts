import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises';
import { basename, join, resolve, sep } from 'node:path';
import { AppConfig } from '../config/configuration.js';

const sanitizeFileName = (fileName: string): string => {
  const base = basename(fileName).replace(/[^a-zA-Z0-9._-]/g, '_');
  return base.slice(-120) || 'file';
};

@Injectable()
export class StorageService {
  private readonly root: string;

  constructor(config: ConfigService) {
    this.root = resolve(config.getOrThrow<string>('storage.documentsDir'));
  }

  async save(
    assetId: string,
    fileName: string,
    content: Buffer,
  ): Promise<{ storagePath: string; sizeBytes: number }> {
    const directory = join(this.root, assetId);
    await mkdir(directory, { recursive: true });
    const target = join(directory, `${randomUUID()}-${sanitizeFileName(fileName)}`);
    await writeFile(target, content);
    return {
      storagePath: target.slice(this.root.length + sep.length),
      sizeBytes: content.byteLength,
    };
  }

  resolve(storagePath: string): string {
    const target = resolve(this.root, storagePath);
    if (!target.startsWith(this.root + sep)) {
      throw new Error(`Resolved path escapes storage root: ${storagePath}`);
    }
    return target;
  }

  async read(storagePath: string): Promise<Buffer> {
    return readFile(this.resolve(storagePath));
  }

  async remove(storagePath: string): Promise<void> {
    await unlink(this.resolve(storagePath));
  }
}