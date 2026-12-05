import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { spawn } from 'node:child_process';
import { AppConfig } from '../config/configuration.js';

const run = (command: string, args: string[]): Promise<{ code: number; stdout: string }> =>
  new Promise((resolveRun, rejectRun) => {
    const child = spawn(command, args, { stdio: ['ignore', 'pipe', 'ignore'] });
    const chunks: Buffer[] = [];
    child.stdout.on('data', (chunk: Buffer) => chunks.push(chunk));
    child.on('error', rejectRun);
    child.on('close', (code) =>
      resolveRun({ code: code ?? 1, stdout: Buffer.concat(chunks).toString('utf8') }),
    );
  });

@Injectable()
export class OcrService {
  private available: boolean | null = null;

  constructor(private readonly config: ConfigService) {}

  async isAvailable(): Promise<boolean> {
    if (!this.config.getOrThrow<boolean>('ocr.enabled')) {
      return false;
    }
    if (this.available === null) {
      try {
        const { code } = await run('tesseract', ['--version']);
        this.available = code === 0;
      } catch {
        this.available = false;
      }
    }
    return this.available;
  }

  async extract(imagePath: string): Promise<string> {
    if (!(await this.isAvailable())) {
      return '';
    }
    const languages = this.config.getOrThrow<string>('ocr.languages');
    const { code, stdout } = await run('tesseract', [imagePath, 'stdout', '-l', languages]);
    if (code !== 0) {
      throw new Error(`tesseract exited with code ${code}`);
    }
    return stdout.trim();
  }
}