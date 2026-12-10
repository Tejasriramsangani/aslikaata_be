import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { IdentityService } from '../src/modules/identity/identity.service.js';
import { JwtStrategy } from '../src/modules/identity/strategies/jwt.strategy.js';
import { CryptoUtil } from '../src/common/utils/crypto.util.js';
import { UserRole } from '../src/common/decorators/roles.decorator.js';
import { UserStatus } from '../src/modules/identity/schemas/user.schema.js';
import {
  getAccessTokenExpiresIn,
  getSessionPolicy,
  resolveSessionRole,
  sessionDeadlines,
  SESSION_ACTIVITY_MIN_WRITE_INTERVAL_MS,
  validateSessionConfiguration,
} from '../src/modules/identity/session-policy.js';

const OID = (n: number) => n.toString(16).padStart(24, '0');
const execQuery = <T>(value: T) => ({ exec: async () => value });

describe('identity session policy', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('uses the proposed role defaults and caps configuration so it cannot weaken them', () => {
    expect(getSessionPolicy('CUSTOMER')).toEqual({ inactivityMs: 90 * 86_400_000, absoluteMs: 90 * 86_400_000 });
    expect(getSessionPolicy('EMPLOYEE')).toEqual({ inactivityMs: 30 * 86_400_000, absoluteMs: 30 * 86_400_000 });
    expect(getSessionPolicy('ADMIN')).toEqual({ inactivityMs: 30 * 86_400_000, absoluteMs: 30 * 86_400_000 });

    const longer = getSessionPolicy('EMPLOYEE', (name) => ({
      SESSION_EMPLOYEE_INACTIVITY_DAYS: '100',
      SESSION_EMPLOYEE_ABSOLUTE_DAYS: '500',
    }[name]));
    expect(longer).toEqual({ inactivityMs: 30 * 86_400_000, absoluteMs: 30 * 86_400_000 });

    const stricter = getSessionPolicy('ADMIN', (name) => ({
      SESSION_ADMIN_INACTIVITY_MINUTES: '10',
      SESSION_ADMIN_ABSOLUTE_HOURS: '2',
    }[name]));
    expect(stricter).toEqual({ inactivityMs: 10 * 60_000, absoluteMs: 2 * 3_600_000 });
  });

  it('keeps inactivity no later than absolute expiry and fixes absolute expiry to family creation', () => {
    const familyCreatedAt = new Date('2026-01-01T00:00:00.000Z');
    const recentActivity = new Date('2026-03-30T00:00:00.000Z');
    const deadlines = sessionDeadlines('CUSTOMER', familyCreatedAt, recentActivity);
    expect(deadlines.absoluteExpiresAt.toISOString()).toBe('2026-04-01T00:00:00.000Z');
    expect(deadlines.expiresAt.toISOString()).toBe('2026-04-01T00:00:00.000Z');
  });

  it('defaults access tokens to 15 minutes and permits only shorter configured lifetimes', () => {
    expect(getAccessTokenExpiresIn()).toBe('900000ms');
    expect(getAccessTokenExpiresIn('5m')).toBe('300000ms');
    expect(getAccessTokenExpiresIn('2h')).toBe('900000ms');
    expect(() => getAccessTokenExpiresIn('forever')).toThrow();
    expect(() => getAccessTokenExpiresIn('0s')).toThrow();
  });

  it('validates every configurable policy at boot and fails closed on ambiguous legacy roles', () => {
    expect(() => validateSessionConfiguration((name) => ({ SESSION_EMPLOYEE_ABSOLUTE_DAYS: 'broken' }[name]))).toThrow();
    expect(() => getSessionPolicy('CUSTOMER', (name) => name === 'SESSION_CUSTOMER_INACTIVITY_DAYS' ? '0.5' : undefined)).toThrow();
    expect(resolveSessionRole('CUSTOMER', ['CUSTOMER', 'ADMIN'])).toBe('CUSTOMER');
    expect(resolveSessionRole(undefined, ['CUSTOMER'])).toBe('CUSTOMER');
    expect(resolveSessionRole(undefined, ['CUSTOMER', 'EMPLOYEE'])).toBeNull();
    expect(resolveSessionRole(undefined, ['CUSTOMER', 'ADMIN'])).toBeNull();
  });
});

