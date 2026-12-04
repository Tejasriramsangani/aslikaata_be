import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockState = vi.hoisted(() => ({
  instances: [] as Array<any>,
  connectBehavior: 'success' as 'success' | 'reject' | 'pending',
  createAdapter: vi.fn(() => ({ adapter: 'redis' })),
}));

vi.mock('ioredis', async () => {
  const { EventEmitter } = await import('node:events');
  class FakeRedis extends EventEmitter {
    options: any;
    connectCalls = 0;
    disconnectCalls = 0;

    constructor(target?: string | Record<string, unknown>, options: any = {}) {
      super();
      this.options = typeof target === 'object' && target !== null ? target : options;
      mockState.instances.push(this);
    }

    duplicate() {
      return new FakeRedis(undefined, this.options);
    }

    connect() {
      this.connectCalls += 1;
      if (mockState.connectBehavior === 'reject') return Promise.reject(new Error('redis unavailable'));
      if (mockState.connectBehavior === 'pending') return new Promise<void>(() => {});
      (this as any).status = 'ready';
      this.emit('ready');
      return Promise.resolve();
    }

    disconnect() {
      this.disconnectCalls += 1;
      (this as any).status = 'end';
      this.emit('end');
    }
  }
  return { Redis: FakeRedis };
});

vi.mock('@socket.io/redis-adapter', () => ({ createAdapter: mockState.createAdapter }));

import { RealtimeGateway } from '../src/modules/realtime/realtime.gateway.js';

const makeGateway = () => new RealtimeGateway(
  {} as any,
  { get: (key: string) => key === 'REDIS_URL' ? 'redis://redis.internal:6379' : undefined } as any,
  {} as any,
  {} as any,
  {} as any,
  {} as any,
  {} as any,
);

describe('RealtimeGateway Redis lifecycle', () => {
  beforeEach(() => {
    mockState.instances = [];
    mockState.connectBehavior = 'success';
    mockState.createAdapter.mockClear();
    vi.useRealTimers();
  });

  it('mounts separate publisher/subscriber clients with capped reconnect and closes both on shutdown', async () => {
    const gateway = makeGateway();
    const server = { adapter: vi.fn() };

    await gateway.afterInit(server as any);

    expect(mockState.instances).toHaveLength(2);
    expect(mockState.instances.map((client) => client.connectCalls)).toEqual([1, 1]);
    expect(server.adapter).toHaveBeenCalledTimes(1);
    expect(mockState.createAdapter).toHaveBeenCalledWith(...mockState.instances);
    const retryStrategy = mockState.instances[0].options.retryStrategy;
    expect(retryStrategy(1)).toBe(500);
    expect(retryStrategy(2)).toBe(1000);
    expect(retryStrategy(20)).toBe(15000);

    gateway.onModuleDestroy();
    expect(mockState.instances.map((client) => client.disconnectCalls)).toEqual([1, 1]);
  });

  it('falls back to the in-memory adapter and closes clients when Redis startup fails', async () => {
    vi.useFakeTimers();
    mockState.connectBehavior = 'reject';
    const gateway = makeGateway();
    const server = { adapter: vi.fn() };
    const startup = gateway.afterInit(server as any);

    await vi.advanceTimersByTimeAsync(5000);
    await startup;

    expect(server.adapter).not.toHaveBeenCalled();
    expect(mockState.instances.map((client) => client.disconnectCalls)).toEqual([1, 1]);
    gateway.onModuleDestroy();
    vi.useRealTimers();
  });

  it('bounds Redis startup wait and disconnects clients when connection attempts hang', async () => {
    vi.useFakeTimers();
    mockState.connectBehavior = 'pending';
    const gateway = makeGateway();
    const server = { adapter: vi.fn() };
    const startup = gateway.afterInit(server as any);

    await vi.advanceTimersByTimeAsync(5000);
    await startup;

    expect(server.adapter).not.toHaveBeenCalled();
    expect(mockState.instances.map((client) => client.disconnectCalls)).toEqual([1, 1]);
    vi.useRealTimers();
  });
});
