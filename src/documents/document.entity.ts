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

  @Column({ type: 'varchar', nullable: true })
  fileName: string | null;

  @Column({ type: 'varchar', nullable: true })
  mimeType: string | null;

  @Index()
  @Column({ type: 'varchar', default: 'other' })
  kind: DocumentKind;

  @Column({ type: 'integer', nullable: true })
  sizeBytes: number | null;

  @Column({ type: 'varchar', nullable: true })
  storagePath: string | null;

  @Column({ type: 'text', nullable: true })
  ocrText: string | null;

  @CreateDateColumn({ type: 'datetime' })
  createdAt: Date;

  @BeforeInsert()
  private ensureId(): void {
    this.id ??= randomUUID();
  }
}