describe('identity session enforcement', () => {
  it('rejects access tokens without a finite unexpired exp claim before database lookup', async () => {
    const userFind = vi.fn();
    const sessionFind = vi.fn();
    const strategy = new JwtStrategy(
      { getOrThrow: () => 'unit-test-secret', get: () => undefined } as any,
      {} as any,
      { findById: userFind } as any,
      { findOne: sessionFind } as any,
    );

    await expect(strategy.validate({ sub: OID(1), roles: [UserRole.CUSTOMER], sessionId: OID(2) })).rejects.toThrow(UnauthorizedException);
    await expect(strategy.validate({ sub: OID(1), roles: [UserRole.CUSTOMER], sessionId: OID(2), exp: Math.floor(Date.now() / 1000) - 1 })).rejects.toThrow(UnauthorizedException);
    expect(userFind).not.toHaveBeenCalled();
    expect(sessionFind).not.toHaveBeenCalled();
  });

  it('scopes a multi-role account token to the app role attached to its server session', async () => {
    const now = new Date();
    const session = {
      _id: OID(2), createdAt: now, familyCreatedAt: now, lastActivityAt: now,
      absoluteExpiresAt: new Date(now.getTime() + 90 * 86_400_000),
      expiresAt: new Date(now.getTime() + 30 * 86_400_000), sessionRole: 'CUSTOMER',
    };
    const query = (value: any) => ({ select: () => ({ lean: async () => value }) });
    const strategy = new JwtStrategy(
      { getOrThrow: () => 'unit-test-secret', get: () => undefined } as any,
      { findOne: vi.fn() } as any,
      { findById: () => query({ status: UserStatus.ACTIVE, roles: [UserRole.CUSTOMER, UserRole.ADMIN] }) } as any,
      { findOne: () => query(session) } as any,
    );
    const identity = await strategy.validate({
      sub: OID(1), roles: [UserRole.CUSTOMER], sessionId: OID(2), exp: Math.floor(Date.now() / 1000) + 60,
    });
    expect(identity.roles).toEqual([UserRole.CUSTOMER]);
    await expect(strategy.validate({
      sub: OID(1), roles: [UserRole.CUSTOMER, UserRole.ADMIN], sessionId: OID(2), exp: Math.floor(Date.now() / 1000) + 60,
    })).resolves.toMatchObject({ roles: [UserRole.CUSTOMER] });
  });

  it('rotates a customer refresh token without moving family or inactivity timestamps forward', async () => {
    const now = Date.now();
    const familyCreatedAt = new Date(now - 86_400_000);
    const lastActivityAt = new Date(now - 3_600_000);
    const session = {
      _id: OID(2), userId: OID(1), refreshTokenHash: CryptoUtil.hashSha256('refresh-old'), familyId: 'family-a',
      sessionRole: 'CUSTOMER', familyCreatedAt, lastActivityAt,
      absoluteExpiresAt: new Date(now + 89 * 86_400_000),
      expiresAt: new Date(now + 29 * 86_400_000), revokedAt: null, createdAt: familyCreatedAt,
      deviceInfo: { device: 'test' },
    };
    const { service, rows, create } = makeIdentityService(session, {
      _id: { toString: () => OID(1) }, mobile: '9000000000', roles: [UserRole.CUSTOMER], status: UserStatus.ACTIVE,
    });

    const tokens = await service.refreshSession({ refreshToken: 'refresh-old' } as any);

    expect(session.revokedAt).toBeInstanceOf(Date);
    expect(create).toHaveBeenCalledTimes(1);
    const successor = [...rows.values()].find((row) => row._id !== session._id)!;
    expect(successor.familyId).toBe('family-a');
    expect(successor.familyCreatedAt).toEqual(familyCreatedAt);
    expect(successor.lastActivityAt).toEqual(lastActivityAt);
    expect(successor.expiresAt.getTime()).toBeLessThanOrEqual(session.expiresAt.getTime());
    expect(successor.absoluteExpiresAt).toEqual(session.absoluteExpiresAt);
    expect(successor.refreshTokenHash).toBe(CryptoUtil.hashSha256(tokens.refreshToken));
    expect(tokens.accessToken).toBe('signed-access-token');
  });

  it('preserves the original admin step-up timestamp across refresh without moving it forward', async () => {
    const now = Date.now();
    const reauthenticatedAt = new Date(now - 10 * 60_000);
    const session = {
      _id: OID(2), userId: OID(1), refreshTokenHash: CryptoUtil.hashSha256('admin-refresh'), familyId: 'admin-family',
      sessionRole: 'ADMIN', familyCreatedAt: new Date(now - 60_000), lastActivityAt: new Date(now - 60_000),
      absoluteExpiresAt: new Date(now + 11 * 60 * 60_000), expiresAt: new Date(now + 25 * 60_000),
      reauthenticatedAt, revokedAt: null, createdAt: new Date(now - 60_000),
    };
    const { service, rows } = makeIdentityService(session, {
      _id: { toString: () => OID(1) }, mobile: '9000000016', roles: [UserRole.ADMIN], status: UserStatus.ACTIVE,
    });
    await service.refreshSession({ refreshToken: 'admin-refresh' } as any);
    const successor = [...rows.values()].find((row) => row._id !== session._id)!;
    expect(successor.reauthenticatedAt).toEqual(reauthenticatedAt);
  });

  it('returns the same encrypted rotation response after a lost response with the same request id', async () => {
    const now = Date.now();
    const session = {
      _id: OID(2), userId: OID(1), refreshTokenHash: CryptoUtil.hashSha256('lost-response-refresh'), familyId: 'family-recovery',
      sessionRole: 'CUSTOMER', familyCreatedAt: new Date(now - 86_400_000), lastActivityAt: new Date(now - 3_600_000),
      absoluteExpiresAt: new Date(now + 89 * 86_400_000), expiresAt: new Date(now + 29 * 86_400_000),
      revokedAt: null, createdAt: new Date(now - 86_400_000),
    };
    const { service, updateMany } = makeIdentityService(session, {
      _id: { toString: () => OID(1) }, mobile: '9000000010', roles: [UserRole.CUSTOMER], status: UserStatus.ACTIVE,
    });
    const request = { refreshToken: 'lost-response-refresh', requestId: '61b42f87-9f37-42bc-b8dd-653f5a83e2de' };
    const first = await service.refreshSession(request as any);
    const ciphertext = session.refreshResponseCiphertext;

    expect(ciphertext).toMatch(/^v1\./);
    expect(ciphertext).not.toContain(first.accessToken);
    expect(ciphertext).not.toContain(first.refreshToken);
    expect(await service.refreshSession(request as any)).toEqual(first);
    expect(updateMany).not.toHaveBeenCalled();
  });

  it('supports lost-response recovery from legacy clients that omit a request id', async () => {
    const now = Date.now();
    const session = {
      _id: OID(2), userId: OID(1), refreshTokenHash: CryptoUtil.hashSha256('legacy-lost-response'), familyId: 'legacy-family-recovery',
      sessionRole: 'CUSTOMER', familyCreatedAt: new Date(now - 1000), lastActivityAt: new Date(now - 1000),
      absoluteExpiresAt: new Date(now + 89 * 86_400_000), expiresAt: new Date(now + 29 * 86_400_000),
      revokedAt: null, createdAt: new Date(now - 1000),
    };
    const { service } = makeIdentityService(session, {
      _id: { toString: () => OID(1) }, mobile: '9000000013', roles: [UserRole.CUSTOMER], status: UserStatus.ACTIVE,
    });
    const first = await service.refreshSession({ refreshToken: 'legacy-lost-response' } as any);
    expect(await service.refreshSession({ refreshToken: 'legacy-lost-response' } as any)).toEqual(first);
  });

  it('recovers an ambiguous Mongo write result only for the same refresh request', async () => {
    const now = Date.now();
    const session = {
      _id: OID(2), userId: OID(1), refreshTokenHash: CryptoUtil.hashSha256('ambiguous-refresh'), familyId: 'ambiguous-family',
      sessionRole: 'CUSTOMER', familyCreatedAt: new Date(now - 1000), lastActivityAt: new Date(now - 1000),
      absoluteExpiresAt: new Date(now + 89 * 86_400_000), expiresAt: new Date(now + 29 * 86_400_000),
      revokedAt: null, createdAt: new Date(now - 1000),
    };
    const { service, sessionModel } = makeIdentityService(session, {
      _id: { toString: () => OID(1) }, mobile: '9000000014', roles: [UserRole.CUSTOMER], status: UserStatus.ACTIVE,
    });
    const commit = sessionModel.findOneAndUpdate;
    sessionModel.findOneAndUpdate = (filter: any, update: any, options: any) => ({ exec: async () => {
      await commit(filter, update, options).exec();
      throw new Error('simulated response lost after Mongo commit');
    } });
    const result = await service.refreshSession({
      refreshToken: 'ambiguous-refresh', requestId: '61b42f87-9f37-52bc-b456-653f5a83e2de',
    } as any);
    expect(result.accessToken).toBe('signed-access-token');
    expect(session.refreshResponseCiphertext).toMatch(/^v1\./);
  });

  it('limits refresh-response recovery to two minutes and then treats reuse as replay', async () => {
    const now = Date.now();
    const session = {
      _id: OID(2), userId: OID(1), refreshTokenHash: CryptoUtil.hashSha256('aged-recovery-refresh'), familyId: 'aged-recovery-family',
      sessionRole: 'CUSTOMER', familyCreatedAt: new Date(now - 1000), lastActivityAt: new Date(now - 1000),
      absoluteExpiresAt: new Date(now + 89 * 86_400_000), expiresAt: new Date(now + 29 * 86_400_000),
      revokedAt: null, createdAt: new Date(now - 1000),
    };
    const { service, sessionModel, updateMany } = makeIdentityService(session, {
      _id: { toString: () => OID(1) }, mobile: '9000000015', roles: [UserRole.CUSTOMER], status: UserStatus.ACTIVE,
    });
    const request = { refreshToken: 'aged-recovery-refresh', requestId: '61b42f87-9f37-52bc-b456-653f5a83e2de' };
    await service.refreshSession(request as any);
    session.revokedAt = new Date(Date.now() - 2 * 60_000 - 1);
    await expect(service.refreshSession(request as any)).rejects.toThrow(UnauthorizedException);
    expect(updateMany).toHaveBeenCalledWith({ familyId: 'aged-recovery-family' }, { revokedAt: expect.any(Date) });
    expect([...sessionModel.rows.values()].every((row: any) => row.revokedAt)).toBe(true);
  });

  it('revokes a refresh family when a revoked token is replayed with a different request id', async () => {
    const now = Date.now();
    const session = {
      _id: OID(2), userId: OID(1), refreshTokenHash: CryptoUtil.hashSha256('different-request-refresh'), familyId: 'family-replay',
      sessionRole: 'CUSTOMER', familyCreatedAt: new Date(now - 1000), lastActivityAt: new Date(now - 1000),
      absoluteExpiresAt: new Date(now + 89 * 86_400_000), expiresAt: new Date(now + 29 * 86_400_000),
      revokedAt: null, createdAt: new Date(now - 1000),
    };
    const { service, rows } = makeIdentityService(session, {
      _id: { toString: () => OID(1) }, mobile: '9000000011', roles: [UserRole.CUSTOMER], status: UserStatus.ACTIVE,
    });
    await service.refreshSession({ refreshToken: 'different-request-refresh', requestId: '61b42f87-9f37-42bc-b8dd-653f5a83e2de' } as any);

    await expect(service.refreshSession({ refreshToken: 'different-request-refresh', requestId: 'd51f540b-e821-4659-9294-fd19bc43a095' } as any))
      .rejects.toThrow(UnauthorizedException);
    expect([...rows.values()].every((row) => row.revokedAt)).toBe(true);
  });

  it('revokes an employee refresh family when the employee profile is suspended', async () => {
    const now = Date.now();
    const session = {
      _id: OID(2), userId: OID(1), refreshTokenHash: CryptoUtil.hashSha256('employee-refresh'), familyId: 'employee-family',
      sessionRole: 'EMPLOYEE', familyCreatedAt: new Date(now - 1000), lastActivityAt: new Date(now - 1000),
      absoluteExpiresAt: new Date(now + 20 * 86_400_000), expiresAt: new Date(now + 6 * 86_400_000),
      revokedAt: null, createdAt: new Date(now - 1000),
    };
    const { service, updateMany, create } = makeIdentityService(session, {
      _id: { toString: () => OID(1) }, mobile: '9000000001', roles: [UserRole.EMPLOYEE], status: UserStatus.ACTIVE,
    });
    service.assertEmployeeAccount = vi.fn().mockRejectedValue(new ForbiddenException('suspended'));

    await expect(service.refreshSession({ refreshToken: 'employee-refresh' } as any)).rejects.toThrow(UnauthorizedException);
    expect(updateMany).toHaveBeenCalledWith(
      { familyId: 'employee-family', revokedAt: null },
      { $set: { revokedAt: expect.any(Date) } },
    );
    expect(create).not.toHaveBeenCalled();
  });

  it.each([
    ['inactivity', { familyAgeDays: 92, activityAgeDays: 91 }],
    ['absolute lifetime', { familyAgeDays: 91, activityAgeDays: 1 }],
  ])('rejects refresh after the %s deadline and revokes the family', async (_label, ages) => {
    const now = Date.now();
    const familyCreatedAt = new Date(now - ages.familyAgeDays * 86_400_000);
    const session = {
      _id: OID(2), userId: OID(1), refreshTokenHash: CryptoUtil.hashSha256('expired-refresh'), familyId: 'expired-family',
      sessionRole: 'CUSTOMER', familyCreatedAt, lastActivityAt: new Date(now - ages.activityAgeDays * 86_400_000),
      absoluteExpiresAt: new Date(now + 100 * 86_400_000), expiresAt: new Date(now + 10 * 86_400_000),
      revokedAt: null, createdAt: familyCreatedAt,
    };
    const { service, updateMany, create } = makeIdentityService(session, {
      _id: { toString: () => OID(1) }, mobile: '9000000003', roles: [UserRole.CUSTOMER], status: UserStatus.ACTIVE,
    });

    await expect(service.refreshSession({ refreshToken: 'expired-refresh' } as any)).rejects.toThrow(UnauthorizedException);
    expect(updateMany).toHaveBeenCalledWith(
      { familyId: 'expired-family', revokedAt: null },
      { $set: { revokedAt: expect.any(Date) } },
    );
    expect(create).not.toHaveBeenCalled();
  });

  it('detects reuse of a rotated refresh token and revokes its family', async () => {
    const now = Date.now();
    const session = {
      _id: OID(2), userId: OID(1), refreshTokenHash: CryptoUtil.hashSha256('reused-refresh'), familyId: 'reused-family',
      expiresAt: new Date(now + 86_400_000), revokedAt: new Date(now - 1000),
    };
    const { service, updateMany, create } = makeIdentityService(session, {
      _id: { toString: () => OID(1) }, mobile: '9000000004', roles: [UserRole.CUSTOMER], status: UserStatus.ACTIVE,
    });

    await expect(service.refreshSession({ refreshToken: 'reused-refresh' } as any)).rejects.toThrow(UnauthorizedException);
    expect(updateMany).toHaveBeenCalledWith({ familyId: 'reused-family' }, { revokedAt: expect.any(Date) });
    expect(create).not.toHaveBeenCalled();
  });

  it('extends inactivity only on explicit authenticated activity and never moves the absolute deadline', async () => {
    const now = Date.now();
    const familyCreatedAt = new Date(now - 2 * 86_400_000);
    const absoluteExpiresAt = new Date(now + 88 * 86_400_000);
    const session = {
      _id: OID(2), userId: OID(1), familyId: 'activity-family', sessionRole: 'CUSTOMER',
      familyCreatedAt, lastActivityAt: new Date(now - 20 * 86_400_000), absoluteExpiresAt,
      expiresAt: new Date(now + 10 * 86_400_000), revokedAt: null, createdAt: familyCreatedAt,
    };
    const { service, updates } = makeIdentityService(session, {
      _id: { toString: () => OID(1) }, mobile: '9000000002', roles: [UserRole.CUSTOMER], status: UserStatus.ACTIVE,
    });

    const result = await service.recordSessionActivity({ userId: OID(1), sessionId: OID(2), roles: [UserRole.CUSTOMER] });

    expect(updates[0].$set.lastActivityAt.getTime()).toBeGreaterThanOrEqual(now);
    expect(updates[0].$set.absoluteExpiresAt).toEqual(absoluteExpiresAt);
    expect(new Date(result.absoluteExpiresAt)).toEqual(absoluteExpiresAt);
    expect(new Date(result.expiresAt).getTime()).toBeLessThanOrEqual(absoluteExpiresAt.getTime());
  });

  it('rate limits server-side activity writes and accepts exactly the five-minute boundary', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-02T12:00:00.000Z'));
    try {
      const now = Date.now();
      const familyCreatedAt = new Date(now - 2 * 86_400_000);
      const session = {
        _id: OID(2), userId: OID(1), familyId: 'activity-throttle', sessionRole: 'CUSTOMER', familyCreatedAt,
        lastActivityAt: new Date(now - SESSION_ACTIVITY_MIN_WRITE_INTERVAL_MS + 1),
        absoluteExpiresAt: new Date(now + 88 * 86_400_000), expiresAt: new Date(now + 10 * 86_400_000),
        revokedAt: null, createdAt: familyCreatedAt,
      };
      const { service, updates } = makeIdentityService(session, {
        _id: { toString: () => OID(1) }, mobile: '9000000012', roles: [UserRole.CUSTOMER], status: UserStatus.ACTIVE,
      });
      const tooSoon = await service.recordSessionActivity({ userId: OID(1), sessionId: OID(2), roles: [UserRole.CUSTOMER] });
      expect(tooSoon.recorded).toBe(false);
      expect(updates).toHaveLength(0);

      session.lastActivityAt = new Date(now - SESSION_ACTIVITY_MIN_WRITE_INTERVAL_MS);
      const atBoundary = await service.recordSessionActivity({ userId: OID(1), sessionId: OID(2), roles: [UserRole.CUSTOMER] });
      expect(atBoundary.recorded).toBe(true);
      expect(updates).toHaveLength(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it.each([
    ['inactivity', { familyAgeDays: 92, activityAgeDays: 91 }],
    ['absolute lifetime', { familyAgeDays: 91, activityAgeDays: 1 }],
  ])('rejects an access token after the %s deadline even when its database row has not reached TTL', async (_label, ages) => {
    const now = Date.now();
    const familyCreatedAt = new Date(now - ages.familyAgeDays * 86_400_000);
    const session = {
      _id: OID(2), userId: OID(1), sessionRole: 'CUSTOMER', familyCreatedAt,
      lastActivityAt: new Date(now - ages.activityAgeDays * 86_400_000),
      absoluteExpiresAt: new Date(now + 100 * 86_400_000),
      expiresAt: new Date(now + 10 * 86_400_000), createdAt: familyCreatedAt,
    };
    const query = (value: any) => ({ select: () => ({ lean: async () => value }) });
    const strategy = new JwtStrategy(
      { getOrThrow: () => 'unit-test-secret', get: () => undefined } as any,
      {} as any,
      { findById: () => query({ status: UserStatus.ACTIVE, roles: [UserRole.CUSTOMER] }) } as any,
      { findOne: () => query(session) } as any,
    );

    await expect(strategy.validate({
      sub: OID(1), roles: [UserRole.CUSTOMER], sessionId: OID(2), exp: Math.floor(Date.now() / 1000) + 60,
    })).rejects.toThrow(UnauthorizedException);
  });

  it.each([
    ['inactivity', 90 * 86_400_000, 0],
    ['absolute', 0, 90 * 86_400_000],
  ])('enforces the exact %s boundary without rounding extension', async (kind, activityAge, familyAge) => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-02T12:00:00.000Z'));
    try {
      const now = Date.now();
      const makeStrategy = (oneMillisecondBefore: boolean) => {
        const familyCreatedAt = new Date(now - familyAge + (kind === 'absolute' && oneMillisecondBefore ? 1 : 0));
        const lastActivityAt = new Date(now - activityAge + (kind === 'inactivity' && oneMillisecondBefore ? 1 : 0));
        const session = {
          _id: OID(2), createdAt: familyCreatedAt, familyCreatedAt, lastActivityAt,
          absoluteExpiresAt: new Date(now + 100 * 86_400_000),
          expiresAt: new Date(now + 100 * 86_400_000), sessionRole: 'CUSTOMER',
        };
        const query = (value: any) => ({ select: () => ({ lean: async () => value }) });
        return new JwtStrategy(
          { getOrThrow: () => 'unit-test-secret', get: () => undefined } as any,
          {} as any,
          { findById: () => query({ status: UserStatus.ACTIVE, roles: [UserRole.CUSTOMER] }) } as any,
          { findOne: () => query(session) } as any,
        );
      };
      const payload = { sub: OID(1), roles: [UserRole.CUSTOMER], sessionId: OID(2), exp: Math.floor(now / 1000) + 60 };
      await expect(makeStrategy(true).validate(payload)).resolves.toMatchObject({ roles: [UserRole.CUSTOMER] });
      await expect(makeStrategy(false).validate(payload)).rejects.toThrow(UnauthorizedException);
    } finally {
      vi.useRealTimers();
    }
  });
});

function makeIdentityService(session: any, user: any) {
  const rows = new Map<string, any>([[session._id, session]]);
  let nextId = 100;
  const updates: any[] = [];
  const updateMany = vi.fn(async (filter: any, update: any) => {
    for (const row of rows.values()) {
      if (row.familyId === filter.familyId && (filter.revokedAt !== null || row.revokedAt === null)) {
        Object.assign(row, update.$set || update);
      }
    }
  });
  const create = vi.fn(async (data: any) => {
    const row = { ...data, _id: OID(nextId++), createdAt: new Date() };
    rows.set(row._id, row);
    return row;
  });
  const sessionModel: any = {
    findOne: (filter: any) => execQuery([...rows.values()].find((row) => row.refreshTokenHash === filter.refreshTokenHash) || null),
    findOneAndUpdate: (filter: any, update: any) => ({ exec: async () => {
      const row = rows.get(String(filter._id));
      if (!row || row.revokedAt || row.expiresAt <= filter.expiresAt.$gt ||
          (filter.refreshTokenHash && row.refreshTokenHash !== filter.refreshTokenHash)) return null;
      if (filter.$or) {
        const hasEligibleTimestamp = filter.$or.some((condition: any) =>
          condition.lastActivityAt === null
            ? !row.lastActivityAt
            : row.lastActivityAt && row.lastActivityAt <= condition.lastActivityAt.$lte);
        if (!hasEligibleTimestamp) return null;
      }
      updates.push(update);
      Object.assign(row, update.$set);
      return row;
    } }),
    findById: (id: string) => execQuery(rows.get(String(id)) || null),
    updateMany,
    create: vi.fn(async (data: any) => {
      const row = await create(data);
      row.revokedAt ??= null;
      return row;
    }),
    deleteOne: (filter: any) => ({ exec: async () => ({ deletedCount: rows.delete(String(filter._id)) ? 1 : 0 }) }),
  };
  const configService = {
    get: (key: string) => key === 'JWT_ACCESS_SECRET' ? 'unit-test-secret' : undefined,
  };
  const service = new IdentityService(
    { findById: async () => user } as any,
    sessionModel as any,
    {} as any,
    { findOne: () => ({ select: () => ({ lean: () => Object.assign(Promise.resolve({ role: 'SUPER_ADMIN' }), { exec: async () => ({ role: 'SUPER_ADMIN' }) }) }) }) } as any,
    {} as any,
    { sign: () => 'signed-access-token' } as any,
    configService as any,
    {} as any,
    {} as any,
    {} as any,
    {} as any,
  );
  sessionModel.rows = rows;
  return { service: service as any, rows, updateMany, create, updates, sessionModel };
}
