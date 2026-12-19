import {
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryColumn,
} from 'typeorm';
import { FragmentEntity } from '../../story/entities/fragment.entity';
import { StoryNodeEntity } from '../../story/entities/story-node.entity';
import { PlaythroughEntity } from './playthrough.entity';

@Entity('playthrough_fragment')
@Index('idx_playthrough_fragment_fragment_id', ['fragmentId'])
@Index('idx_playthrough_fragment_source_node_id', ['sourceNodeId'])
export class PlaythroughFragmentEntity {
  @PrimaryColumn({ name: 'playthrough_id', type: 'bigint', unsigned: true })
  playthroughId!: string;

  @PrimaryColumn({ name: 'fragment_id', type: 'varchar', length: 64 })
  fragmentId!: string;

  @Column({
    name: 'source_node_id',
    type: 'varchar',
    length: 64,
    nullable: true,
  })
  sourceNodeId!: string | null;

  @Column({
    name: 'collected_at',
    type: 'datetime',
    precision: 3,
    default: () => 'CURRENT_TIMESTAMP(3)',
  })
  collectedAt!: Date;

  @ManyToOne(() => PlaythroughEntity, {
    nullable: false,
    onDelete: 'CASCADE',
    onUpdate: 'RESTRICT',
  })
  @JoinColumn({
    name: 'playthrough_id',
    foreignKeyConstraintName: 'fk_playthrough_fragment_playthrough',
  })
  playthrough!: PlaythroughEntity;

  @ManyToOne(() => FragmentEntity, {
    nullable: false,
    onDelete: 'RESTRICT',
    onUpdate: 'RESTRICT',
  })
  @JoinColumn({
    name: 'fragment_id',
    foreignKeyConstraintName: 'fk_playthrough_fragment_fragment',
  })
  fragment!: FragmentEntity;

  @ManyToOne(() => StoryNodeEntity, {
    nullable: true,
    onDelete: 'RESTRICT',
    onUpdate: 'RESTRICT',
  })
  @JoinColumn({
    name: 'source_node_id',
    foreignKeyConstraintName: 'fk_playthrough_fragment_source_node',
  })
  sourceNode!: StoryNodeEntity | null;
}
