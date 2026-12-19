import {
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryColumn,
} from 'typeorm';
import { StoryNodeEntity } from './story-node.entity';

@Entity('story_choice')
@Index('uq_story_choice_node_sort', ['nodeId', 'sortOrder'], {
  unique: true,
})
@Index('idx_story_choice_next_node_id', ['nextNodeId'])
export class StoryChoiceEntity {
  @PrimaryColumn({ name: 'id', type: 'varchar', length: 64 })
  id!: string;

  @Column({ name: 'node_id', type: 'varchar', length: 64 })
  nodeId!: string;

  @Column({ name: 'text', type: 'varchar', length: 500 })
  text!: string;

  @Column({ name: 'next_node_id', type: 'varchar', length: 64, nullable: true })
  nextNodeId!: string | null;

  @Column({ name: 'sort_order', type: 'smallint', unsigned: true })
  sortOrder!: number;

  @Column({ name: 'prerequisite_json', type: 'json', nullable: true })
  prerequisiteJson!: Record<string, unknown> | null;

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

  @ManyToOne(() => StoryNodeEntity, {
    nullable: false,
    onDelete: 'RESTRICT',
    onUpdate: 'RESTRICT',
  })
  @JoinColumn({
    name: 'node_id',
    foreignKeyConstraintName: 'fk_story_choice_node',
  })
  node!: StoryNodeEntity;

  @ManyToOne(() => StoryNodeEntity, {
    nullable: true,
    onDelete: 'RESTRICT',
    onUpdate: 'RESTRICT',
  })
  @JoinColumn({
    name: 'next_node_id',
    foreignKeyConstraintName: 'fk_story_choice_next_node',
  })
  nextNode!: StoryNodeEntity | null;
}
