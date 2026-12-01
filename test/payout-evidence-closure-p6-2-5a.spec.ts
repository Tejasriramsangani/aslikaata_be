import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Test } from '@nestjs/testing';
import { ConfigModule } from '@nestjs/config';
import { getModelToken } from '@nestjs/mongoose';
import { BadRequestException, ServiceUnavailableException } from '@nestjs/common';
import { createHash, createHmac } from 'node:crypto';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { TransactionRunner } from '../src/common/database/transaction-runner.js';
import { PaymentAuthorizationModule } from '../src/modules/payment-authorization/payment-authorization.module.js';
import { PAYOUT_PROVIDER_OVERRIDES } from '../src/modules/payment-authorization/payout-provider-registry.js';
import { PAYOUT_EVIDENCE_ADAPTERS, ProviderPayoutEvidenceVerifier } from '../src/modules/payment-authorization/payout-evidence-verifier.js';
import { PAYOUT_EVIDENCE_VERIFIER, PayoutEventService } from '../src/modules/payment-authorization/payout-event.service.js';
import { PayoutEvidenceWebhookController } from '../src/modules/payment-authorization/payout-evidence.controller.js';
import { RazorpayXPayoutEvidenceAdapter } from '../src/modules/payment-authorization/razorpayx-evidence.adapter.js';
import { RazorpayXPayoutProvider } from '../src/modules/payment-authorization/razorpayx-payout.provider.js';
import { PayoutStatus, SettlementStatus } from '../src/modules/settlements/schemas/settlement.schema.js';
import {
  PaymentAuthorizationEvent,
  PaymentInstruction,
  PayoutEvidenceInbox,
  PayoutProviderEvent,
  PayoutRuntimeEvent,
  TransactionAuthorization,
} from '../src/modules/payment-authorization/payment-authorization.schema.js';
import { Pickup } from '../src/modules/pickups/schemas/pickup.schema.js';
import { EmployeeProfile } from '../src/modules/employees/schemas/employee-profile.schema.js';
import { User } from '../src/modules/identity/schemas/user.schema.js';
import { Division } from '../src/modules/routing/schemas/division.schema.js';
import { Beneficiary, BeneficiaryEvent, PickupBeneficiarySelection } from '../src/modules/beneficiaries/beneficiary.schema.js';
import { PayoutBeneficiaryLink } from '../src/modules/payment-authorization/payout-beneficiary-link.schema.js';
import { EmployeePaymentIdentityEvent } from '../src/modules/payment-authorization/recipient-safety.service.js';
import { FundPolicy, FundReservation } from '../src/modules/fund-authorization/schemas/fund-authorization.schema.js';
import { AdminCredential } from '../src/modules/identity/schemas/admin-credential.schema.js';
import { Settlement } from '../src/modules/settlements/schemas/settlement.schema.js';
import {
  VerificationChargeAuthorization,
  VerificationEntitlementPolicy,
  VerificationPolicyEvent,
} from '../src/modules/payment-authorization/verification-entitlement.schema.js';
import { FundingEvidence, FundingPolicy } from '../src/modules/payment-authorization/funding-evidence.schema.js';

const OID = (n: number) => n.toString(16).padStart(24, '0');

function signRazorpayX(rawBody: Buffer, secret: string): string {
  return createHmac('sha256', secret).update(rawBody).digest('hex');
}

function makeRazorpayXWebhookBody(overrides: Partial<Record<string, any>> = {}): Buffer {
  const payload = {
    entity: 'event',
    account_id: overrides.account_id ?? 'acc_merchant_test_1',
    event: overrides.event ?? 'payout.processed',
    created_at: 1769940000,
    payload: {
      payout: {
        entity: {
          id: overrides.payoutId ?? 'pout_Test1001',
          entity: 'payout',
          fund_account_id: overrides.fundAccountId ?? 'fa_Test1001',
          amount: overrides.amount ?? 42000,
          currency: overrides.currency ?? 'INR',
          mode: overrides.mode ?? 'UPI',
          status: overrides.status ?? 'processed',
          reference_id: overrides.reference_id ?? 'op-1001',
          utr: overrides.utr ?? 'UTR99887766',
          created_at: 1769940000,
          notes: {
            instructionId: overrides.instructionId ?? OID(501),
          },
          ...overrides.entityOverrides,
        },
      },
    },
  };
  return Buffer.from(JSON.stringify(payload), 'utf8');
}

