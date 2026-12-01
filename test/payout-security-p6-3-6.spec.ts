import { ForbiddenException, ServiceUnavailableException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { StaffRole } from '../src/common/decorators/staff-access.decorator.js';
import type { CurrentUserPayload } from '../src/common/decorators/current-user.decorator.js';
import { OutboxService } from '../src/modules/outbox/outbox.service.js';
import { AdminFinancialSecurityController } from '../src/modules/payment-authorization/financial-security.controller.js';
import { FinancialSecurityService } from '../src/modules/payment-authorization/financial-security.service.js';
import { PaymentCommunicationService } from '../src/modules/notifications/payment-communication.service.js';

const OID = (n: number) => n.toString(16).padStart(24, '0');
const superAdmin: CurrentUserPayload = { userId: OID(1), roles: ['ADMIN'] as any, staffRole: StaffRole.SUPER_ADMIN };
const accountant: CurrentUserPayload = { userId: OID(2), roles: ['ADMIN'] as any, staffRole: StaffRole.ACCOUNTANT };
const dispatcher: CurrentUserPayload = { userId: OID(3), roles: ['ADMIN'] as any, staffRole: StaffRole.DISPATCHER };

function makeStore<T extends Record<string, any>>(initial: T[] = []) {
  const rows: T[] = initial.map((r) => ({ ...r }));
  let seq = initial.length + 12000;

  const wrapDoc = (row: T): T & { save: () => Promise<T>; toObject: () => T } => {
    const doc = row as any;
    if (!doc._id) doc._id = OID(seq++);
    doc.save = async () => row;
    doc.toObject = () => ({ ...row });
    return doc;
  };

  const matchFilter = (row: Record<string, any>, filter: Record<string, any>): boolean => {
    for (const [k, v] of Object.entries(filter)) {
      if (v && typeof v === 'object' && !Array.isArray(v) && !(v instanceof Date)) {
        if ('$in' in v) {
          if (!v.$in.some((item: any) => String(item) === String(row[k]))) return false;
          continue;
        }
        if ('$ne' in v) {
          if (String(row[k] ?? '') === String(v.$ne ?? '')) return false;
          continue;
        }
      }
      if (String(row[k] ?? '') !== String(v ?? '') && row[k] !== v) return false;
    }
    return true;
  };

  const queryChain = (items: T[], single = false) => {
    let result = [...items];
    const chain: any = {
      sort(spec: Record<string, number>) {
        const [[field, dir]] = Object.entries(spec);
        result.sort((a, b) => {
          const av = a[field] instanceof Date ? a[field].getTime() : (a[field] ?? 0);
          const bv = b[field] instanceof Date ? b[field].getTime() : (b[field] ?? 0);
          return dir < 0 ? (bv > av ? 1 : bv < av ? -1 : 0) : (av > bv ? 1 : av < bv ? -1 : 0);
        });
        return chain;
      },
      limit(n: number) { result = result.slice(0, n); return chain; },
      select() { return chain; },
      lean() { return chain; },
      session() { return chain; },
      async exec() {
        if (single) return result[0] ? wrapDoc(result[0]) : null;
        return result.map(wrapDoc);
      },
    };
    Object.defineProperty(chain, 'then', {
      value: (resolve: any, reject: any) => chain.exec().then(resolve, reject),
    });
    return chain;
  };

  return {
    rows,
    find(filter: Record<string, any> = {}) { return queryChain(rows.filter((r) => matchFilter(r, filter)), false); },
    findOne(filter: Record<string, any> = {}) { return queryChain(rows.filter((r) => matchFilter(r, filter)), true); },
    findById(id: any) { return queryChain(rows.filter((r) => String(r._id) === String(id)), true); },
    async create(docs: any) {
      const list = Array.isArray(docs) ? docs : [docs];
      const created = list.map((d) => {
        const row = { ...d, _id: d._id ?? OID(seq++) } as T;
        rows.push(row);
        return wrapDoc(row);
      });
      return Array.isArray(docs) ? created : created[0];
    },
    findOneAndUpdate(filter: Record<string, any>, update: Record<string, any>, opts?: { upsert?: boolean }) {
      let row = rows.find((r) => matchFilter(r, filter));
      if (!row && opts?.upsert && update.$setOnInsert) {
        row = { ...update.$setOnInsert, _id: OID(seq++) } as T;
        rows.push(row);
      }
      if (!row) return queryChain([], true);
      if (update.$set) Object.assign(row, update.$set);
      if (update.$inc) {
        for (const [k, delta] of Object.entries(update.$inc)) {
          row[k] = Number(row[k] ?? 0) + Number(delta);
        }
      }
      return queryChain([row], true);
    },
    countDocuments(filter: Record<string, any> = {}) {
      const exec = async () => rows.filter((r) => matchFilter(r, filter)).length;
      return { exec, then: (resolve: any, reject: any) => exec().then(resolve, reject) };
    },
  };
}

function createSecurityHarness() {
  const policies = makeStore<any>([]);
  const riskDecisions = makeStore<any>([]);
  const alerts = makeStore<any>([]);
  const instructions = makeStore<any>([]);
  const exceptions = makeStore<any>([]);
  const outboxStore = makeStore<any>([]);
  const outbox = new OutboxService(
    outboxStore as any,
    { emit: vi.fn() } as any,
    makeStore([]) as any,
    makeStore([]) as any,
    { create: vi.fn() } as any,
  );
  const service = new FinancialSecurityService(
    policies as any,
    riskDecisions as any,
    alerts as any,
    instructions as any,
    exceptions as any,
    outbox,
  );
  const controller = new AdminFinancialSecurityController(service);

  const templates = makeStore<any>([]);
  const deliveries = makeStore<any>([]);
  const commService = new PaymentCommunicationService(templates as any, deliveries as any, outbox);

  return { policies, riskDecisions, alerts, instructions, exceptions, service, controller, commService };
}

describe('P6.3.6 Financial Security, Fraud Prevention, Operational Controls & Production Safeguards', () => {
  it('enforces strict allowlisted payload sanitization on payment communications (no nested/secret leakage)', async () => {
    const h = createSecurityHarness();
    const res = await h.commService.enqueuePaymentNotification({
      domainEventId: 'ev-sec-allowlist',
      purpose: 'PAYMENT_PROCESSING',
      recipientUserId: OID(100),
      recipientRole: 'CUSTOMER',
      channel: 'IN_APP',
      variables: {
        amount: '500.00',
        pickupReference: 'AK-900',
        otp: '999999',
        secretToken: 'leak-attempt',
        nestedObj: { pin: '1234' } as any,
      },
      safeSummaryText: 'Processing payout for AK-900',
    });
    expect(res.delivery.safeMetadata).toEqual({ amount: '500.00', pickupReference: 'AK-900' });
  });

  it('enforces security policy maker-checker lifecycle, blocks production activation, and enforces exposure/risk controls', async () => {
    const h = createSecurityHarness();

    // Missing active policy fails closed
    await expect(
      h.service.evaluateExposureAndRisk({
        entityType: 'PICKUP',
        entityId: OID(200),
        divisionId: OID(10),
        amountPaise: 50_000,
      }),
    ).rejects.toThrow(ServiceUnavailableException);

    // Propose & independent approve in SANDBOX
    const prop = await h.controller.proposePolicy(accountant, {
      policyKey: 'COMPANY_DEFAULT',
      scopeType: 'COMPANY',
      scopeKey: 'COMPANY',
      environment: 'SANDBOX',
      maxSinglePayoutPaise: 100_000,
      maxEmployeeDailyCommittedPaise: 200_000,
      maxDivisionExposurePaise: 300_000,
      maxCompanyExposurePaise: 500_000,
      maxUnknownExposurePaise: 50_000,
      reason: 'Initial sandbox exposure policy',
    });
    await expect(h.controller.approvePolicy(accountant, String(prop._id), {})).rejects.toThrow(ForbiddenException);
    const active = await h.controller.approvePolicy(superAdmin, String(prop._id), { expectedProposalHash: prop.proposalHash });
    expect(active.status).toBe('ACTIVE');

    // Production policy cannot be activated
    const prodProp = await h.controller.proposePolicy(accountant, {
      policyKey: 'COMPANY_PROD',
      scopeType: 'COMPANY',
      scopeKey: 'COMPANY',
      environment: 'PRODUCTION',
      maxSinglePayoutPaise: 100_000,
      maxEmployeeDailyCommittedPaise: 200_000,
      maxDivisionExposurePaise: 300_000,
      maxCompanyExposurePaise: 500_000,
      maxUnknownExposurePaise: 50_000,
      reason: 'Production policy attempt',
    });
    await expect(h.controller.approvePolicy(superAdmin, String(prodProp._id), {})).rejects.toThrow(ServiceUnavailableException);

    // Employee self-payment -> REJECTED + deduplicated alert
    const selfPay = await h.service.evaluateExposureAndRisk({
      entityType: 'BENEFICIARY',
      entityId: OID(301),
      divisionId: OID(10),
      amountPaise: 25_000,
      knownEmployeeDestinationMatch: true,
    });
    expect(selfPay.decision).toBe('REJECTED');
    expect(selfPay.reasonCodes).toContain('EMPLOYEE_SELF_PAYMENT_MATCH');

    // Single payout limit exceeded -> REJECTED
    const overSingle = await h.service.evaluateExposureAndRisk({
      entityType: 'PICKUP',
      entityId: OID(302),
      divisionId: OID(10),
      amountPaise: 150_000,
    });
    expect(overSingle.decision).toBe('REJECTED');
    expect(overSingle.reasonCodes).toContain('SINGLE_PAYOUT_LIMIT_EXCEEDED');

    // OTP brute-force threshold -> TEMPORARILY_BLOCKED
    const otpBlocked = await h.service.evaluateExposureAndRisk({
      entityType: 'PICKUP',
      entityId: OID(303),
      divisionId: OID(10),
      amountPaise: 25_000,
      otpFailuresOnPickup: 5,
    });
    expect(otpBlocked.decision).toBe('TEMPORARILY_BLOCKED');

    // Production activation readiness fails closed with explicit blockers
    const readiness = await h.controller.readiness(superAdmin);
    expect(readiness.productionActivationPermitted).toBe(false);
    expect(readiness.blockers).toContain('PRODUCTION_PAYOUT_EXECUTION_DISABLED');

    // Role & Service Location enforcement
    await expect(h.controller.metrics(dispatcher, OID(10))).rejects.toThrow(ForbiddenException);
    await expect(h.controller.metrics(accountant, undefined)).rejects.toThrow(ForbiddenException);
  });
});
