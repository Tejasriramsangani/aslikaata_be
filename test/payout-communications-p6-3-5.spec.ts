import { BadRequestException, ConflictException, ForbiddenException, ServiceUnavailableException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { StaffRole } from '../src/common/decorators/staff-access.decorator.js';
import type { CurrentUserPayload } from '../src/common/decorators/current-user.decorator.js';
import { OutboxService } from '../src/modules/outbox/outbox.service.js';
import {
  AdminPaymentCommunicationController,
  CustomerPaymentNotificationController,
  EmployeePaymentCommunicationController,
} from '../src/modules/notifications/payment-communication.controller.js';
import {
  type CommunicationChannelAdapter,
  PaymentCommunicationService,
  formatInrForNotification,
} from '../src/modules/notifications/payment-communication.service.js';

const OID = (n: number) => n.toString(16).padStart(24, '0');
const superAdmin: CurrentUserPayload = { userId: OID(1), roles: ['ADMIN'] as any, staffRole: StaffRole.SUPER_ADMIN };
const accountant: CurrentUserPayload = { userId: OID(2), roles: ['ADMIN'] as any, staffRole: StaffRole.ACCOUNTANT };
const dispatcher: CurrentUserPayload = { userId: OID(3), roles: ['ADMIN'] as any, staffRole: StaffRole.DISPATCHER };

function makeStore<T extends Record<string, any>>(initial: T[] = []) {
  const rows: T[] = initial.map((r) => ({ ...r }));
  let seq = initial.length + 11000;

  const wrapDoc = (row: T): T & { save: () => Promise<T>; toObject: () => T } => {
    const doc = row as any;
    if (!doc._id) doc._id = OID(seq++);
    doc.save = async () => row;
    doc.toObject = () => ({ ...row });
    return doc;
  };

  const matchFilter = (row: Record<string, any>, filter: Record<string, any>): boolean => {
    for (const [k, v] of Object.entries(filter)) {
      if (k === '$or' && Array.isArray(v)) {
        if (!v.some((sub) => matchFilter(row, sub))) return false;
        continue;
      }
      if (v && typeof v === 'object' && !Array.isArray(v) && !(v instanceof Date)) {
        if ('$in' in v) {
          if (!v.$in.some((item: any) => String(item) === String(row[k]))) return false;
          continue;
        }
        if ('$lte' in v) {
          if (row[k] == null || new Date(row[k]).getTime() > new Date(v.$lte).getTime()) return false;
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
    findOneAndUpdate(filter: Record<string, any>, update: Record<string, any>) {
      const row = rows.find((r) => matchFilter(r, filter));
      if (!row) return queryChain([], true);
      if (update.$set) Object.assign(row, update.$set);
      if (update.$inc) {
        for (const [k, delta] of Object.entries(update.$inc)) {
          row[k] = Number(row[k] ?? 0) + Number(delta);
        }
      }
      return queryChain([row], true);
    },
  };
}

function createCommHarness(adapter?: CommunicationChannelAdapter) {
  const templates = makeStore<any>([]);
  const deliveries = makeStore<any>([]);
  const outboxStore = makeStore<any>([]);
  const outbox = new OutboxService(
    outboxStore as any,
    { emit: vi.fn() } as any,
    makeStore([]) as any,
    makeStore([]) as any,
    { create: vi.fn() } as any,
  );
  const service = new PaymentCommunicationService(templates as any, deliveries as any, outbox, adapter);
  const adminCtrl = new AdminPaymentCommunicationController(service);
  const customerCtrl = new CustomerPaymentNotificationController(service);
  const employeeCtrl = new EmployeePaymentCommunicationController(service);
  return { templates, deliveries, outboxStore, service, adminCtrl, customerCtrl, employeeCtrl };
}

describe('P6.3.5 Payment Communications, Transaction Notifications & Delivery Reliability', () => {
  it('enforces template purpose separation, approval gates, variable validation, and OTP secrecy', async () => {
    const h = createCommHarness();

    // Production template always registers as APPROVAL_UNVERIFIED
    const prodTpl = await h.service.registerTemplate(accountant, {
      templateId: 'TPL_TX_OTP_PROD',
      purpose: 'ONLINE_TRANSACTION_AUTHORIZATION_OTP',
      channel: 'WHATSAPP',
      providerId: 'FAST2SMS',
      requiredVariables: ['amount', 'pickupReference', 'maskedDestination', 'otp', 'validity'],
      approvalStatus: 'APPROVED',
      environment: 'PRODUCTION',
    });
    expect(prodTpl.approvalStatus).toBe('APPROVAL_UNVERIFIED');

    // Security-critical transaction OTP fails closed when no approved template exists
    await expect(
      h.service.enqueuePaymentNotification({
        domainEventId: 'ev-otp-1',
        purpose: 'ONLINE_TRANSACTION_AUTHORIZATION_OTP',
        recipientUserId: OID(100),
        recipientRole: 'CUSTOMER',
        channel: 'WHATSAPP',
        providerId: 'FAST2SMS',
        environment: 'PRODUCTION',
        variables: { amount: '500.00', pickupReference: 'AK-1', maskedDestination: 'cust@upi', otp: '123456', validity: '10' },
        safeSummaryText: 'Transaction authorization code sent',
      }),
    ).rejects.toThrow(ServiceUnavailableException);

    // Sandbox template registration + independent Super Admin approval
    const sbTpl = await h.service.registerTemplate(accountant, {
      templateId: 'TPL_TX_OTP_SB',
      purpose: 'ONLINE_TRANSACTION_AUTHORIZATION_OTP',
      channel: 'SMS',
      providerId: 'SYNTH_COMM',
      requiredVariables: ['amount', 'pickupReference', 'maskedDestination', 'otp', 'validity'],
      environment: 'SANDBOX',
    });
    await expect(h.service.approveTemplateInSandbox(accountant, 'TPL_TX_OTP_SB', sbTpl.templateVersion)).rejects.toThrow(ForbiddenException);
    await h.service.approveTemplateInSandbox(superAdmin, 'TPL_TX_OTP_SB', sbTpl.templateVersion);

    // Missing required variable rejected
    await expect(
      h.service.enqueuePaymentNotification({
        domainEventId: 'ev-otp-missing-var',
        purpose: 'ONLINE_TRANSACTION_AUTHORIZATION_OTP',
        recipientUserId: OID(100),
        recipientRole: 'CUSTOMER',
        channel: 'SMS',
        providerId: 'SYNTH_COMM',
        environment: 'SANDBOX',
        variables: { amount: '500.00', pickupReference: 'AK-1' },
        safeSummaryText: 'Transaction authorization code sent',
      }),
    ).rejects.toThrow(BadRequestException);

    // Valid enqueue strips raw OTP from persisted safeMetadata and employee/customer views
    const enq = await h.service.enqueuePaymentNotification({
      domainEventId: 'ev-otp-ok',
      purpose: 'ONLINE_TRANSACTION_AUTHORIZATION_OTP',
      recipientUserId: OID(100),
      recipientRole: 'CUSTOMER',
      channel: 'SMS',
      maskedDestination: '******9999',
      pickupId: OID(200),
      providerId: 'SYNTH_COMM',
      environment: 'SANDBOX',
      variables: { amount: '500.00', pickupReference: 'AK-1', maskedDestination: 'cust@upi', otp: '654321', validity: '10' },
      safeSummaryText: 'Transaction authorization code requested',
    });
    expect(enq.delivery.safeMetadata).not.toHaveProperty('otp');
    expect(JSON.stringify(enq.delivery)).not.toContain('654321');
    expect(formatInrForNotification(42_500)).toContain('425.00');
  });

  it('handles idempotency, stale event suppression after SUCCESSFUL, bounded retries, unknown outcomes & callbacks', async () => {
    let sendCount = 0;
    const adapter: CommunicationChannelAdapter = {
      providerId: 'SYNTH_COMM',
      environment: 'SANDBOX',
      supportedChannels: ['SMS', 'WHATSAPP'],
      configurationReady: true,
      send: vi.fn(async () => {
        sendCount += 1;
        if (sendCount === 1) return { outcome: 'RATE_LIMITED', retryAfterMs: 1000 };
        if (sendCount === 2) return { outcome: 'PROVIDER_ACCEPTED', providerMessageRef: 'MSG-2' };
        return { outcome: 'UNKNOWN_OUTCOME', providerMessageRef: 'MSG-3' };
      }),
      verifyCallback: vi.fn(async (raw: any) => raw),
    };

    const h = createCommHarness(adapter);
    const tplSuccess = await h.service.registerTemplate(accountant, {
      templateId: 'TPL_PAY_OK',
      purpose: 'PAYMENT_SUCCESSFUL',
      channel: 'WHATSAPP',
      providerId: 'SYNTH_COMM',
      requiredVariables: ['amount', 'paymentMethod', 'maskedDestination', 'paymentReference'],
      environment: 'SANDBOX',
    });
    await h.service.approveTemplateInSandbox(superAdmin, 'TPL_PAY_OK', tplSuccess.templateVersion);

    // Stale PROCESSING notification after SUCCESSFUL is suppressed
    const stale = await h.service.enqueuePaymentNotification({
      domainEventId: 'ev-stale-proc',
      purpose: 'PAYMENT_PROCESSING',
      recipientUserId: OID(100),
      recipientRole: 'CUSTOMER',
      channel: 'IN_APP',
      pickupId: OID(201),
      currentPaymentState: 'SUCCESSFUL',
      variables: { amount: '500.00', pickupReference: 'AK-201' },
      safeSummaryText: 'Processing payment',
    });
    expect(stale.delivery.deliveryState).toBe('SUPPRESSED');

    // Authoritative PAYMENT_SUCCESSFUL is idempotent
    await h.service.enqueuePaymentNotification({
      domainEventId: 'ev-success-201',
      purpose: 'PAYMENT_SUCCESSFUL',
      recipientUserId: OID(100),
      recipientRole: 'CUSTOMER',
      channel: 'WHATSAPP',
      maskedDestination: '******9999',
      pickupId: OID(201),
      divisionId: OID(10),
      providerId: 'SYNTH_COMM',
      environment: 'SANDBOX',
      variables: { amount: '500.00', paymentMethod: 'UPI', maskedDestination: 'cust@upi', paymentReference: 'UTR123' },
      safeSummaryText: 'Payment of Rs. 500.00 confirmed via UPI.',
    });
    const okDup = await h.service.enqueuePaymentNotification({
      domainEventId: 'ev-success-201',
      purpose: 'PAYMENT_SUCCESSFUL',
      recipientUserId: OID(100),
      recipientRole: 'CUSTOMER',
      channel: 'WHATSAPP',
      pickupId: OID(201),
      providerId: 'SYNTH_COMM',
      environment: 'SANDBOX',
      variables: { amount: '500.00', paymentMethod: 'UPI', maskedDestination: 'cust@upi', paymentReference: 'UTR123' },
      safeSummaryText: 'Payment of Rs. 500.00 confirmed via UPI.',
    });
    expect(okDup.duplicate).toBe(true);

    // Worker pass 1: RATE_LIMITED -> RETRY_SCHEDULED
    const w1 = await h.service.processDeliveryBatch(new Date(), { forceEnableInTest: true });
    expect(w1[0]?.resultingState).toBe('RETRY_SCHEDULED');

    // Worker pass 2 (after retry window): PROVIDER_ACCEPTED (not DELIVERED!)
    const w2 = await h.service.processDeliveryBatch(new Date(Date.now() + 5_000), { forceEnableInTest: true });
    expect(w2[0]?.resultingState).toBe('PROVIDER_ACCEPTED');

    // Authenticated delivery callback transitions PROVIDER_ACCEPTED -> DELIVERED
    const cb = await h.service.processDeliveryCallback({
      eventId: 'cb-1',
      providerId: 'SYNTH_COMM',
      environment: 'SANDBOX',
      providerMessageRef: 'MSG-2',
      outcome: 'DELIVERED',
    });
    expect(cb.deliveryState).toBe('DELIVERED');

    // Valid reversal after success remains deliverable (IN_APP)
    const rev = await h.service.enqueuePaymentNotification({
      domainEventId: 'ev-rev-201',
      purpose: 'PAYMENT_PARTIAL_REVERSAL',
      recipientUserId: OID(100),
      recipientRole: 'CUSTOMER',
      channel: 'IN_APP',
      pickupId: OID(201),
      currentPaymentState: 'PARTIALLY_REVERSED',
      variables: { originalAmount: '500.00', reversedAmount: '200.00', effectiveAmount: '300.00', outstandingAmount: '200.00', pickupReference: 'AK-201' },
      safeSummaryText: 'Partial reversal of Rs. 200.00 recorded; Rs. 200.00 outstanding.',
    });
    expect(rev.delivery.deliveryState).toBe('DELIVERED');
  });

  it('enforces role & Service Location restrictions and prohibits Admin OTP retry', async () => {
    const h = createCommHarness();
    await expect(h.adminCtrl.listDeliveries(dispatcher, OID(10))).rejects.toThrow(ForbiddenException);
    await expect(h.adminCtrl.listDeliveries(accountant, undefined)).rejects.toThrow(ForbiddenException);

    // Seed an OTP delivery directly in store and verify Admin cannot retry it
    const otpRow = await h.deliveries.create({
      notificationKey: 'comm:otp:1',
      domainEventId: 'ev-otp',
      purpose: 'ONLINE_TRANSACTION_AUTHORIZATION_OTP',
      recipientUserId: OID(100),
      recipientRole: 'CUSTOMER',
      channel: 'SMS',
      pickupId: OID(202),
      deliveryState: 'DELIVERY_FAILED',
    });
    await expect(h.adminCtrl.retryDelivery(superAdmin, String(otpRow._id), { reason: 'Retry OTP attempt' })).rejects.toThrow(ConflictException);

    // Customer & Employee endpoints return only scoped non-sensitive records
    const custNotifs = await h.customerCtrl.list({ userId: OID(100), roles: ['CUSTOMER'] as any }, OID(202));
    expect(custNotifs).toHaveLength(1);
    const empStatus = await h.employeeCtrl.status({ userId: OID(50), roles: ['EMPLOYEE'] as any }, OID(202));
    expect(empStatus.deliveries).toHaveLength(1);
  });
});
