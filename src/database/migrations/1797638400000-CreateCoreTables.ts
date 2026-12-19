import type { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateCoreTables1797638400000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE \`user\` (
        \`id\` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
        \`username\` VARCHAR(64) NOT NULL,
        \`password_hash\` VARCHAR(255) NOT NULL,
        \`display_name\` VARCHAR(64) NULL,
        \`created_at\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        \`updated_at\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`uq_user_username\` (\`username\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`,
    );

    await queryRunner.query(
      `CREATE TABLE \`location\` (
        \`id\` VARCHAR(64) NOT NULL,
        \`name\` VARCHAR(100) NOT NULL,
        \`description\` VARCHAR(500) NULL,
        \`sort_order\` INT NOT NULL,
        \`content_version\` VARCHAR(32) NOT NULL,
        \`created_at\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        \`updated_at\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`uq_location_sort_order\` (\`sort_order\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`,
    );

    await queryRunner.query(
      `CREATE TABLE \`fragment\` (
        \`id\` VARCHAR(64) NOT NULL,
        \`name\` VARCHAR(100) NOT NULL,
        \`description\` VARCHAR(500) NULL,
        \`sort_order\` INT UNSIGNED NOT NULL,
        \`content_version\` VARCHAR(32) NOT NULL,
        \`created_at\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        \`updated_at\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`uq_fragment_sort_order\` (\`sort_order\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`,
    );

    await queryRunner.query(
      `CREATE TABLE \`story_node\` (
        \`id\` VARCHAR(64) NOT NULL,
        \`location_id\` VARCHAR(64) NULL,
        \`node_type\` ENUM('story', 'ending', 'completed') NOT NULL,
        \`ending_type\` ENUM('normal', 'true') NULL,
        \`speaker\` VARCHAR(100) NULL,
        \`text\` TEXT NOT NULL,
        \`reward_fragment_id\` VARCHAR(64) NULL,
        \`content_version\` VARCHAR(32) NOT NULL,
        \`created_at\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        \`updated_at\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
        PRIMARY KEY (\`id\`),
        KEY \`idx_story_node_location_id\` (\`location_id\`),
        KEY \`idx_story_node_reward_fragment_id\` (\`reward_fragment_id\`),
        CONSTRAINT \`chk_story_node_ending_type\` CHECK ((node_type = 'ending' AND ending_type IS NOT NULL) OR (node_type <> 'ending' AND ending_type IS NULL)),
        CONSTRAINT \`chk_story_node_completed_reward\` CHECK (node_type <> 'completed' OR reward_fragment_id IS NULL),
        CONSTRAINT \`fk_story_node_location\` FOREIGN KEY (\`location_id\`) REFERENCES \`location\` (\`id\`) ON DELETE RESTRICT ON UPDATE RESTRICT,
        CONSTRAINT \`fk_story_node_reward_fragment\` FOREIGN KEY (\`reward_fragment_id\`) REFERENCES \`fragment\` (\`id\`) ON DELETE RESTRICT ON UPDATE RESTRICT
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`,
    );

    await queryRunner.query(
      `CREATE TABLE \`story_choice\` (
        \`id\` VARCHAR(64) NOT NULL,
        \`node_id\` VARCHAR(64) NOT NULL,
        \`text\` VARCHAR(500) NOT NULL,
        \`next_node_id\` VARCHAR(64) NULL,
        \`sort_order\` SMALLINT UNSIGNED NOT NULL,
        \`prerequisite_json\` JSON NULL,
        \`content_version\` VARCHAR(32) NOT NULL,
        \`created_at\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        \`updated_at\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`uq_story_choice_node_sort\` (\`node_id\`, \`sort_order\`),
        KEY \`idx_story_choice_next_node_id\` (\`next_node_id\`),
        CONSTRAINT \`fk_story_choice_node\` FOREIGN KEY (\`node_id\`) REFERENCES \`story_node\` (\`id\`) ON DELETE RESTRICT ON UPDATE RESTRICT,
        CONSTRAINT \`fk_story_choice_next_node\` FOREIGN KEY (\`next_node_id\`) REFERENCES \`story_node\` (\`id\`) ON DELETE RESTRICT ON UPDATE RESTRICT
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`,
    );

    await queryRunner.query(
      `CREATE TABLE \`scene_layout\` (
        \`id\` VARCHAR(64) NOT NULL,
        \`location_id\` VARCHAR(64) NOT NULL,
        \`layout_version\` INT UNSIGNED NOT NULL,
        \`schema_version\` INT UNSIGNED NOT NULL,
        \`compatible_from_version\` INT UNSIGNED NOT NULL,
        \`layout_json\` JSON NOT NULL,
        \`content_version\` VARCHAR(32) NOT NULL,
        \`created_at\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        \`updated_at\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`uq_scene_layout_location_version\` (\`location_id\`, \`layout_version\`),
        CONSTRAINT \`chk_scene_layout_compatible_from\` CHECK (compatible_from_version >= 1 AND compatible_from_version <= layout_version),
        CONSTRAINT \`fk_scene_layout_location\` FOREIGN KEY (\`location_id\`) REFERENCES \`location\` (\`id\`) ON DELETE RESTRICT ON UPDATE RESTRICT
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`,
    );

    await queryRunner.query(
      `CREATE TABLE \`playthrough\` (
        \`id\` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
        \`user_id\` BIGINT UNSIGNED NOT NULL,
        \`status\` ENUM('active', 'ended') NOT NULL DEFAULT 'active',
        \`current_location_id\` VARCHAR(64) NOT NULL,
        \`current_node_id\` VARCHAR(64) NULL,
        \`ending_node_id\` VARCHAR(64) NULL,
        \`version\` INT UNSIGNED NOT NULL DEFAULT 1,
        \`active_slot\` TINYINT UNSIGNED GENERATED ALWAYS AS (IF(\`status\` = 'active', 1, NULL)) STORED,
        \`ended_at\` DATETIME(3) NULL,
        \`created_at\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        \`updated_at\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`uq_playthrough_user_active_slot\` (\`user_id\`, \`active_slot\`),
        UNIQUE KEY \`uq_playthrough_id_user\` (\`id\`, \`user_id\`),
        KEY \`idx_playthrough_user_status\` (\`user_id\`, \`status\`),
        KEY \`idx_playthrough_user_updated\` (\`user_id\`, \`updated_at\`),
        KEY \`idx_playthrough_current_location_id\` (\`current_location_id\`),
        KEY \`idx_playthrough_current_node_id\` (\`current_node_id\`),
        KEY \`idx_playthrough_ending_node_id\` (\`ending_node_id\`),
        CONSTRAINT \`chk_playthrough_status\` CHECK ((status = 'ended' AND ending_node_id IS NOT NULL AND current_node_id IS NULL AND ended_at IS NOT NULL) OR (status = 'active' AND ending_node_id IS NULL AND ended_at IS NULL)),
        CONSTRAINT \`fk_playthrough_user\` FOREIGN KEY (\`user_id\`) REFERENCES \`user\` (\`id\`) ON DELETE RESTRICT ON UPDATE RESTRICT,
        CONSTRAINT \`fk_playthrough_current_location\` FOREIGN KEY (\`current_location_id\`) REFERENCES \`location\` (\`id\`) ON DELETE RESTRICT ON UPDATE RESTRICT,
        CONSTRAINT \`fk_playthrough_current_node\` FOREIGN KEY (\`current_node_id\`) REFERENCES \`story_node\` (\`id\`) ON DELETE RESTRICT ON UPDATE RESTRICT,
        CONSTRAINT \`fk_playthrough_ending_node\` FOREIGN KEY (\`ending_node_id\`) REFERENCES \`story_node\` (\`id\`) ON DELETE RESTRICT ON UPDATE RESTRICT
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`,
    );

    await queryRunner.query(
      `INSERT INTO \`typeorm_metadata\` (\`type\`, \`database\`, \`schema\`, \`table\`, \`name\`, \`value\`)
       VALUES ('GENERATED_COLUMN', NULL, DATABASE(), 'playthrough', 'active_slot', ?)`,
      [`IF(\`status\` = 'active', 1, NULL)`],
    );

    await queryRunner.query(
      `CREATE TABLE \`playthrough_fragment\` (
        \`playthrough_id\` BIGINT UNSIGNED NOT NULL,
        \`fragment_id\` VARCHAR(64) NOT NULL,
        \`source_node_id\` VARCHAR(64) NULL,
        \`collected_at\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        PRIMARY KEY (\`playthrough_id\`, \`fragment_id\`),
        KEY \`idx_playthrough_fragment_fragment_id\` (\`fragment_id\`),
        KEY \`idx_playthrough_fragment_source_node_id\` (\`source_node_id\`),
        CONSTRAINT \`fk_playthrough_fragment_playthrough\` FOREIGN KEY (\`playthrough_id\`) REFERENCES \`playthrough\` (\`id\`) ON DELETE CASCADE ON UPDATE RESTRICT,
        CONSTRAINT \`fk_playthrough_fragment_fragment\` FOREIGN KEY (\`fragment_id\`) REFERENCES \`fragment\` (\`id\`) ON DELETE RESTRICT ON UPDATE RESTRICT,
        CONSTRAINT \`fk_playthrough_fragment_source_node\` FOREIGN KEY (\`source_node_id\`) REFERENCES \`story_node\` (\`id\`) ON DELETE RESTRICT ON UPDATE RESTRICT
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`,
    );

    await queryRunner.query(
      `CREATE TABLE \`playthrough_choice_log\` (
        \`id\` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
        \`user_id\` BIGINT UNSIGNED NOT NULL,
        \`playthrough_id\` BIGINT UNSIGNED NOT NULL,
        \`idempotency_key\` VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
        \`request_hash\` CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
        \`node_id\` VARCHAR(64) NOT NULL,
        \`choice_id\` VARCHAR(64) NOT NULL,
        \`next_node_id\` VARCHAR(64) NULL,
        \`result_version\` INT UNSIGNED NOT NULL,
        \`response_schema_version\` INT UNSIGNED NOT NULL,
        \`result_json\` JSON NOT NULL,
        \`created_at\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`uq_choice_log_user_idempotency\` (\`user_id\`, \`idempotency_key\`),
        UNIQUE KEY \`uq_choice_log_playthrough_node\` (\`playthrough_id\`, \`node_id\`),
        KEY \`idx_choice_log_playthrough_user\` (\`playthrough_id\`, \`user_id\`),
        KEY \`idx_choice_log_choice_id\` (\`choice_id\`),
        KEY \`idx_choice_log_node_id\` (\`node_id\`),
        KEY \`idx_choice_log_next_node_id\` (\`next_node_id\`),
        CONSTRAINT \`chk_choice_log_idempotency_length\` CHECK (CHAR_LENGTH(idempotency_key) BETWEEN 1 AND 64),
        CONSTRAINT \`chk_choice_log_request_hash_format\` CHECK (request_hash REGEXP '^[0-9a-f]{64}$'),
        CONSTRAINT \`chk_choice_log_response_schema_version\` CHECK (response_schema_version >= 1),
        CONSTRAINT \`fk_choice_log_user\` FOREIGN KEY (\`user_id\`) REFERENCES \`user\` (\`id\`) ON DELETE RESTRICT ON UPDATE RESTRICT,
        CONSTRAINT \`fk_choice_log_playthrough_user\` FOREIGN KEY (\`playthrough_id\`, \`user_id\`) REFERENCES \`playthrough\` (\`id\`, \`user_id\`) ON DELETE CASCADE ON UPDATE RESTRICT,
        CONSTRAINT \`fk_choice_log_node\` FOREIGN KEY (\`node_id\`) REFERENCES \`story_node\` (\`id\`) ON DELETE RESTRICT ON UPDATE RESTRICT,
        CONSTRAINT \`fk_choice_log_choice\` FOREIGN KEY (\`choice_id\`) REFERENCES \`story_choice\` (\`id\`) ON DELETE RESTRICT ON UPDATE RESTRICT,
        CONSTRAINT \`fk_choice_log_next_node\` FOREIGN KEY (\`next_node_id\`) REFERENCES \`story_node\` (\`id\`) ON DELETE RESTRICT ON UPDATE RESTRICT
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`,
    );

    await queryRunner.query(
      `CREATE TABLE \`save_snapshot\` (
        \`id\` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
        \`playthrough_id\` BIGINT UNSIGNED NOT NULL,
        \`version\` INT UNSIGNED NOT NULL,
        \`schema_version\` INT UNSIGNED NOT NULL,
        \`content_version\` VARCHAR(32) NOT NULL,
        \`status\` ENUM('active', 'ended') NOT NULL,
        \`location_id\` VARCHAR(64) NOT NULL,
        \`layout_version\` INT UNSIGNED NOT NULL,
        \`current_node_id\` VARCHAR(64) NULL,
        \`ending_node_id\` VARCHAR(64) NULL,
        \`snapshot_json\` JSON NOT NULL,
        \`created_at\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`uq_save_snapshot_playthrough_version\` (\`playthrough_id\`, \`version\`),
        KEY \`idx_save_snapshot_location_layout\` (\`location_id\`, \`layout_version\`),
        KEY \`idx_save_snapshot_current_node_id\` (\`current_node_id\`),
        KEY \`idx_save_snapshot_ending_node_id\` (\`ending_node_id\`),
        CONSTRAINT \`chk_save_snapshot_status\` CHECK ((status = 'ended' AND ending_node_id IS NOT NULL AND current_node_id IS NULL) OR (status = 'active' AND ending_node_id IS NULL)),
        CONSTRAINT \`fk_save_snapshot_playthrough\` FOREIGN KEY (\`playthrough_id\`) REFERENCES \`playthrough\` (\`id\`) ON DELETE CASCADE ON UPDATE RESTRICT,
        CONSTRAINT \`fk_save_snapshot_layout\` FOREIGN KEY (\`location_id\`, \`layout_version\`) REFERENCES \`scene_layout\` (\`location_id\`, \`layout_version\`) ON DELETE RESTRICT ON UPDATE RESTRICT,
        CONSTRAINT \`fk_save_snapshot_current_node\` FOREIGN KEY (\`current_node_id\`) REFERENCES \`story_node\` (\`id\`) ON DELETE RESTRICT ON UPDATE RESTRICT,
        CONSTRAINT \`fk_save_snapshot_ending_node\` FOREIGN KEY (\`ending_node_id\`) REFERENCES \`story_node\` (\`id\`) ON DELETE RESTRICT ON UPDATE RESTRICT
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DELETE FROM \`typeorm_metadata\` WHERE \`type\` = 'GENERATED_COLUMN' AND \`schema\` = DATABASE() AND \`table\` = 'playthrough' AND \`name\` = 'active_slot'`,
    );
    await queryRunner.query('DROP TABLE IF EXISTS `save_snapshot`');
    await queryRunner.query('DROP TABLE IF EXISTS `playthrough_choice_log`');
    await queryRunner.query('DROP TABLE IF EXISTS `playthrough_fragment`');
    await queryRunner.query('DROP TABLE IF EXISTS `playthrough`');
    await queryRunner.query('DROP TABLE IF EXISTS `scene_layout`');
    await queryRunner.query('DROP TABLE IF EXISTS `story_choice`');
    await queryRunner.query('DROP TABLE IF EXISTS `story_node`');
    await queryRunner.query('DROP TABLE IF EXISTS `fragment`');
    await queryRunner.query('DROP TABLE IF EXISTS `location`');
    await queryRunner.query('DROP TABLE IF EXISTS `user`');
  }
}
