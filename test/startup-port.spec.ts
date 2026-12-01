import { describe, expect, it } from 'vitest';
import { getListenHost } from '../src/common/startup/port.js';

describe('backend listen host', () => {
  it('binds isolated browser E2E to loopback', () => {
    expect(getListenHost(true)).toBe('127.0.0.1');
  });

  it('preserves the existing default bind behavior outside isolated E2E', () => {
    expect(getListenHost(false)).toBeUndefined();
  });

  it('allows an explicitly requested loopback bind for controlled local staging verification', () => {
    expect(getListenHost(false, '127.0.0.1')).toBe('127.0.0.1');
    expect(getListenHost(false, '::1')).toBe('::1');
    expect(getListenHost(false, '0.0.0.0')).toBeUndefined();
  });
});
