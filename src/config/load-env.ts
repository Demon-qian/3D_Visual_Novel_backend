import { config as loadDotenv } from 'dotenv';
import { validateEnv, type Env } from './env';

export function loadEnv(envPath = '.env'): Env {
  loadDotenv({ path: envPath, quiet: true });
  return validateEnv(process.env);
}