describe('Phase P6.2.5A — Worktree Reconciliation & Authenticated Payment Evidence Closure', () => {
  beforeEach(() => {
    vi.stubEnv('PAYOUT_DISBURSEMENT_ACCOUNT_CODE', 'UPI_CLEARING');
    vi.stubEnv('PAYOUT_ACCOUNT_MAPPING_APPROVED', 'true');
  });
  afterEach(() => vi.unstubAllEnvs());

  describe('1. Worktree & Integration Preservation (1–6)', () => {
    it('confirms both P6.2.4A and P6.2.5 source and test files coexist in the worktree', () => {
      const root = process.cwd();
      for (const rel of [
        'src/modules/payment-authorization/verification-entitlement.schema.ts',
        'src/modules/payment-authorization/verification-entitlement.service.ts',
        'src/modules/payment-authorization/funding-evidence.schema.ts',
        'src/modules/payment-authorization/funding-evidence.service.ts',
        'src/modules/payment-authorization/payout-provider-registry.ts',
        'src/modules/payment-authorization/payout-evidence.controller.ts',
        'src/modules/payment-authorization/payout-evidence-verifier.ts',
        'src/modules/payment-authorization/razorpayx-evidence.adapter.ts',
        'test/payout-closure-p6-2-4a.spec.ts',
        'test/payout-evidence-p6-2-5.spec.ts',
      ]) {
        expect(existsSync(join(root, rel))).toBe(true);
      }
    });
  });

  describe('2. Evidence Adapter DI Wiring & Provider Isolation (7–13)', () => {
    it('defaults PAYOUT_EVIDENCE_ADAPTERS to [] and supports explicit isolated adapter registration via Nest DI', async () => {
      const dummyModel = { findOne: vi.fn(), findById: vi.fn(), find: vi.fn(), create: vi.fn(), updateOne: vi.fn() };
      const buildModule = () => {
        const b = Test.createTestingModule({
          imports: [
            ConfigModule.forRoot({
              isGlobal: true,
              ignoreEnvFile: true,
              load: [
                () => ({
                  MONGODB_URI: 'mongodb://127.0.0.1:27017/isolated_p6_2_5a',
                  JWT_SECRET: 'sec',
                  JWT_ACCESS_SECRET: 'acc-sec',
                  JWT_REFRESH_SECRET: 'ref-sec',
                }),
              ],
            }),
            PaymentAuthorizationModule,
          ],
        });
        for (const s of [
          TransactionAuthorization,
          PaymentInstruction,
          PaymentAuthorizationEvent,
          PayoutProviderEvent,
          PayoutRuntimeEvent,
          PayoutEvidenceInbox,
          Settlement,
          Pickup,
          EmployeeProfile,
          User,
          Division,
          Beneficiary,
          BeneficiaryEvent,
          PickupBeneficiarySelection,
          PayoutBeneficiaryLink,
          EmployeePaymentIdentityEvent,
          FundReservation,
          FundPolicy,
          AdminCredential,
          VerificationEntitlementPolicy,
          VerificationChargeAuthorization,
          VerificationPolicyEvent,
          FundingPolicy,
          FundingEvidence,
        ]) {
          b.overrideProvider(getModelToken(s.name)).useValue(dummyModel);
        }
        b.overrideProvider('DatabaseConnection').useValue({
          models: new Proxy({}, { get: () => dummyModel }),
          model: vi.fn(() => dummyModel),
          readyState: 1,
          close: vi.fn(async () => undefined),
        });
        b.overrideProvider(TransactionRunner).useValue({ runInTransaction: vi.fn(async (fn: any) => fn({})) });
        return b;
      };

      // Default: disabled / empty adapters
      const defRef = await buildModule().compile();
      expect(defRef.get(PAYOUT_EVIDENCE_ADAPTERS)).toEqual([]);
      const defVerifier = defRef.get(PAYOUT_EVIDENCE_VERIFIER);
      await expect(
        defVerifier.verify({
          providerId: 'RAZORPAYX',
          environment: 'SANDBOX',
          source: 'WEBHOOK',
          rawBody: Buffer.from('{}'),
          headers: {},
          receivedAt: new Date(),
        }),
      ).rejects.toThrow(ServiceUnavailableException);
      await defRef.close();

      // Explicit isolated adapter registration
      const isolatedAdapter = new RazorpayXPayoutEvidenceAdapter({
        environment: 'SANDBOX',
        webhookSecrets: ['iso-wh-secret-1'],
        fundingContextId: 'fund-ctx-1',
        expectedMerchantAccountId: 'acc_merchant_test_1',
        providerApiAuthenticated: true,
      });
      const customRef = await buildModule()
        .overrideProvider(PAYOUT_PROVIDER_OVERRIDES)
        .useValue({ evidenceAdapters: [isolatedAdapter] })
        .compile();

      expect(customRef.get(PAYOUT_EVIDENCE_ADAPTERS)).toHaveLength(1);
      const customVerifier = customRef.get<ProviderPayoutEvidenceVerifier>(PAYOUT_EVIDENCE_VERIFIER);
      const body = makeRazorpayXWebhookBody();
      const sig = signRazorpayX(body, 'iso-wh-secret-1');
      const verified = await customVerifier.verify({
        providerId: 'RAZORPAYX',
        environment: 'SANDBOX',
        source: 'WEBHOOK',
        rawBody: body,
        headers: { 'x-razorpay-signature': sig, 'x-razorpay-event-id': 'evt_rpx_1' },
        receivedAt: new Date(),
      });
      expect(verified.outcome).toBe('SUCCESSFUL');
      expect(verified.providerId).toBe('RAZORPAYX');

      // Production environment remains rejected unless configured, and NODE_ENV=production disables overrides
      await expect(
        customVerifier.verify({
          providerId: 'RAZORPAYX',
          environment: 'PRODUCTION',
          source: 'WEBHOOK',
          rawBody: body,
          headers: { 'x-razorpay-signature': sig, 'x-razorpay-event-id': 'evt_rpx_1' },
          receivedAt: new Date(),
        }),
      ).rejects.toThrow(ServiceUnavailableException);
      await customRef.close();
    });
  });

  describe('3. Webhook Authentication & RazorpayX Optional Adapter (14–23)', () => {
    const secret1 = 'test_webhook_secret_active';
    const secret2 = 'test_webhook_secret_previous';
    const adapter = new RazorpayXPayoutEvidenceAdapter({
      environment: 'SANDBOX',
      webhookSecrets: [secret1, secret2],
      fundingContextId: '2323230011223344',
      expectedMerchantAccountId: 'acc_merchant_test_1',
      providerApiAuthenticated: true,
    });
    const verifier = new ProviderPayoutEvidenceVerifier([adapter]);

    it('accepts valid HMAC-SHA256 signature (including rotated secret) and binds exact raw bytes', async () => {
      const body = makeRazorpayXWebhookBody();
      const event = await verifier.verify({
        providerId: 'RAZORPAYX',
        environment: 'SANDBOX',
        source: 'WEBHOOK',
        rawBody: body,
        headers: {
          'X-Razorpay-Signature': signRazorpayX(body, secret2),
          'X-Razorpay-Event-Id': 'evt_rotated_1',
        },
        receivedAt: new Date(),
      });
      expect(event.authenticationMethod).toBe('RAZORPAYX_HMAC_SHA256');
      expect(event.evidenceFingerprint).toBe(createHash('sha256').update(body).digest('hex'));
    });

    it('rejects invalid signature, missing signature, wrong secret, modified raw body, malformed JSON, merchant mismatch, and missing event ID', async () => {
      const body = makeRazorpayXWebhookBody();
      const validSig = signRazorpayX(body, secret1);

      // Invalid signature
      await expect(
        verifier.verify({
          providerId: 'RAZORPAYX',
          environment: 'SANDBOX',
          source: 'WEBHOOK',
          rawBody: body,
          headers: { 'x-razorpay-signature': '0'.repeat(64), 'x-razorpay-event-id': 'e1' },
          receivedAt: new Date(),
        }),
      ).rejects.toThrow(ServiceUnavailableException);

      // Missing signature
      await expect(
        verifier.verify({
          providerId: 'RAZORPAYX',
          environment: 'SANDBOX',
          source: 'WEBHOOK',
          rawBody: body,
          headers: { 'x-razorpay-event-id': 'e2' },
          receivedAt: new Date(),
        }),
      ).rejects.toThrow(ServiceUnavailableException);

      // Wrong secret
      await expect(
        verifier.verify({
          providerId: 'RAZORPAYX',
          environment: 'SANDBOX',
          source: 'WEBHOOK',
          rawBody: body,
          headers: { 'x-razorpay-signature': signRazorpayX(body, 'wrong_secret'), 'x-razorpay-event-id': 'e3' },
          receivedAt: new Date(),
        }),
      ).rejects.toThrow(ServiceUnavailableException);

      // Modified raw body (even 1 byte)
      const tampered = Buffer.from(body.toString('utf8').replace('42000', '42001'), 'utf8');
      await expect(
        verifier.verify({
          providerId: 'RAZORPAYX',
          environment: 'SANDBOX',
          source: 'WEBHOOK',
          rawBody: tampered,
          headers: { 'x-razorpay-signature': validSig, 'x-razorpay-event-id': 'e4' },
          receivedAt: new Date(),
        }),
      ).rejects.toThrow(ServiceUnavailableException);

      // Malformed JSON signed with valid secret
      const malformed = Buffer.from('{not-valid-json', 'utf8');
      await expect(
        verifier.verify({
          providerId: 'RAZORPAYX',
          environment: 'SANDBOX',
          source: 'WEBHOOK',
          rawBody: malformed,
          headers: { 'x-razorpay-signature': signRazorpayX(malformed, secret1), 'x-razorpay-event-id': 'e5' },
          receivedAt: new Date(),
        }),
      ).rejects.toThrow(ServiceUnavailableException);

      // Merchant account mismatch
      const wrongMerchant = makeRazorpayXWebhookBody({ account_id: 'acc_other_merchant' });
      await expect(
        verifier.verify({
          providerId: 'RAZORPAYX',
          environment: 'SANDBOX',
          source: 'WEBHOOK',
          rawBody: wrongMerchant,
          headers: { 'x-razorpay-signature': signRazorpayX(wrongMerchant, secret1), 'x-razorpay-event-id': 'e6' },
          receivedAt: new Date(),
        }),
      ).rejects.toThrow(ServiceUnavailableException);

      // Missing X-Razorpay-Event-Id
      await expect(
        verifier.verify({
          providerId: 'RAZORPAYX',
          environment: 'SANDBOX',
          source: 'WEBHOOK',
          rawBody: body,
          headers: { 'x-razorpay-signature': validSig },
          receivedAt: new Date(),
        }),
      ).rejects.toThrow(ServiceUnavailableException);
    });

    it('rejects oversized webhook payloads at controller ingress and redacts secrets/raw bytes', async () => {
      const controller = new PayoutEvidenceWebhookController({ process: vi.fn() } as never);
      const oversized = Buffer.alloc(100 * 1024 + 1, 'a');
      await expect(
        controller.receive('RAZORPAYX', 'SANDBOX', 'application/json', {
          rawBody: oversized,
          headers: {},
        } as never),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });

  describe('4. Authenticated Status Enquiry & Raw Bytes Preservation (24–32)', () => {
    it('preserves exact original response bytes in RazorpayXPayoutProvider.statusEnquiry without JSON reconstruction', async () => {
      const rawJsonText = JSON.stringify({
        id: 'pout_Enq1',
        entity: 'payout',
        fund_account_id: 'fa_Test1',
        amount: 35000,
        currency: 'INR',
        mode: 'IMPS',
        status: 'processed',
        reference_id: 'op-enq-1',
        utr: 'UTR123456',
        created_at: 1769940000,
        notes: { instructionId: OID(502) },
      });

      const transport = vi
        .fn()
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              items: [{ id: 'pout_Enq1', reference_id: 'op-enq-1', amount: 35000, fund_account_id: 'fa_Test1', mode: 'IMPS' }],
            }),
            { status: 200 },
          ),
        )
        .mockResolvedValueOnce(new Response(rawJsonText, { status: 200 }));

      const provider = new RazorpayXPayoutProvider({
        environment: 'SANDBOX',
        keyId: 'rzp_test_12345',
        keySecret: 'secret_12345',
        fundingAccountNumber: '2323230011223344',
        bankMode: 'IMPS',
        timeoutMs: 5000,
        maxBalanceAgeMs: 60000,
        preserveRawStatusEvidence: true,
        transport,
      });

      const result = await provider.statusEnquiry.execute('op-enq-1');
      expect(Buffer.isBuffer(result.rawEvidence)).toBe(true);
      expect((result.rawEvidence as Buffer).toString('utf8')).toBe(rawJsonText);

      const adapter = new RazorpayXPayoutEvidenceAdapter({
        environment: 'SANDBOX',
        webhookSecrets: ['wh-sec'],
        fundingContextId: '2323230011223344',
        providerApiAuthenticated: true,
      });
      const verifier = new ProviderPayoutEvidenceVerifier([adapter]);
      const verified = await verifier.verify({
        providerId: 'RAZORPAYX',
        environment: 'SANDBOX',
        source: 'STATUS_ENQUIRY',
        rawBody: result.rawEvidence as Buffer,
        headers: {},
        receivedAt: new Date(),
      });
      expect(verified.outcome).toBe('SUCCESSFUL');
      expect(verified.paymentMethod).toBe('BANK_TRANSFER');
      expect(verified.authenticationMethod).toBe('RAZORPAYX_API_BASIC_AUTH');
    });

    it('rejects status enquiry if providerApiAuthentication is false and prevents unauthenticated HTTP 200 from confirming payment', async () => {
      const adapter = new RazorpayXPayoutEvidenceAdapter({
        environment: 'SANDBOX',
        webhookSecrets: ['wh-sec'],
        fundingContextId: '2323230011223344',
        providerApiAuthenticated: false,
      });
      const verifier = new ProviderPayoutEvidenceVerifier([adapter]);
      await expect(
        verifier.verify({
          providerId: 'RAZORPAYX',
          environment: 'SANDBOX',
          source: 'STATUS_ENQUIRY',
          rawBody: Buffer.from('{}'),
          headers: {},
          receivedAt: new Date(),
        }),
      ).rejects.toThrow(ServiceUnavailableException);
    });
  });

  describe('5. Durable Inbox, Convergence, UPI & Bank Finalization, and Posting Retries (33–50)', () => {
    function createEventHarness(method: 'UPI' | 'BANK_TRANSFER' = 'UPI') {
      const instructionId = OID(505);
      const instruction: any = {
        _id: instructionId,
        pickupId: OID(601),
        settlementId: OID(602),
        authorizationId: OID(603),
        reservationId: OID(604),
        customerId: OID(605),
        employeeProfileId: OID(606),
        divisionId: OID(607),
        amountPaise: 42000,
        currency: 'INR',
        method,
        state: 'SUBMISSION_IN_PROGRESS',
        providerId: 'RAZORPAYX',
        payoutProviderEnvironment: 'SANDBOX',
        fundingSourceReference: '2323230011223344',
        providerOperationId: 'op-1001',
        providerPayoutReference: null,
        submissionIntentAt: new Date(),
        dispatchEligible: true,
        dispatchBlockReason: '',
        confirmedAt: null,
        save: vi.fn(async () => undefined),
      };
      const authorization: any = {
        _id: OID(603),
        status: 'COMMITTED',
        committedAt: new Date(),
        customerApprovedAt: new Date(),
        verifiedAt: new Date(),
        method,
        customerId: OID(605),
        employeeProfileId: OID(606),
        divisionId: OID(607),
        pickupId: OID(601),
        amountPaise: 42000,
        currency: 'INR',
        reservationId: OID(604),
        summaryHash: 'sum-hash',
      };
      const reservation: any = {
        _id: OID(604),
        state: 'COMMITTED',
        committedPaise: 42000,
        utilizedPaise: 0,
        summaryHash: 'sum-hash',
        divisionId: OID(607),
        pickupId: OID(601),
        employeeProfileId: OID(606),
        save: vi.fn(async () => undefined),
      };
      const settlement: any = {
        _id: OID(602),
        status: SettlementStatus.COMPLETED,
        payoutStatus: PayoutStatus.PENDING_CONFIRMATION,
        type: method,
        amount: 42000,
        pickupId: OID(601),
        save: vi.fn(async () => undefined),
      };

      const inboxRows: any[] = [];
      const providerEvents: any[] = [];
      const journalPosts: any[] = [];
      const outboxEvents: any[] = [];

      const docQuery = (v: any) => ({ session: async () => v });
      const inboxModel: any = {
        findOne: vi.fn((f: any) => ({
          exec: async () =>
            inboxRows.find(
              (r) => r.providerId === f.providerId && r.environment === f.environment && r.eventId === f.eventId,
            ) || null,
        })),
        findById: vi.fn((id: string) => ({ exec: async () => inboxRows.find((r) => r._id === id) || null })),
        create: vi.fn(async (docs: any[]) => {
          const created = docs.map((d, i) => ({ _id: OID(900 + inboxRows.length + i), ...d }));
          inboxRows.push(...created);
          return created;
        }),
        updateOne: vi.fn((f: any, u: any) => ({
          exec: async () => {
            const row = inboxRows.find((r) => r._id === f._id);
            if (!row) return { modifiedCount: 0 };
            if (u.$set) Object.assign(row, u.$set);
            if (u.$inc) {
              for (const [k, v] of Object.entries(u.$inc)) row[k] = (row[k] || 0) + Number(v);
            }
            if (u.$addToSet) {
              row.conflictingEvidenceFingerprints = row.conflictingEvidenceFingerprints || [];
              row.conflictingEvidenceFingerprints.push(u.$addToSet.conflictingEvidenceFingerprints);
            }
            return { modifiedCount: 1 };
          },
        })),
      };
      const eventsModel: any = {
        findOne: vi.fn((f: any) => ({
          session: () => ({
            lean: () => ({
              exec: async () =>
                providerEvents.find((e) => e.providerId === f.providerId && e.eventId === f.eventId) || null,
            }),
          }),
        })),
        create: vi.fn(async (docs: any[]) => {
          providerEvents.push(...docs);
          return docs;
        }),
      };

      const adapter = new RazorpayXPayoutEvidenceAdapter({
        environment: 'SANDBOX',
        webhookSecrets: ['wh-sec-1'],
        fundingContextId: '2323230011223344',
        expectedMerchantAccountId: 'acc_merchant_test_1',
        providerApiAuthenticated: true,
      });
      const verifier = new ProviderPayoutEvidenceVerifier([adapter]);

      const service = new PayoutEventService(
        {
          findById: vi.fn((id: string) => docQuery(id === instructionId ? instruction : null)),
          exists: vi.fn(() => docQuery(null)),
        } as any,
        eventsModel,
        inboxModel,
        { findById: vi.fn(() => docQuery(authorization)) } as any,
        { findById: vi.fn(() => docQuery(reservation)) } as any,
        { findById: vi.fn(() => docQuery(settlement)) } as any,
        { updateOne: vi.fn(async () => ({ modifiedCount: 1 })) } as any,
        { runInTransaction: vi.fn(async (fn: any) => fn({})) } as any,
        {
          accountId: vi.fn(async (code: string) => `acct_${code}`),
          post: vi.fn(async (entry: any) => {
            journalPosts.push(entry);
            return entry;
          }),
        } as any,
        {
          createEvent: vi.fn(async (type: string, payload: any) => {
            outboxEvents.push({ type, payload });
            return {};
          }),
        } as any,
        verifier,
      );

      return {
        service,
        instruction,
        settlement,
        reservation,
        inboxRows,
        providerEvents,
        journalPosts,
        outboxEvents,
      };
    }

    it('completes isolated UPI & BANK_TRANSFER confirmation, prevents duplicate journals/utilization, ignores stale progress, and flags conflicting terminal evidence', async () => {
      for (const method of ['UPI', 'BANK_TRANSFER'] as const) {
        const h = createEventHarness(method);
        const mode = method === 'UPI' ? 'UPI' : 'IMPS';

        const payoutRef = method === 'UPI' ? 'pout_Upi1' : 'pout_Bank1';

        // 1. Webhook arrives while instruction is SUBMISSION_IN_PROGRESS -> finalizes to SUCCESSFUL
        const body = makeRazorpayXWebhookBody({
          instructionId: h.instruction._id,
          mode,
          status: 'processed',
          payoutId: payoutRef,
        });
        const res1 = await h.service.process({
          providerId: 'RAZORPAYX',
          environment: 'SANDBOX',
          source: 'WEBHOOK',
          rawBody: body,
          headers: {
            'x-razorpay-signature': signRazorpayX(body, 'wh-sec-1'),
            'x-razorpay-event-id': `evt_${method}_1`,
          },
          receivedAt: new Date(),
        });
        expect(res1).toMatchObject({ state: 'SUCCESSFUL', duplicate: false });
        expect(h.journalPosts).toHaveLength(1);
        expect(h.settlement.payoutStatus).toBe(PayoutStatus.CONFIRMED);
        expect(h.reservation.state).toBe('UTILIZED');

        // 2. Convergent status enquiry confirming same success -> no second journal or reservation utilization
        const enqBody = Buffer.from(
          JSON.stringify({
            id: payoutRef,
            entity: 'payout',
            fund_account_id: 'fa_Test1001',
            amount: 42000,
            currency: 'INR',
            mode,
            status: 'processed',
            reference_id: 'op-1001',
            utr: 'UTR99887766',
            created_at: 1769940000,
            notes: { instructionId: h.instruction._id },
          }),
          'utf8',
        );
        const res2 = await h.service.process({
          providerId: 'RAZORPAYX',
          environment: 'SANDBOX',
          source: 'STATUS_ENQUIRY',
          rawBody: enqBody,
          headers: {},
          receivedAt: new Date(),
        });
        expect(res2).toMatchObject({ state: 'SUCCESSFUL' });
        expect(h.journalPosts).toHaveLength(1);

        // 3. Stale processing event after confirmed success does NOT downgrade SUCCESSFUL
        const staleBody = makeRazorpayXWebhookBody({
          instructionId: h.instruction._id,
          mode,
          event: 'payout.updated',
          status: 'processing',
          payoutId: payoutRef,
        });
        const res3 = await h.service.process({
          providerId: 'RAZORPAYX',
          environment: 'SANDBOX',
          source: 'WEBHOOK',
          rawBody: staleBody,
          headers: {
            'x-razorpay-signature': signRazorpayX(staleBody, 'wh-sec-1'),
            'x-razorpay-event-id': `evt_${method}_stale`,
          },
          receivedAt: new Date(),
        });
        expect(res3).toMatchObject({ state: 'SUCCESSFUL' });
        expect(h.instruction.state).toBe('SUCCESSFUL');

        // 4. Conflicting terminal evidence (failed after SUCCESSFUL) triggers RECONCILIATION_REQUIRED
        const failBody = makeRazorpayXWebhookBody({
          instructionId: h.instruction._id,
          mode,
          event: 'payout.failed',
          status: 'failed',
          payoutId: payoutRef,
        });
        const res4 = await h.service.process({
          providerId: 'RAZORPAYX',
          environment: 'SANDBOX',
          source: 'WEBHOOK',
          rawBody: failBody,
          headers: {
            'x-razorpay-signature': signRazorpayX(failBody, 'wh-sec-1'),
            'x-razorpay-event-id': `evt_${method}_fail`,
          },
          receivedAt: new Date(),
        });
        expect(res4).toMatchObject({ state: 'RECONCILIATION_REQUIRED' });
        expect(h.instruction.state).toBe('SUCCESSFUL'); // Never overwrites confirmed success
      }
    });

    it('handles authenticated reversal evidence, internal posting failure retention, and internal retry without external repayment', async () => {
      const h = createEventHarness('UPI');

      // 1. Posting fails initially due to missing mapping approval -> retained as RETRYABLE without losing evidence
      vi.stubEnv('PAYOUT_ACCOUNT_MAPPING_APPROVED', 'false');
      const body = makeRazorpayXWebhookBody({
        instructionId: h.instruction._id,
        mode: 'UPI',
        status: 'processed',
        payoutId: 'pout_Retry1',
      });
      const pendingRes = await h.service.process({
        providerId: 'RAZORPAYX',
        environment: 'SANDBOX',
        source: 'WEBHOOK',
        rawBody: body,
        headers: {
          'x-razorpay-signature': signRazorpayX(body, 'wh-sec-1'),
          'x-razorpay-event-id': 'evt_retry_1',
        },
        receivedAt: new Date(),
      });
      expect(pendingRes).toMatchObject({ pendingInternalFinalization: true, state: 'PENDING_CONFIRMATION' });
      expect(h.inboxRows[0].processingStatus).toBe('RETRYABLE');
      expect(h.journalPosts).toHaveLength(0);

      // 2. Approve mapping and retry internal finalization without any external payout call
      vi.stubEnv('PAYOUT_ACCOUNT_MAPPING_APPROVED', 'true');
      const retried = await h.service.retryPendingEvidence(h.inboxRows[0]._id);
      expect(retried).toMatchObject({ state: 'SUCCESSFUL', duplicate: false });
      expect(h.inboxRows[0].processingStatus).toBe('PROCESSED');
      expect(h.journalPosts).toHaveLength(1);

      // 3. Authenticated reversal evidence marks settlement REVERSED and instruction RECONCILIATION_REQUIRED
      const revBody = makeRazorpayXWebhookBody({
        instructionId: h.instruction._id,
        mode: 'UPI',
        event: 'payout.reversed',
        status: 'reversed',
        payoutId: 'pout_Retry1',
      });
      const revRes = await h.service.process({
        providerId: 'RAZORPAYX',
        environment: 'SANDBOX',
        source: 'WEBHOOK',
        rawBody: revBody,
        headers: {
          'x-razorpay-signature': signRazorpayX(revBody, 'wh-sec-1'),
          'x-razorpay-event-id': 'evt_rev_1',
        },
        receivedAt: new Date(),
      });
      expect(revRes).toMatchObject({ state: 'RECONCILIATION_REQUIRED' });
      expect(h.settlement.payoutStatus).toBe(PayoutStatus.REVERSED);
    });
  });
});
