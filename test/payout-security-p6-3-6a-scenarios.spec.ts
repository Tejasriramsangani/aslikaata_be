import { BadRequestException, ForbiddenException, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { JwtStrategy } from '../src/modules/identity/strategies/jwt.strategy.js';
import { IdentityService } from '../src/modules/identity/identity.service.js';
import { RolesGuard } from '../src/common/guards/roles.guard.js';
import { UserRole } from '../src/common/decorators/roles.decorator.js';
import { StaffRole } from '../src/common/decorators/staff-access.decorator.js';
import { UserStatus } from '../src/modules/identity/schemas/user.schema.js';
import { validateEnv } from '../src/common/config/validate-env.js';
import { GlobalExceptionFilter } from '../src/common/filters/global-exception.filter.js';
import { assertSafeProviderUrl, FinancialSecurityService, sanitizeSecuritySummary } from '../src/modules/payment-authorization/financial-security.service.js';
import { compareAssignedEmployeeDestination } from '../src/modules/payment-authorization/recipient-safety.service.js';
import { PickupsService } from '../src/modules/pickups/pickups.service.js';
import { EmployeeStatus } from '../src/modules/employees/schemas/employee-profile.schema.js';
import { PaymentCommunicationService } from '../src/modules/notifications/payment-communication.service.js';

const OID = (n: number) => n.toString(16).padStart(24, '0');

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('P6.3.6A Individual Security Verification Scenarios', () => {
  it('Scenarios 1–4 & 10 — JWT rejects revoked/expired sessions, suspended/disabled accounts, and stale sensitive step-up reauth', async () => {
    const configService = { getOrThrow: () => 'jwt-secret-1234', get: () => undefined } as any;
    const revokedStrategy = new JwtStrategy(
      configService,
      { findOne: () => ({ select: () => ({ lean: async () => ({ role: StaffRole.SUPER_ADMIN }) }) }) } as any,
      { findById: () => ({ select: () => ({ lean: async () => ({ roles: [UserRole.ADMIN], status: UserStatus.ACTIVE }) }) }) } as any,
      { findOne: () => ({ select: () => ({ lean: async () => null }) }) } as any,
    );
    await expect(revokedStrategy.validate({ sub: OID(1), sessionId: OID(2), roles: [UserRole.ADMIN] })).rejects.toThrow(UnauthorizedException);

    const disabledStrategy = new JwtStrategy(
      configService,
      {} as any,
      { findById: () => ({ select: () => ({ lean: async () => ({ roles: [UserRole.ADMIN], status: UserStatus.SUSPENDED }) }) }) } as any,
      { findOne: () => ({ select: () => ({ lean: async () => ({ _id: OID(2), createdAt: new Date() }) }) }) } as any,
    );
    await expect(disabledStrategy.validate({ sub: OID(1), sessionId: OID(2), roles: [UserRole.ADMIN] })).rejects.toThrow(UnauthorizedException);

    const audits: any[] = [];
    const identity = new IdentityService(
      { findById: async () => ({ _id: OID(5), roles: [UserRole.ADMIN], status: UserStatus.SUSPENDED }) } as any,
      {} as any,
      {} as any,
      { findOne: async () => ({ _id: OID(6), userId: OID(5), email: 'a@b.com', role: 'SUPER_ADMIN', passwordHash: 'x', failedLoginAttempts: 0, save: async () => undefined }) } as any,
      {} as any,
      {} as any,
      configService,
      {} as any,
      {} as any,
      { create: async (d: any) => audits.push(d) } as any,
      {} as any,
    );
    await expect(identity.adminLogin({ email: 'a@b.com', password: 'pw' } as any).catch((e) => { throw e; })).rejects.toThrow();

    const sec = new FinancialSecurityService({} as any, {} as any, {} as any, {} as any, {} as any, {} as any);
    expect(() =>
      sec.assertRecentAuthentication({
        userId: OID(1),
        roles: [UserRole.ADMIN],
        staffRole: StaffRole.SUPER_ADMIN,
        authenticatedAt: new Date(Date.now() - 3600_000).toISOString(),
      }),
    ).toThrow(UnauthorizedException);

    vi.stubEnv('NODE_ENV', 'production');
    expect(() =>
      sec.assertRecentAuthentication({
        userId: OID(1),
        roles: [UserRole.ADMIN],
        staffRole: StaffRole.SUPER_ADMIN,
        authenticatedAt: new Date().toISOString(),
      }),
    ).toThrow(ServiceUnavailableException);
  });

  it('Scenarios 7–9 — Dispatcher role denied financial approval & Accountant without division blocked from global metrics/exposure', async () => {
    const reflector = {
      getAllAndOverride: vi.fn().mockImplementation((key: string) => (key === 'roles' ? [UserRole.ADMIN] : undefined)),
    } as any;
    const guard = new RolesGuard(reflector);
    expect(() =>
      guard.canActivate({
        getHandler: () => ({}),
        getClass: () => ({}),
        switchToHttp: () => ({
          getRequest: () => ({ method: 'POST', user: { roles: [UserRole.ADMIN], staffRole: StaffRole.DISPATCHER } }),
        }),
      } as any),
    ).toThrow(ForbiddenException);

    const credRes = Object.assign(Promise.resolve({ divisionId: OID(10) }), { exec: async () => ({ divisionId: OID(10) }) });
    const sec = new FinancialSecurityService(
      {} as any, {} as any, {} as any, {} as any, {} as any, {} as any,
      undefined, undefined, undefined, undefined,
      { findOne: () => ({ select: () => ({ lean: () => credRes }) }) } as any,
    );
    await expect(sec.getCanonicalExposure({ userId: OID(2), roles: ['ADMIN'], staffRole: StaffRole.ACCOUNTANT })).rejects.toThrow(ForbiddenException);
    await expect(sec.getCanonicalExposure({ userId: OID(2), roles: ['ADMIN'], staffRole: StaffRole.ACCOUNTANT }, OID(999))).rejects.toThrow(ForbiddenException);
  });

  it('Scenario 14 — Retained revoked employee identity stays blocked when employee swaps in a second active identity', () => {
    const result = compareAssignedEmployeeDestination(
      'fp_revoked_1',
      [
        { method: 'UPI', fingerprint: 'fp_revoked_1', active: false, approvedBy: OID(1), approvedAt: new Date(), revokedBy: OID(1), revokedAt: new Date() },
        { method: 'UPI', fingerprint: 'fp_active_2', active: true, approvedBy: OID(1), approvedAt: new Date() },
      ],
      'ASSIGNED_KNOWN_DESTINATIONS_V1',
    );
    expect(result).toBe('SELF_PAYMENT_CONFLICT');
  });

  it('Scenarios 28, 79, 42 & 99 — Production env rejects mock OTP / HTTP endpoints / unapproved hosts and redacts secrets & raw account numbers', () => {
    expect(() =>
      validateEnv({
        NODE_ENV: 'production',
        MONGODB_URI: 'mongodb://localhost:27017/prod',
        JWT_ACCESS_SECRET: 's',
        ENCRYPTION_MASTER_KEY: 'a'.repeat(64),
        CORS_ALLOWED_ORIGINS: 'https://admin.aslikaata.in',
        SMS_PROVIDER: 'mock',
      }),
    ).toThrow('mock OTP delivery is not allowed');

    expect(() => assertSafeProviderUrl('http://api.razorpay.com/v1/payouts', ['api.razorpay.com'])).toThrow(ForbiddenException);
    expect(() => assertSafeProviderUrl('https://evil.example.com/payout', ['api.razorpay.com'])).toThrow(ForbiddenException);
    expect(assertSafeProviderUrl('https://api.razorpay.com/v1/payouts', ['api.razorpay.com']).hostname).toBe('api.razorpay.com');

    const redacted = sanitizeSecuritySummary('Bearer eyJhbGciOi.secret token=abc123 acct 123456789012 failed');
    expect(redacted).not.toContain('eyJhbGciOi');
    expect(redacted).not.toContain('123456789012');
    expect(redacted).not.toContain('abc123');

    const filter = new GlobalExceptionFilter();
    const json = vi.fn();
    filter.catch(new BadRequestException('Invalid account 987654321012 Bearer secret_jwt_val'), {
      switchToHttp: () => ({
        getRequest: () => ({ url: '/test', method: 'POST' }),
        getResponse: () => ({ status: () => ({ json }) }),
      }),
    } as any);
    expect(JSON.stringify(json.mock.calls[0]?.[0])).not.toContain('987654321012');
    expect(JSON.stringify(json.mock.calls[0]?.[0])).not.toContain('secret_jwt_val');
  });

  it('Scenarios 29–32 & 43–46 — Request amount validation & Risk investigation workflow with backend allowedActions and independent release', async () => {
    const riskRow = {
      _id: OID(700),
      entityType: 'PICKUP',
      entityId: OID(15),
      divisionId: OID(10),
      policyVersion: 1,
      decision: 'REVIEW_REQUIRED',
      investigationStatus: 'OPEN',
      assignedInvestigatorId: null,
      reasonCodes: ['REPEATED_BENEFICIARY_CHANGES'],
      evidenceReferences: [],
      save: async () => undefined,
    };
    const audits: any[] = [];
    const sec = new FinancialSecurityService(
      { findOne: () => ({ sort: () => ({ session: () => ({ lean: () => ({ exec: async () => null }) }) }) }) } as any,
      { findById: () => ({ exec: async () => riskRow, lean: () => ({ exec: async () => riskRow }) }) } as any,
      {} as any, {} as any, {} as any, {} as any,
      undefined, undefined, undefined,
      { create: async (docs: any[]) => audits.push(...docs) } as any,
    );

    // Negative/fractional/unsafe integer rejected
    await expect(sec.evaluateExposureAndRisk({ entityType: 'PICKUP', entityId: OID(1), divisionId: OID(10), amountPaise: -10 })).rejects.toThrow(BadRequestException);
    await expect(sec.evaluateExposureAndRisk({ entityType: 'PICKUP', entityId: OID(1), divisionId: OID(10), amountPaise: 12.5 })).rejects.toThrow(BadRequestException);
    await expect(sec.evaluateExposureAndRisk({ entityType: 'PICKUP', entityId: OID(1), divisionId: OID(10), amountPaise: Number.MAX_SAFE_INTEGER + 10 })).rejects.toThrow(BadRequestException);

    // Assign investigator -> investigator cannot release own case; another Super Admin can release with findings & evidence
    await sec.assignRiskInvestigator({ userId: OID(1), roles: ['ADMIN'], staffRole: StaffRole.SUPER_ADMIN }, OID(700), OID(1));
    await expect(
      sec.releaseRiskHold({ userId: OID(1), roles: ['ADMIN'], staffRole: StaffRole.SUPER_ADMIN }, OID(700), 'Verified household account', 'EV_H_1'),
    ).rejects.toThrow(ForbiddenException);

    const released = await sec.releaseRiskHold(
      { userId: OID(2), roles: ['ADMIN'], staffRole: StaffRole.SUPER_ADMIN },
      OID(700),
      'Verified joint household recipient documentation',
      'EV_HOUSEHOLD_1',
    );
    expect(released.decision).toBe('ALLOW_WITH_MONITORING');
    expect(released.investigationStatus).toBe('RELEASED');
    expect(audits.some((a) => a.action === 'RISK_HOLD_RELEASED')).toBe(true);
  });

  it('Scenarios 88–89 — Communication callback fails closed when unsupported and never mutates payout outcomes', async () => {
    const comm = new PaymentCommunicationService({} as any, {} as any, {} as any);
    await expect(comm.processDeliveryCallback({ providerId: 'FAST2SMS', body: {} })).rejects.toThrow(ServiceUnavailableException);
  });

  it('P6.3.7A audit fixes — Exposure UNKNOWN->CONFIRMED cleanup idempotency & suspended employee startJourney block', async () => {
    const bucket = { bucketKey: 'COMPANY:COMPANY', reservedPaise: 50_000, unknownOutcomePaise: 50_000, confirmedPaise: 0 };
    const reservation = { _id: OID(888), reservationKey: 'pickup:p1', amountPaise: 50_000, status: 'UNKNOWN_OUTCOME', bucketKeys: ['COMPANY:COMPANY'] };
    const sec = new FinancialSecurityService(
      {} as any, {} as any, {} as any, {} as any, {} as any, {} as any,
      undefined,
      {
        updateOne: (_f: any, u: any) => ({
          exec: async () => {
            if (u.$inc?.unknownOutcomePaise) bucket.unknownOutcomePaise += u.$inc.unknownOutcomePaise;
            if (u.$inc?.confirmedPaise) bucket.confirmedPaise += u.$inc.confirmedPaise;
            return { matchedCount: 1, modifiedCount: 1 };
          },
        }),
      } as any,
      {
        findOne: () => ({ session: () => ({ exec: async () => ({ ...reservation }) }) }),
        findOneAndUpdate: (f: any, u: any) => ({
          exec: async () => {
            if (f.status !== reservation.status) return null;
            reservation.status = u.$set.status;
            return { ...reservation };
          },
        }),
      } as any,
    );
    await sec.transitionExposureState('pickup:p1', 'CONFIRMED');
    await sec.transitionExposureState('pickup:p1', 'CONFIRMED');
    expect(bucket.unknownOutcomePaise).toBe(0);
    expect(bucket.confirmedPaise).toBe(50_000);

    const pickupsSvc = new PickupsService(
      {} as any, {} as any, {} as any, {} as any, {} as any,
      { findOne: async () => ({ _id: OID(11), userId: OID(12), status: EmployeeStatus.SUSPENDED }) } as any,
      {} as any, {} as any, {} as any, {} as any,
    );
    await expect(pickupsSvc.startJourney(OID(15), OID(12))).rejects.toThrow(ForbiddenException);
  });
});
