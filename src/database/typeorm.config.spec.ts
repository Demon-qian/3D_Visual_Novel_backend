import 'reflect-metadata';
import { DataSource } from 'typeorm';
import { validateEnv } from '../config/env';
import { buildDataSourceOptions } from './typeorm.config';

class MetadataTestDataSource extends DataSource {
  public async prepareMetadata(): Promise<void> {
    await this.buildMetadatas();
  }
}

const env = validateEnv({
  NODE_ENV: 'test',
  PORT: '3000',
  CORS_ORIGIN: 'http://localhost:5173',
  DB_HOST: '127.0.0.1',
  DB_PORT: '3308',
  DB_USERNAME: 'vn_app',
  DB_PASSWORD: '',
  DB_DATABASE: 'vn_game',
  DB_TEST_DATABASE: 'vn_game_test',
  DB_SYNCHRONIZE: 'false',
  SESSION_SECRET: 'sQ7vP2mX9cR4tL8wN3yB6hK1zF5jD0aE',
});

describe('buildDataSourceOptions', () => {
  it('builds MySQL options with synchronize disabled and dev database', () => {
    const options = buildDataSourceOptions(env);

    expect(options.type).toBe('mysql');
    expect(options.synchronize).toBe(false);
    expect(options.migrationsRun).toBe(false);
    if (options.type === 'mysql') {
      expect(options.host).toBe('127.0.0.1');
      expect(options.port).toBe(3308);
      expect(options.database).toBe('vn_game');
    }
  });

  it('can target the configured test database', () => {
    const options = buildDataSourceOptions(env, env.DB_TEST_DATABASE);

    expect(options.type).toBe('mysql');
    if (options.type === 'mysql') {
      expect(options.database).toBe('vn_game_test');
    }
  });

  it('registers the ten business entities', () => {
    const options = buildDataSourceOptions(env);
    const entities: unknown = options.entities;

    expect(Array.isArray(entities)).toBe(true);
    const classNames = (entities as unknown[])
      .map((entity) => {
        if (typeof entity !== 'function') {
          throw new Error(`expected entity class, got ${typeof entity}`);
        }
        return (entity as { name: string }).name;
      })
      .sort();

    expect(classNames).toEqual([
      'FragmentEntity',
      'LocationEntity',
      'PlaythroughChoiceLogEntity',
      'PlaythroughEntity',
      'PlaythroughFragmentEntity',
      'SaveSnapshotEntity',
      'SceneLayoutEntity',
      'StoryChoiceEntity',
      'StoryNodeEntity',
      'UserEntity',
    ]);
  });

  it('builds metadata for all ten entities without connecting to MySQL', async () => {
    const dataSource = new MetadataTestDataSource(buildDataSourceOptions(env));

    await dataSource.prepareMetadata();

    expect(dataSource.entityMetadatas).toHaveLength(10);
  });

  it('allows public key retrieval by default outside production', () => {
    const options = buildDataSourceOptions(env);

    expect(options.extra).toMatchObject({ allowPublicKeyRetrieval: true });
    expect((options as { ssl?: unknown }).ssl).toBeUndefined();
  });

  it('disables public key retrieval by default in production and supports TLS', () => {
    const envSchemaEnv = validateEnv({
      NODE_ENV: 'production',
      PORT: '3000',
      CORS_ORIGIN: 'https://game.example.com',
      DB_HOST: 'db.example.com',
      DB_PORT: '3306',
      DB_USERNAME: 'vn_app',
      DB_PASSWORD: 'strong-password',
      DB_DATABASE: 'vn_game',
      DB_TEST_DATABASE: 'vn_game_test',
      DB_SYNCHRONIZE: 'false',
      SESSION_SECRET: 'sQ7vP2mX9cR4tL8wN3yB6hK1zF5jD0aE',
    });
    const options = buildDataSourceOptions(envSchemaEnv);
    expect(options.extra).toMatchObject({
      allowPublicKeyRetrieval: false,
    });
    expect((options as { ssl?: unknown }).ssl).toBeUndefined();

    const tlsEnv = validateEnv({
      NODE_ENV: 'production',
      PORT: '3000',
      CORS_ORIGIN: 'https://game.example.com',
      DB_HOST: 'db.example.com',
      DB_PORT: '3306',
      DB_USERNAME: 'vn_app',
      DB_PASSWORD: 'strong-password',
      DB_DATABASE: 'vn_game',
      DB_TEST_DATABASE: 'vn_game_test',
      DB_SYNCHRONIZE: 'false',
      DB_SSL: 'true',
      DB_ALLOW_PUBLIC_KEY_RETRIEVAL: 'true',
      SESSION_SECRET: 'sQ7vP2mX9cR4tL8wN3yB6hK1zF5jD0aE',
    });
    const tlsOptions = buildDataSourceOptions(tlsEnv);
    expect(tlsOptions.extra).toMatchObject({ allowPublicKeyRetrieval: true });
    expect((tlsOptions as { ssl?: unknown }).ssl).toEqual({
      rejectUnauthorized: true,
    });
  });
});
