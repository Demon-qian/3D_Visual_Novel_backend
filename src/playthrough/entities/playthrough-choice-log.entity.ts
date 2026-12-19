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
import { StoryChoiceEntity } from '../../story/entities/story-choice.entity';
import { StoryNodeEntity } from '../../story/entities/story-node.entity';
import { PlaythroughEntity } from './playthrough.entity';

@Entity('playthrough_choice_log')
@Index('uq_choice_log_user_idempotency', ['userId', 'idempotencyKey'], {
  unique: true,
})
@Index('uq_choice_log_playthrough_node', ['playthroughId', 'nodeId'], {
  unique: true,
})
@Index('idx_choice_log_playthrough_user', ['playthroughId', 'userId'])
@Index('idx_choice_log_choice_id', ['choiceId'])
@Index('idx_choice_log_node_id', ['nodeId'])
@Index('idx_choice_log_next_node_id', ['nextNodeId'])
@Check(
  'chk_choice_log_idempotency_length',
  'CHAR_LENGTH(idempotency_key) BETWEEN 1 AND 64',
)
@Check(
  'chk_choice_log_request_hash_format',
  `request_hash REGEXP '^[0-9a-f]{64}$'`,
)
@Check(
  'chk_choice_log_response_schema_version',
  'response_schema_version >= 1',
)
export class PlaythroughChoiceLogEntity {
  @PrimaryGeneratedColumn({ name: 'id', type: 'bigint', unsigned: true })
  id!: string;

  @Column({ name: 'user_id', type: 'bigint', unsigned: true })
  userId!: string;

  @Column({ name: 'playthrough_id', type: 'bigint', unsigned: true })
  playthroughId!: string;

  @Column({
    name: 'idempotency_key',
    type: 'varchar',
    length: 64,
    charset: 'ascii',
    collation: 'ascii_bin',
  })
  idempotencyKey!: string;

  @Column({
    name: 'request_hash',
    type: 'char',
    length: 64,
    charset: 'ascii',
    collation: 'ascii_bin',
  })
  requestHash!: string;

  @Column({ name: 'node_id', type: 'varchar', length: 64 })
  nodeId!: string;

  @Column({ name: 'choice_id', type: 'varchar', length: 64 })
  choiceId!: string;

  @Column({ name: 'next_node_id', type: 'varchar', length: 64, nullable: true })
  nextNodeId!: string | null;

  @Column({ name: 'result_version', type: 'int', unsigned: true })
  resultVersion!: number;

  @Column({ name: 'response_schema_version', type: 'int', unsigned: true })
  responseSchemaVersion!: number;

  @Column({ name: 'result_json', type: 'json' })
  resultJson!: Record<string, unknown>;

  @Column({
    name: 'created_at',
    type: 'datetime',
    precision: 3,
    default: () => 'CURRENT_TIMESTAMP(3)',
  })
  createdAt!: Date;

  @ManyToOne(() => UserEntity, {
    nullable: false,
    onDelete: 'RESTRICT',
    onUpdate: 'RESTRICT',
  })
  @JoinColumn({
    name: 'user_id',
    foreignKeyConstraintName: 'fk_choice_log_user',
  })
  user!: UserEntity;

  @ManyToOne(() => PlaythroughEntity, {
    nullable: false,
    onDelete: 'CASCADE',
    onUpdate: 'RESTRICT',
  })
  @JoinColumn([
    {
      name: 'playthrough_id',
      referencedColumnName: 'id',
      foreignKeyConstraintName: 'fk_choice_log_playthrough_user',
    },
    {
      name: 'user_id',
      referencedColumnName: 'userId',
      foreignKeyConstraintName: 'fk_choice_log_playthrough_user',
    },
  ])
  playthrough!: PlaythroughEntity;

  @ManyToOne(() => StoryNodeEntity, {
    nullable: false,
    onDelete: 'RESTRICT',
    onUpdate: 'RESTRICT',
  })
  @JoinColumn({
    name: 'node_id',
    foreignKeyConstraintName: 'fk_choice_log_node',
  })
  node!: StoryNodeEntity;

  @ManyToOne(() => StoryChoiceEntity, {
    nullable: false,
    onDelete: 'RESTRICT',
    onUpdate: 'RESTRICT',
  })
  @JoinColumn({
    name: 'choice_id',
    foreignKeyConstraintName: 'fk_choice_log_choice',
  })
  choice!: StoryChoiceEntity;

  @ManyToOne(() => StoryNodeEntity, {
    nullable: true,
    onDelete: 'RESTRICT',
    onUpdate: 'RESTRICT',
  })
  @JoinColumn({
    name: 'next_node_id',
    foreignKeyConstraintName: 'fk_choice_log_next_node',
  })
  nextNode!: StoryNodeEntity | null;
}
