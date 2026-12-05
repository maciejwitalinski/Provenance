import {
  BeforeInsert,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryColumn,
  UpdateDateColumn,
} from 'typeorm';
import { randomUUID } from 'node:crypto';

@Entity('assets')
export class Asset {
  @PrimaryColumn({ type: 'varchar' })
  id: string;

  @Column({ type: 'varchar' })
  name: string;

  @Index()
  @Column({ type: 'varchar', default: 'item' })
  type: string;

  @Column({ type: 'text', nullable: true })
  description: string | null;

  @Column({ type: 'text', nullable: true })
  notes: string | null;

  @Column({ type: 'varchar', nullable: true })
  purchaseDate: string | null;

  @Column({ type: 'integer', nullable: true })
  warrantyMonths: number | null;

  @Column({ type: 'varchar', nullable: true })
  warrantyExpiresAt: string | null;

  @Column({ type: 'varchar', nullable: true })
  serialNumber: string | null;

  @Index()
  @Column({ type: 'varchar', nullable: true })
  barcode: string | null;

  @Column({ type: 'varchar', nullable: true })
  location: string | null;

  @Index()
  @Column({ type: 'varchar', nullable: true })
  parentId: string | null;

  @Column({ type: 'simple-json', default: '[]' })
  tags: string[];

  @Column({ type: 'simple-json', nullable: true })
  metadata: Record<string, unknown> | null;

  @CreateDateColumn({ type: 'datetime' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'datetime' })
  updatedAt: Date;

  @BeforeInsert()
  private ensureId(): void {
    this.id ??= randomUUID();
  }
}