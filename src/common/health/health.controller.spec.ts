import type { DataSource } from 'typeorm';
import { DomainException } from '../domain.exception';
import { HealthController } from './health.controller';

function createController(isInitialized: boolean, query: jest.Mock): HealthController {
  return new HealthController({
    isInitialized,
    query,
  } as unknown as DataSource);
}

describe('HealthController', () => {
  it('returns liveness status without touching the database', () => {
    const query = jest.fn();
    const controller = createController(false, query);

    expect(controller.getHealth()).toEqual({
      status: 'ok',
      service: '3d-visual-novel-backend',
    });
    expect(query).not.toHaveBeenCalled();
  });

  it('runs SELECT 1 for readiness when DataSource is initialized', async () => {
    const query = jest.fn().mockResolvedValue([{ '1': 1 }]);
    const controller = createController(true, query);

    await expect(controller.getReady()).resolves.toEqual({
      status: 'ok',
      service: '3d-visual-novel-backend',
    });
    expect(query).toHaveBeenCalledWith('SELECT 1');
  });

  it('throws 503 SERVICE_UNAVAILABLE when DataSource is not initialized', async () => {
    const query = jest.fn();
    const controller = createController(false, query);

    await expect(controller.getReady()).rejects.toMatchObject({
      code: 'SERVICE_UNAVAILABLE',
      message: '数据库连接未就绪',
    });
    await controller.getReady().catch((error: unknown) => {
      expect(error).toBeInstanceOf(DomainException);
      expect((error as DomainException).getStatus()).toBe(503);
    });
    expect(query).not.toHaveBeenCalled();
  });

  it('throws 503 SERVICE_UNAVAILABLE when SELECT 1 fails', async () => {
    const query = jest.fn().mockRejectedValue(new Error('connection lost'));
    const controller = createController(true, query);

    await expect(controller.getReady()).rejects.toMatchObject({
      code: 'SERVICE_UNAVAILABLE',
    });
  });
});
