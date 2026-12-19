import bcrypt from 'bcryptjs';
import type { EntityManager } from 'typeorm';
import { UserEntity } from '../../auth/entities/user.entity';

// 课程演示专用账号标识；密码只从 env(SEED_DEMO_PASSWORD) 读取，不在代码内硬编码。
export const DEMO_ACCOUNT = {
  username: 'demo_player',
  displayName: '演示玩家',
} as const;

export interface DemoUserSeedResult {
  username: string;
  created: boolean;
}

/**
 * 幂等写入演示账号：已存在时不重复创建、不覆盖已有密码哈希。
 */
export async function seedDemoUser(
  manager: EntityManager,
  password: string,
  passwordHashRounds: number,
): Promise<DemoUserSeedResult> {
  const repository = manager.getRepository(UserEntity);
  const existing = await repository.findOneBy({ username: DEMO_ACCOUNT.username });
  if (existing) {
    return { username: DEMO_ACCOUNT.username, created: false };
  }

  const passwordHash = await bcrypt.hash(password, passwordHashRounds);
  await repository.insert({
    username: DEMO_ACCOUNT.username,
    passwordHash,
    displayName: DEMO_ACCOUNT.displayName,
  });

  return { username: DEMO_ACCOUNT.username, created: true };
}
