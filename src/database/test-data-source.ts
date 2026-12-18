import 'reflect-metadata';
import { DataSource } from 'typeorm';
import { loadEnv } from '../config/load-env';
import { buildDataSourceOptions } from './typeorm.config';

const env = loadEnv();

export default new DataSource(buildDataSourceOptions(env, env.DB_TEST_DATABASE));
