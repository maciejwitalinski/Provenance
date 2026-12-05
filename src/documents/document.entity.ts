import {
  BeforeInsert,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryColumn,
} from 'typeorm';
import { randomUUID } from 'node:crypto';

export const DOCUMENT_KINDS = ['receipt', 'warranty', 'manual', 'photo', 'other'] as const;

export type DocumentKind = (typeof DOCUMENT_KINDS)[number];

@Entity('documents')
export class Document {
  @PrimaryColumn({ type: 'varchar' })
  id: string;

  @Index()
  @Column({ type: 'varchar' })
  assetId: string;

  @Column({ type: 'varchar' })
  fileName: string;

  @Column({ type: 'varchar' })
  mimeType: string;

  @Index()
  @Column({ type: 'varchar', default: 'other' })
  kind: DocumentKind;

  @Column({ type: 'integer' })
  sizeBytes: number;

  @Column({ type: 'varchar' })
  storagePath: string;

  @Column({ type: 'text', nullable: true })
  ocrText: string | null;

  @CreateDateColumn({ type: 'datetime' })
  createdAt: Date;

  @BeforeInsert()
  private ensureId(): void {
    this.id ??= randomUUID();
  }
}