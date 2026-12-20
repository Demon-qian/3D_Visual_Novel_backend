import bcrypt from 'bcryptjs';
import { validateEnv, type Env } from '../config/env';
import { type AuthRepository } from './auth.repository';
import { AuthService } from './auth.service';
import { type UserEntity } from './entities/user.entity';
import { LoginRateLimiter } from './login-rate-limiter.service';
import { SessionTokenService } from './session-token.service';

const env: Env = validateEnv({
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
  SESSION_SECRET: 'a'.repeat(32),
  PASSWORD_HASH_ROUNDS: '10',
});

describe('AuthService', () => {
  const passwordHash = bcrypt.hashSync('correct-password', 10);
  const user = {
    id: '7',
    username: 'demo_player',
    displayName: '演示玩家',
    passwordHash,
  } as UserEntity;

  function createService() {
    const repository = {
      findByUsernameWithPassword: jest.fn(),
      findById: jest.fn(),
      updatePasswordHash: jest.fn(),
    };
    const service = new AuthService(
      repository as unknown as AuthRepository,
      new SessionTokenService(env),
      new LoginRateLimiter(),
      env,
    );
    return { service, repository };
  }

  it('logs in with bcrypt verification and issues session + csrf token', async () => {
    const { service, repository } = createService();
    repository.findByUsernameWithPassword.mockResolvedValue(user);

    const result = await service.login(
      '  Demo_Player  ',
      'correct-password',
      '127.0.0.1',
    );

    expect(repository.findByUsernameWithPassword).toHaveBeenCalledWith(
      'demo_player',
    );
    expect(result.user).toEqual({
      id: '7',
      username: 'demo_player',
      displayName: '演示玩家',
    });
    expect(result.sessionToken.split('.')).toHaveLength(2);
    expect(result.csrfToken.length).toBeGreaterThanOrEqual(32);
    expect(new SessionTokenService(env).verify(result.sessionToken)).toMatchObject({
      userId: '7',
      csrf: result.csrfToken,
    });
    expect(repository.updatePasswordHash).not.toHaveBeenCalled();
  });

  it('performs a dummy bcrypt comparison when the user does not exist', async () => {
    const { service, repository } = createService();
    repository.findByUsernameWithPassword.mockResolvedValue(null);
    const compareSpy = jest.spyOn(bcrypt, 'compare');

    await expect(
      service.login('unknown_user', 'wrong-password', '127.0.0.1'),
    ).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS' });
    expect(compareSpy).toHaveBeenCalledTimes(1);
    compareSpy.mockRestore();
  });

  it('rejects invalid credentials and rate limits repeated failures', async () => {
    const { service, repository } = createService();
    repository.findByUsernameWithPassword.mockResolvedValue(user);

    await expect(
      service.login('demo_player', 'wrong-password', '127.0.0.1'),
    ).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS' });
    for (let attempt = 0; attempt < 4; attempt += 1) {
      await expect(
        service.login('demo_player', 'wrong-password', '127.0.0.1'),
      ).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS' });
    }
    await expect(
      service.login('demo_player', 'correct-password', '127.0.0.1'),
    ).rejects.toMatchObject({ code: 'TOO_MANY_ATTEMPTS' });
  });

  it('returns the session user for a valid token and null for an invalid one', async () => {
    const { service, repository } = createService();
    repository.findById.mockResolvedValue(user);
    const validToken = new SessionTokenService(env).sign('7');

    await expect(service.getSession(validToken)).resolves.toEqual({
      authenticated: true,
      user: { id: '7', username: 'demo_player', displayName: '演示玩家' },
      csrfCookieName: 'vn_csrf',
    });
    await expect(service.getSession('bad-token')).resolves.toEqual({
      authenticated: false,
      user: null,
      csrfCookieName: 'vn_csrf',
    });
    await expect(service.getSession(undefined)).resolves.toEqual({
      authenticated: false,
      user: null,
      csrfCookieName: 'vn_csrf',
    });
  });

  it('rehashes the password when stored bcrypt cost is lower than configured', async () => {
    const weakHash = bcrypt.hashSync('correct-password', 4);
    const { service, repository } = createService();
    repository.findByUsernameWithPassword.mockResolvedValue({
      ...user,
      passwordHash: weakHash,
    });

    await service.login('demo_player', 'correct-password', '127.0.0.1');

    expect(repository.updatePasswordHash).toHaveBeenCalledTimes(1);
    const [userId, newHash] = repository.updatePasswordHash.mock.calls[0] as [
      string,
      string,
    ];
    expect(userId).toBe('7');
    expect(bcrypt.getRounds(newHash)).toBe(10);
  });
});
