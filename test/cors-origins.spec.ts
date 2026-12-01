import { afterEach, describe, expect, it, vi } from 'vitest';
import { corsOriginCallback, getAllowedWebOrigins, isAllowedWebOrigin, socketOriginCallback } from '../src/common/config/cors-origins.js';

describe('HTTP and Socket.IO CORS allowlist', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('allows the three loopback development frontends and Capacitor HTTPS origin by default', () => {
    vi.stubEnv('NODE_ENV', 'development');
    delete process.env.CORS_ALLOWED_ORIGINS;
    expect(getAllowedWebOrigins()).toContain('http://localhost:3000');
    expect(getAllowedWebOrigins()).toContain('http://localhost:3001');
    expect(getAllowedWebOrigins()).toContain('http://localhost:3002');
    expect(isAllowedWebOrigin('https://localhost')).toBe(true);
    expect(isAllowedWebOrigin('https://unknown.example')).toBe(false);
  });

  it('uses only explicitly configured origins when provided', () => {
    vi.stubEnv('NODE_ENV', 'development');
    vi.stubEnv('CORS_ALLOWED_ORIGINS', 'https://admin.example.test,https://employee.example.test');
    expect(isAllowedWebOrigin('https://admin.example.test')).toBe(true);
    expect(isAllowedWebOrigin('http://localhost:3001')).toBe(false);
  });

  it('fails closed for browser origins in production when the allowlist is absent', () => {
    vi.stubEnv('NODE_ENV', 'production');
    delete process.env.CORS_ALLOWED_ORIGINS;
    expect(isAllowedWebOrigin('https://admin.example.test')).toBe(false);
    expect(isAllowedWebOrigin(undefined)).toBe(true);
  });

  it('passes the decision through the CORS callback without reflecting arbitrary origins', () => {
    vi.stubEnv('NODE_ENV', 'development');
    delete process.env.CORS_ALLOWED_ORIGINS;
    const callback = vi.fn();
    corsOriginCallback('http://localhost:3001', callback);
    corsOriginCallback('https://attacker.example', callback);
    expect(callback).toHaveBeenNthCalledWith(1, null, true);
    expect(callback).toHaveBeenNthCalledWith(2, null, false);
  });

  it('checks Socket.IO polling and WebSocket handshake origins against the same allowlist', () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('CORS_ALLOWED_ORIGINS', 'https://admin.aslikaata.in,https://localhost');
    const callback = vi.fn();

    socketOriginCallback({ headers: { origin: 'https://localhost' } }, callback);
    socketOriginCallback({ headers: { origin: 'https://admin.aslikaata.in' } }, callback);
    socketOriginCallback({ headers: { origin: 'https://untrusted.example' } }, callback);

    expect(callback).toHaveBeenNthCalledWith(1, null, true);
    expect(callback).toHaveBeenNthCalledWith(2, null, true);
    expect(callback).toHaveBeenNthCalledWith(3, null, false);
  });
});
