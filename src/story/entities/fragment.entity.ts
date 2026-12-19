import { Column, Entity, Index, PrimaryColumn } from 'typeorm';

@Entity('fragment')
@Index('uq_fragment_sort_order', ['sortOrder'], { unique: true })
export class FragmentEntity {
  @PrimaryColumn({ name: 'id', type: 'varchar', length: 64 })
  id!: string;

  @Column({ name: 'name', type: 'varchar', length: 100 })
  name!: string;

  @Column({
    name: 'description',
    type: 'varchar',
    length: 500,
    nullable: true,
  })
  description!: string | null;

  @Column({ name: 'sort_order', type: 'int', unsigned: true })
  sortOrder!: number;

  @Column({ name: 'content_version', type: 'varchar', length: 32 })
  contentVersion!: string;

  @Column({
    name: 'created_at',
    type: 'datetime',
    precision: 3,
    default: () => 'CURRENT_TIMESTAMP(3)',
  })
  createdAt!: Date;

  @Column({
    name: 'updated_at',
    type: 'datetime',
    precision: 3,
    default: () => 'CURRENT_TIMESTAMP(3)',
    onUpdate: 'CURRENT_TIMESTAMP(3)',
  })
  updatedAt!: Date;
}
