import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { User } from '../../users/entities/user.entity';

export enum InstanceStatus {
  ACTIVE = 'ACTIVE',
  DEACTIVATED = 'DEACTIVATED',
}

@Entity({ name: 'product_instances' })
// Indexes are defined in migrations (DESC ordering / partial predicates); `synchronize: false`
// tells TypeORM they exist but are managed manually, so schema diffs stay clean.
@Index('idx_product_instances_owner_status', { synchronize: false })
@Index('idx_product_instances_owner_deactivated_at', { synchronize: false })
@Index('idx_product_instances_created_at', { synchronize: false })
@Index('uq_product_instances_active_key', { synchronize: false })
@Check(
  'chk_product_instances_status_deactivated_at',
  `("status" = 'ACTIVE' AND "deactivated_at" IS NULL) OR ("status" = 'DEACTIVATED' AND "deactivated_at" IS NOT NULL)`,
)
@Check('chk_product_instances_product_id_non_empty', `length(btrim("product_id")) > 0`)
@Check('chk_product_instances_instance_key_non_empty', `length(btrim("instance_key")) > 0`)
export class ProductInstance {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'owner_id', type: 'uuid' })
  ownerId: string;

  @ManyToOne(() => User, (user) => user.instances, {
    onDelete: 'CASCADE',
    nullable: false,
  })
  @JoinColumn({ name: 'owner_id', foreignKeyConstraintName: 'fk_product_instances_owner' })
  owner: User;

  @Column({ name: 'product_id', type: 'varchar', length: 100 })
  productId: string;

  @Column({ name: 'instance_key', type: 'varchar', length: 128 })
  instanceKey: string;

  @Column({ type: 'varchar', length: 120, nullable: true })
  name: string | null;

  @Column({ type: 'jsonb', nullable: true })
  metadata: Record<string, unknown> | null;

  @Column({
    type: 'enum',
    enum: InstanceStatus,
    enumName: 'product_instance_status_enum',
    default: InstanceStatus.ACTIVE,
  })
  status: InstanceStatus;

  @Column({ name: 'activated_at', type: 'timestamptz', default: () => 'now()' })
  activatedAt: Date;

  @Column({ name: 'deactivated_at', type: 'timestamptz', nullable: true })
  deactivatedAt: Date | null;

  /** User (owner or admin) who deactivated the instance; null while active or if that user was deleted. */
  @Column({ name: 'deactivated_by_id', type: 'uuid', nullable: true })
  deactivatedById: string | null;

  @ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'deactivated_by_id', foreignKeyConstraintName: 'fk_product_instances_deactivated_by' })
  deactivatedBy?: User | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
