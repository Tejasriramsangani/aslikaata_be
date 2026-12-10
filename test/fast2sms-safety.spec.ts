import { afterEach, describe, expect, it, vi } from 'vitest';
import { Fast2SmsService } from '../src/modules/identity/sms/fast2sms.service.js';

describe('P2.2D Fast2SmsService safety guard', () => {
  const originalNodeEnv = process.env.NODE_ENV;
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    process.env.NODE_ENV = originalNodeEnv;
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('blocks live Fast2SMS fetch in development and test environments', async () => {
    const fetchMock = vi.fn();
    globalThis.fetch = fetchMock as any;

    const config = {
      get: (key: string) => (key === 'FAST2SMS_API_KEY' ? 'test-key' : undefined),
    };
    const service = new Fast2SmsService(config as any);

    process.env.NODE_ENV = 'development';
    await expect(service.sendOtp('9876543210', '123456')).resolves.toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();

    process.env.NODE_ENV = 'test';
    await expect(service.sendOtp('9876543210', '123456')).resolves.toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
