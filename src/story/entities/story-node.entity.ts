import {
  Check,
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryColumn,
} from 'typeorm';
import { LocationEntity } from '../../location/entities/location.entity';
import { FragmentEntity } from './fragment.entity';

export const STORY_NODE_TYPES = ['story', 'ending', 'completed'] as const;
export type StoryNodeType = (typeof STORY_NODE_TYPES)[number];

export const ENDING_TYPES = ['normal', 'true'] as const;
export type EndingType = (typeof ENDING_TYPES)[number];

@Entity('story_node')
@Index('idx_story_node_location_id', ['locationId'])
@Index('idx_story_node_reward_fragment_id', ['rewardFragmentId'])
@Check(
  'chk_story_node_ending_type',
  `(node_type = 'ending' AND ending_type IS NOT NULL) OR (node_type <> 'ending' AND ending_type IS NULL)`,
)
@Check(
  'chk_story_node_completed_reward',
  `node_type <> 'completed' OR reward_fragment_id IS NULL`,
)
export class StoryNodeEntity {
  @PrimaryColumn({ name: 'id', type: 'varchar', length: 64 })
  id!: string;

  @Column({ name: 'location_id', type: 'varchar', length: 64, nullable: true })
  locationId!: string | null;

  @Column({ name: 'node_type', type: 'enum', enum: [...STORY_NODE_TYPES] })
  nodeType!: StoryNodeType;

  @Column({
    name: 'ending_type',
    type: 'enum',
    enum: [...ENDING_TYPES],
    nullable: true,
  })
  endingType!: EndingType | null;

  @Column({ name: 'speaker', type: 'varchar', length: 100, nullable: true })
  speaker!: string | null;

  @Column({ name: 'text', type: 'text' })
  text!: string;

  @Column({
    name: 'reward_fragment_id',
    type: 'varchar',
    length: 64,
    nullable: true,
  })
  rewardFragmentId!: string | null;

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

  @ManyToOne(() => LocationEntity, {
    nullable: true,
    onDelete: 'RESTRICT',
    onUpdate: 'RESTRICT',
  })
  @JoinColumn({
    name: 'location_id',
    foreignKeyConstraintName: 'fk_story_node_location',
  })
  location!: LocationEntity | null;

  @ManyToOne(() => FragmentEntity, {
    nullable: true,
    onDelete: 'RESTRICT',
    onUpdate: 'RESTRICT',
  })
  @JoinColumn({
    name: 'reward_fragment_id',
    foreignKeyConstraintName: 'fk_story_node_reward_fragment',
  })
  rewardFragment!: FragmentEntity | null;
}
