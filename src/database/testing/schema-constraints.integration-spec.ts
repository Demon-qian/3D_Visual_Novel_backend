import type { DataSource } from 'typeorm';
import { loadEnv } from '../../config/load-env';
import type { Env } from '../../config/env';
import { PlaythroughEntity } from '../../playthrough/entities/playthrough.entity';
import { createTestDataSource, resetBusinessTables } from '../testing/test-database';

const HASH64 = 'a'.repeat(64);

interface ChoiceLogInput {
  userId: number;
  playthroughId: number;
  idempotencyKey: string;
  requestHash: string;
  nodeId: string;
  choiceId: string;
  nextNodeId: string | null;
  resultVersion: number;
  responseSchemaVersion: number;
  resultJson: string;
}

describe('database-level constraints (real MySQL)', () => {
  let env: Env;
  let dataSource: DataSource;

  async function runQuery(
    sql: string,
    params: unknown[] = [],
  ): Promise<void> {
    await dataSource.query(sql, params);
  }

  async function expectReject(
    sql: string,
    params: unknown[],
    pattern: RegExp,
  ): Promise<void> {
    await expect(runQuery(sql, params)).rejects.toThrow(pattern);
  }

  async function insertChoiceLog(
    overrides: Partial<ChoiceLogInput> = {},
  ): Promise<void> {
    const row: ChoiceLogInput = {
      userId: 1,
      playthroughId: 1,
      idempotencyKey: 'key-1',
      requestHash: HASH64,
      nodeId: 'node_entry',
      choiceId: 'choice_a',
      nextNodeId: 'node_ending',
      resultVersion: 2,
      responseSchemaVersion: 1,
      resultJson: '{}',
      ...overrides,
    };
    await runQuery(
      `INSERT INTO \`playthrough_choice_log\` (\`user_id\`, \`playthrough_id\`, \`idempotency_key\`, \`request_hash\`, \`node_id\`, \`choice_id\`, \`next_node_id\`, \`result_version\`, \`response_schema_version\`, \`result_json\`) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        row.userId,
        row.playthroughId,
        row.idempotencyKey,
        row.requestHash,
        row.nodeId,
        row.choiceId,
        row.nextNodeId,
        row.resultVersion,
        row.responseSchemaVersion,
        row.resultJson,
      ],
    );
  }

  async function insertBaseFixture(): Promise<void> {
    await runQuery(
      `INSERT INTO \`user\` (\`id\`, \`username\`, \`password_hash\`, \`display_name\`) VALUES (1, 'user_a', '$2b$12$fixturehash', 'A'), (2, 'user_b', '$2b$12$fixturehash', 'B')`,
    );
    await runQuery(
      `INSERT INTO \`location\` (\`id\`, \`name\`, \`description\`, \`sort_order\`, \`content_version\`) VALUES ('loc_a', '地点 A', NULL, 1, '1.0.0')`,
    );
    await runQuery(
      `INSERT INTO \`fragment\` (\`id\`, \`name\`, \`description\`, \`sort_order\`, \`content_version\`) VALUES ('frag_a', '碎片 A', NULL, 1, '1.0.0')`,
    );
    await runQuery(
      `INSERT INTO \`story_node\` (\`id\`, \`location_id\`, \`node_type\`, \`ending_type\`, \`speaker\`, \`text\`, \`reward_fragment_id\`, \`content_version\`) VALUES
        ('node_entry', 'loc_a', 'story', NULL, NULL, '入口', NULL, '1.0.0'),
        ('node_second', 'loc_a', 'story', NULL, NULL, '第二节点', NULL, '1.0.0'),
        ('node_ending', 'loc_a', 'ending', 'normal', NULL, '结局', NULL, '1.0.0'),
        ('node_completed', 'loc_a', 'completed', NULL, NULL, '完成', NULL, '1.0.0')`,
    );
    await runQuery(
      `INSERT INTO \`story_choice\` (\`id\`, \`node_id\`, \`text\`, \`next_node_id\`, \`sort_order\`, \`prerequisite_json\`, \`content_version\`) VALUES
        ('choice_a', 'node_entry', '选择 A', 'node_ending', 0, NULL, '1.0.0'),
        ('choice_second', 'node_second', '选择 B', 'node_ending', 0, NULL, '1.0.0')`,
    );
    await runQuery(
      `INSERT INTO \`scene_layout\` (\`id\`, \`location_id\`, \`layout_version\`, \`schema_version\`, \`compatible_from_version\`, \`layout_json\`, \`content_version\`) VALUES ('layout_a', 'loc_a', 1, 1, 1, '{}', '1.0.0')`,
    );
    await runQuery(
      `INSERT INTO \`playthrough\` (\`id\`, \`user_id\`, \`status\`, \`current_location_id\`, \`current_node_id\`, \`ending_node_id\`, \`version\`, \`ended_at\`) VALUES (1, 1, 'active', 'loc_a', 'node_entry', NULL, 1, NULL)`,
    );
    await runQuery(
      `INSERT INTO \`playthrough_fragment\` (\`playthrough_id\`, \`fragment_id\`, \`source_node_id\`) VALUES (1, 'frag_a', 'node_entry')`,
    );
    await insertChoiceLog();
    await runQuery(
      `INSERT INTO \`save_snapshot\` (\`playthrough_id\`, \`version\`, \`schema_version\`, \`content_version\`, \`status\`, \`location_id\`, \`layout_version\`, \`current_node_id\`, \`ending_node_id\`, \`snapshot_json\`) VALUES (1, 1, 1, '1.0.0', 'active', 'loc_a', 1, 'node_entry', NULL, '{}')`,
    );
  }

  beforeAll(async () => {
    env = loadEnv();
    dataSource = await createTestDataSource(env);
  });

  afterAll(async () => {
    if (dataSource?.isInitialized) {
      await resetBusinessTables(dataSource, env);
      await dataSource.destroy();
    }
  });

  beforeEach(async () => {
    await resetBusinessTables(dataSource, env);
    await insertBaseFixture();
  });

  describe('unique and primary key constraints', () => {
    it('rejects duplicate (user_id, idempotency_key)', async () => {
      await runQuery(
        `INSERT INTO \`playthrough\` (\`id\`, \`user_id\`, \`status\`, \`current_location_id\`, \`current_node_id\`, \`ending_node_id\`, \`version\`, \`ended_at\`) VALUES (2, 1, 'ended', 'loc_a', NULL, 'node_ending', 1, NOW(3))`,
      );
      await expectReject(
        `INSERT INTO \`playthrough_choice_log\` (\`user_id\`, \`playthrough_id\`, \`idempotency_key\`, \`request_hash\`, \`node_id\`, \`choice_id\`, \`next_node_id\`, \`result_version\`, \`response_schema_version\`, \`result_json\`) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [1, 2, 'key-1', HASH64, 'node_second', 'choice_second', 'node_ending', 3, 1, '{}'],
        /uq_choice_log_user_idempotency/,
      );
    });

    it('rejects duplicate (playthrough_id, node_id) consumption', async () => {
      await expect(
        insertChoiceLog({ idempotencyKey: 'key-2' }),
      ).rejects.toThrow(/uq_choice_log_playthrough_node/);
    });

    it('rejects duplicate (playthrough_id, fragment_id)', async () => {
      await expectReject(
        `INSERT INTO \`playthrough_fragment\` (\`playthrough_id\`, \`fragment_id\`, \`source_node_id\`) VALUES (1, 'frag_a', 'node_entry')`,
        [],
        /PRIMARY|Duplicate entry/,
      );
    });

    it('rejects a second active playthrough for the same user', async () => {
      await expectReject(
        `INSERT INTO \`playthrough\` (\`id\`, \`user_id\`, \`status\`, \`current_location_id\`, \`current_node_id\`, \`ending_node_id\`, \`version\`, \`ended_at\`) VALUES (3, 1, 'active', 'loc_a', NULL, NULL, 1, NULL)`,
        [],
        /uq_playthrough_user_active_slot/,
      );
    });

    it('allows multiple ended playthroughs per user', async () => {
      await runQuery(
        `INSERT INTO \`playthrough\` (\`id\`, \`user_id\`, \`status\`, \`current_location_id\`, \`current_node_id\`, \`ending_node_id\`, \`version\`, \`ended_at\`) VALUES
          (4, 1, 'ended', 'loc_a', NULL, 'node_ending', 1, NOW(3)),
          (5, 1, 'ended', 'loc_a', NULL, 'node_ending', 1, NOW(3))`,
      );
      const endedCount = await dataSource
        .getRepository(PlaythroughEntity)
        .countBy({ userId: '1', status: 'ended' });
      expect(endedCount).toBe(2);
    });

    it('rejects duplicate (playthrough_id, version) snapshot', async () => {
      await expectReject(
        `INSERT INTO \`save_snapshot\` (\`playthrough_id\`, \`version\`, \`schema_version\`, \`content_version\`, \`status\`, \`location_id\`, \`layout_version\`, \`current_node_id\`, \`ending_node_id\`, \`snapshot_json\`) VALUES (1, 1, 1, '1.0.0', 'active', 'loc_a', 1, NULL, NULL, '{}')`,
        [],
        /uq_save_snapshot_playthrough_version/,
      );
    });

    it('rejects duplicate layoutVersion / choice sortOrder / fragment sortOrder / location sortOrder', async () => {
      await expectReject(
        `INSERT INTO \`scene_layout\` (\`id\`, \`location_id\`, \`layout_version\`, \`schema_version\`, \`compatible_from_version\`, \`layout_json\`, \`content_version\`) VALUES ('layout_a_copy', 'loc_a', 1, 1, 1, '{}', '1.0.0')`,
        [],
        /uq_scene_layout_location_version/,
      );
      await expectReject(
        `INSERT INTO \`story_choice\` (\`id\`, \`node_id\`, \`text\`, \`next_node_id\`, \`sort_order\`, \`prerequisite_json\`, \`content_version\`) VALUES ('choice_a_copy', 'node_entry', '重复排序', 'node_ending', 0, NULL, '1.0.0')`,
        [],
        /uq_story_choice_node_sort/,
      );
      await expectReject(
        `INSERT INTO \`fragment\` (\`id\`, \`name\`, \`description\`, \`sort_order\`, \`content_version\`) VALUES ('frag_b', '碎片 B', NULL, 1, '1.0.0')`,
        [],
        /uq_fragment_sort_order/,
      );
      await expectReject(
        `INSERT INTO \`location\` (\`id\`, \`name\`, \`description\`, \`sort_order\`, \`content_version\`) VALUES ('loc_b', '地点 B', NULL, 1, '1.0.0')`,
        [],
        /uq_location_sort_order/,
      );
    });
  });

  describe('foreign key constraints', () => {
    it('rejects choice_log.user_id drifting from its playthrough.user_id', async () => {
      await expect(
        insertChoiceLog({
          userId: 2,
          idempotencyKey: 'key-mismatch',
          nodeId: 'node_second',
          choiceId: 'choice_second',
        }),
      ).rejects.toThrow(/fk_choice_log_playthrough_user/);
    });

    it('rejects a snapshot referencing a non-existent (location_id, layout_version)', async () => {
      await expectReject(
        `INSERT INTO \`save_snapshot\` (\`playthrough_id\`, \`version\`, \`schema_version\`, \`content_version\`, \`status\`, \`location_id\`, \`layout_version\`, \`current_node_id\`, \`ending_node_id\`, \`snapshot_json\`) VALUES (1, 2, 1, '1.0.0', 'active', 'loc_a', 99, NULL, NULL, '{}')`,
        [],
        /fk_save_snapshot_layout/,
      );
    });
  });

  describe('CHECK constraints', () => {
    it('rejects invalid idempotency_key length', async () => {
      await expect(
        insertChoiceLog({
          idempotencyKey: '',
          nodeId: 'node_second',
          choiceId: 'choice_second',
        }),
      ).rejects.toThrow(/chk_choice_log_idempotency_length/);

      await expect(
        insertChoiceLog({
          idempotencyKey: 'k'.repeat(65),
          nodeId: 'node_second',
          choiceId: 'choice_second',
        }),
      ).rejects.toThrow(/Data too long|chk_choice_log_idempotency_length/);
    });

    it('rejects request_hash that is not 64 lowercase hex characters', async () => {
      await expect(
        insertChoiceLog({
          requestHash: 'A'.repeat(64),
          idempotencyKey: 'key-upper',
          nodeId: 'node_second',
          choiceId: 'choice_second',
        }),
      ).rejects.toThrow(/chk_choice_log_request_hash_format/);

      await expect(
        insertChoiceLog({
          requestHash: 'g'.repeat(64),
          idempotencyKey: 'key-nonhex',
          nodeId: 'node_second',
          choiceId: 'choice_second',
        }),
      ).rejects.toThrow(/chk_choice_log_request_hash_format/);
    });

    it('rejects response_schema_version < 1', async () => {
      await expect(
        insertChoiceLog({
          responseSchemaVersion: 0,
          idempotencyKey: 'key-schema',
          nodeId: 'node_second',
          choiceId: 'choice_second',
        }),
      ).rejects.toThrow(/chk_choice_log_response_schema_version/);
    });

    it('rejects invalid playthrough status combinations', async () => {
      await expectReject(
        `INSERT INTO \`playthrough\` (\`id\`, \`user_id\`, \`status\`, \`current_location_id\`, \`current_node_id\`, \`ending_node_id\`, \`version\`, \`ended_at\`) VALUES (6, 2, 'active', 'loc_a', NULL, 'node_ending', 1, NULL)`,
        [],
        /chk_playthrough_status/,
      );
    });

    it('rejects scene_layout compatible_from_version greater than layout_version', async () => {
      await expectReject(
        `INSERT INTO \`scene_layout\` (\`id\`, \`location_id\`, \`layout_version\`, \`schema_version\`, \`compatible_from_version\`, \`layout_json\`, \`content_version\`) VALUES ('layout_bad', 'loc_a', 2, 1, 3, '{}', '1.0.0')`,
        [],
        /chk_scene_layout_compatible_from/,
      );
    });

    it('rejects ending_type mismatch and completed node with reward fragment', async () => {
      await expectReject(
        `INSERT INTO \`story_node\` (\`id\`, \`location_id\`, \`node_type\`, \`ending_type\`, \`speaker\`, \`text\`, \`reward_fragment_id\`, \`content_version\`) VALUES ('node_bad_ending', 'loc_a', 'ending', NULL, NULL, '坏结局', NULL, '1.0.0')`,
        [],
        /chk_story_node_ending_type/,
      );
      await expectReject(
        `INSERT INTO \`story_node\` (\`id\`, \`location_id\`, \`node_type\`, \`ending_type\`, \`speaker\`, \`text\`, \`reward_fragment_id\`, \`content_version\`) VALUES ('node_bad_completed', 'loc_a', 'completed', NULL, NULL, '坏完成', 'frag_a', '1.0.0')`,
        [],
        /chk_story_node_completed_reward/,
      );
    });

    it('rejects invalid save_snapshot status combination', async () => {
      await expectReject(
        `INSERT INTO \`save_snapshot\` (\`playthrough_id\`, \`version\`, \`schema_version\`, \`content_version\`, \`status\`, \`location_id\`, \`layout_version\`, \`current_node_id\`, \`ending_node_id\`, \`snapshot_json\`) VALUES (1, 2, 1, '1.0.0', 'ended', 'loc_a', 1, NULL, NULL, '{}')`,
        [],
        /chk_save_snapshot_status/,
      );
    });
  });
});
