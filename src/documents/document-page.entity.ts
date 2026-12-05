import {
  BeforeInsert,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryColumn,
} from 'typeorm';
import { randomUUID } from 'node:crypto';

@Entity('document_pages')
export class DocumentPage {
  @PrimaryColumn({ type: 'varchar' })
  id: string;

  @Index()
  @Column({ type: 'varchar' })
  documentId: string;

  @Column({ type: 'integer' })
  pageNumber: number;

  @Column({ type: 'varchar', nullable: true })
  storagePath: string | null;

  @Column({ type: 'varchar', nullable: true })
  mimeType: string | null;

  @Column({ type: 'integer', nullable: true })
  sizeBytes: number | null;

  @Column({ type: 'text', nullable: true })
  ocrText: string | null;

  @CreateDateColumn({ type: 'datetime' })
  createdAt: Date;

  @BeforeInsert()
  private ensureId(): void {
    this.id ??= randomUUID();
  }
}