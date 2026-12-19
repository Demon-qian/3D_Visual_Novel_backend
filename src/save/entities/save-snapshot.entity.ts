import {
  Check,
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import {
  PLAYTHROUGH_STATUSES,
  type PlaythroughStatus,
} from '../../playthrough/entities/playthrough.entity';
import { PlaythroughEntity } from '../../playthrough/entities/playthrough.entity';
import { SceneLayoutEntity } from '../../location/entities/scene-layout.entity';
import { StoryNodeEntity } from '../../story/entities/story-node.entity';

@Entity('save_snapshot')
@Index('uq_save_snapshot_playthrough_version', ['playthroughId', 'version'], {
  unique: true,
})
@Index('idx_save_snapshot_location_layout', ['locationId', 'layoutVersion'])
@Index('idx_save_snapshot_current_node_id', ['currentNodeId'])
@Index('idx_save_snapshot_ending_node_id', ['endingNodeId'])
@Check(
  'chk_save_snapshot_status',
  `(status = 'ended' AND ending_node_id IS NOT NULL AND current_node_id IS NULL) OR (status = 'active' AND ending_node_id IS NULL)`,
)
export class SaveSnapshotEntity {
  @PrimaryGeneratedColumn({ name: 'id', type: 'bigint', unsigned: true })
  id!: string;

  @Column({ name: 'playthrough_id', type: 'bigint', unsigned: true })
  playthroughId!: string;

  @Column({ name: 'version', type: 'int', unsigned: true })
  version!: number;

  @Column({ name: 'schema_version', type: 'int', unsigned: true })
  schemaVersion!: number;

  @Column({ name: 'content_version', type: 'varchar', length: 32 })
  contentVersion!: string;

  @Column({
    name: 'status',
    type: 'enum',
    enum: [...PLAYTHROUGH_STATUSES],
  })
  status!: PlaythroughStatus;

  @Column({ name: 'location_id', type: 'varchar', length: 64 })
  locationId!: string;

  @Column({ name: 'layout_version', type: 'int', unsigned: true })
  layoutVersion!: number;

  @Column({
    name: 'current_node_id',
    type: 'varchar',
    length: 64,
    nullable: true,
  })
  currentNodeId!: string | null;

  @Column({
    name: 'ending_node_id',
    type: 'varchar',
    length: 64,
    nullable: true,
  })
  endingNodeId!: string | null;

  @Column({ name: 'snapshot_json', type: 'json' })
  snapshotJson!: Record<string, unknown>;

  @Column({
    name: 'created_at',
    type: 'datetime',
    precision: 3,
    default: () => 'CURRENT_TIMESTAMP(3)',
  })
  createdAt!: Date;

  @ManyToOne(() => PlaythroughEntity, {
    nullable: false,
    onDelete: 'CASCADE',
    onUpdate: 'RESTRICT',
  })
  @JoinColumn({
    name: 'playthrough_id',
    foreignKeyConstraintName: 'fk_save_snapshot_playthrough',
  })
  playthrough!: PlaythroughEntity;

  @ManyToOne(() => SceneLayoutEntity, {
    nullable: false,
    onDelete: 'RESTRICT',
    onUpdate: 'RESTRICT',
  })
  @JoinColumn([
    {
      name: 'location_id',
      referencedColumnName: 'locationId',
      foreignKeyConstraintName: 'fk_save_snapshot_layout',
    },
    {
      name: 'layout_version',
      referencedColumnName: 'layoutVersion',
      foreignKeyConstraintName: 'fk_save_snapshot_layout',
    },
  ])
  layout!: SceneLayoutEntity;

  @ManyToOne(() => StoryNodeEntity, {
    nullable: true,
    onDelete: 'RESTRICT',
    onUpdate: 'RESTRICT',
  })
  @JoinColumn({
    name: 'current_node_id',
    foreignKeyConstraintName: 'fk_save_snapshot_current_node',
  })
  currentNode!: StoryNodeEntity | null;

  @ManyToOne(() => StoryNodeEntity, {
    nullable: true,
    onDelete: 'RESTRICT',
    onUpdate: 'RESTRICT',
  })
  @JoinColumn({
    name: 'ending_node_id',
    foreignKeyConstraintName: 'fk_save_snapshot_ending_node',
  })
  endingNode!: StoryNodeEntity | null;
}
