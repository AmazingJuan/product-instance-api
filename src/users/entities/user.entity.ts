import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  OneToMany,
  PrimaryGeneratedColumn,
  Unique,
  UpdateDateColumn,
} from 'typeorm';
import { Role } from '../../common/constants/roles';
import { ProductInstance } from '../../instances/entities/product-instance.entity';

@Entity({ name: 'users' })
@Unique('uq_users_email', ['email'])
@Check('chk_users_instance_limit_positive', '"instance_limit" IS NULL OR "instance_limit" >= 1')
export class User {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 255 })
  email: string;

  @Column({ name: 'password_hash', type: 'varchar', length: 255, select: false })
  passwordHash: string;

  @Column({
    type: 'enum',
    enum: Role,
    enumName: 'user_role_enum',
    default: Role.CUSTOMER,
  })
  role: Role;

  @Column({ name: 'instance_limit', type: 'int', nullable: true })
  instanceLimit: number | null;

  @OneToMany(() => ProductInstance, (instance) => instance.owner)
  instances: ProductInstance[];

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
