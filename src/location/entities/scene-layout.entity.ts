import {
  Check,
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryColumn,
} from 'typeorm';
import { LocationEntity } from './location.entity';

@Entity('scene_layout')
@Index('uq_scene_layout_location_version', ['locationId', 'layoutVersion'], {
  unique: true,
})
@Check(
  'chk_scene_layout_compatible_from',
  'compatible_from_version >= 1 AND compatible_from_version <= layout_version',
)
export class SceneLayoutEntity {
  @PrimaryColumn({ name: 'id', type: 'varchar', length: 64 })
  id!: string;

  @Column({ name: 'location_id', type: 'varchar', length: 64 })
  locationId!: string;

  @ManyToOne(() => LocationEntity, {
    nullable: false,
    onDelete: 'RESTRICT',
    onUpdate: 'RESTRICT',
  })
  @JoinColumn({
    name: 'location_id',
    foreignKeyConstraintName: 'fk_scene_layout_location',
  })
  location!: LocationEntity;

  @Column({ name: 'layout_version', type: 'int', unsigned: true })
  layoutVersion!: number;

  @Column({ name: 'schema_version', type: 'int', unsigned: true })
  schemaVersion!: number;

  @Column({ name: 'compatible_from_version', type: 'int', unsigned: true })
  compatibleFromVersion!: number;

  @Column({ name: 'layout_json', type: 'json' })
  layoutJson!: Record<string, unknown>;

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
