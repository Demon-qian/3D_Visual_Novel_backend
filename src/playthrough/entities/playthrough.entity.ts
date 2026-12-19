import {
  Check,
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { UserEntity } from '../../auth/entities/user.entity';
import { LocationEntity } from '../../location/entities/location.entity';
import { StoryNodeEntity } from '../../story/entities/story-node.entity';

export const PLAYTHROUGH_STATUSES = ['active', 'ended'] as const;
export type PlaythroughStatus = (typeof PLAYTHROUGH_STATUSES)[number];

@Entity('playthrough')
@Index('uq_playthrough_user_active_slot', ['userId', 'activeSlot'], {
  unique: true,
})
@Index('uq_playthrough_id_user', ['id', 'userId'], { unique: true })
@Index('idx_playthrough_user_status', ['userId', 'status'])
@Index('idx_playthrough_user_updated', ['userId', 'updatedAt'])
@Index('idx_playthrough_current_location_id', ['currentLocationId'])
@Index('idx_playthrough_current_node_id', ['currentNodeId'])
@Index('idx_playthrough_ending_node_id', ['endingNodeId'])
@Check(
  'chk_playthrough_status',
  `(status = 'ended' AND ending_node_id IS NOT NULL AND current_node_id IS NULL AND ended_at IS NOT NULL) OR (status = 'active' AND ending_node_id IS NULL AND ended_at IS NULL)`,
)
export class PlaythroughEntity {
  @PrimaryGeneratedColumn({ name: 'id', type: 'bigint', unsigned: true })
  id!: string;

  @Column({ name: 'user_id', type: 'bigint', unsigned: true })
  userId!: string;

  @Column({
    name: 'status',
    type: 'enum',
    enum: [...PLAYTHROUGH_STATUSES],
    default: 'active',
  })
  status!: PlaythroughStatus;

  @Column({ name: 'current_location_id', type: 'varchar', length: 64 })
  currentLocationId!: string;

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

  @Column({ name: 'version', type: 'int', unsigned: true, default: 1 })
  version!: number;

  @Column({
    name: 'active_slot',
    type: 'tinyint',
    unsigned: true,
    nullable: true,
    generatedType: 'STORED',
    asExpression: "IF(`status` = 'active', 1, NULL)",
  })
  activeSlot!: number | null;

  @Column({ name: 'ended_at', type: 'datetime', precision: 3, nullable: true })
  endedAt!: Date | null;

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

  @ManyToOne(() => UserEntity, {
    nullable: false,
    onDelete: 'RESTRICT',
    onUpdate: 'RESTRICT',
  })
  @JoinColumn({
    name: 'user_id',
    foreignKeyConstraintName: 'fk_playthrough_user',
  })
  user!: UserEntity;

  @ManyToOne(() => LocationEntity, {
    nullable: false,
    onDelete: 'RESTRICT',
    onUpdate: 'RESTRICT',
  })
  @JoinColumn({
    name: 'current_location_id',
    foreignKeyConstraintName: 'fk_playthrough_current_location',
  })
  currentLocation!: LocationEntity;

  @ManyToOne(() => StoryNodeEntity, {
    nullable: true,
    onDelete: 'RESTRICT',
    onUpdate: 'RESTRICT',
  })
  @JoinColumn({
    name: 'current_node_id',
    foreignKeyConstraintName: 'fk_playthrough_current_node',
  })
  currentNode!: StoryNodeEntity | null;

  @ManyToOne(() => StoryNodeEntity, {
    nullable: true,
    onDelete: 'RESTRICT',
    onUpdate: 'RESTRICT',
  })
  @JoinColumn({
    name: 'ending_node_id',
    foreignKeyConstraintName: 'fk_playthrough_ending_node',
  })
  endingNode!: StoryNodeEntity | null;
}
