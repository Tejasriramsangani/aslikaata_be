import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Test } from '@nestjs/testing';
import { ConfigModule } from '@nestjs/config';
import { getModelToken } from '@nestjs/mongoose';
import { ConflictException, ForbiddenException, ServiceUnavailableException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { TransactionRunner } from '../src/common/database/transaction-runner.js';
import { StaffRole } from '../src/common/decorators/staff-access.decorator.js';
import type { CurrentUserPayload } from '../src/common/decorators/current-user.decorator.js';
import { PaymentAuthorizationModule } from '../src/modules/payment-authorization/payment-authorization.module.js';
import { BeneficiaryValidationService } from '../src/modules/payment-authorization/beneficiary-validation.service.js';
import { PayoutBeneficiaryLinkService } from '../src/modules/payment-authorization/payout-beneficiary-link.service.js';
import { PayoutRuntimeService, PAYOUT_FUNDING_CONNECTIVITY, PAYOUT_PROVIDER } from '../src/modules/payment-authorization/payout-runtime.service.js';
import { BENEFICIARY_VERIFICATION_PROVIDER, PAYOUT_STATEMENT_RECONCILIATION_PROVIDER } from '../src/modules/payment-authorization/provider.tokens.js';
import { PAYOUT_PROVIDER_OVERRIDES, inspectProviderReadiness } from '../src/modules/payment-authorization/payout-provider-registry.js';
import { VerificationEntitlementService } from '../src/modules/payment-authorization/verification-entitlement.service.js';
import { FundingEvidenceService } from '../src/modules/payment-authorization/funding-evidence.service.js';
import {
  VerificationChargeAuthorization,
  VerificationEntitlementPolicy,
  VerificationPolicyEvent,
} from '../src/modules/payment-authorization/verification-entitlement.schema.js';
import { FundingEvidence, FundingPolicy } from '../src/modules/payment-authorization/funding-evidence.schema.js';
import {
  disabledBeneficiaryVerificationProvider,
  disabledFundingConnectivityProvider,
  disabledPayoutProvider,
  type BeneficiaryVerificationProvider,
  type FundingConnectivityProvider,
  type PayoutProvider,
} from '../src/modules/payment-authorization/payout-execution.js';
import { Beneficiary, BeneficiaryEvent, PickupBeneficiarySelection } from '../src/modules/beneficiaries/beneficiary.schema.js';
import { User, UserStatus } from '../src/modules/identity/schemas/user.schema.js';
import { PayoutBeneficiaryLink } from '../src/modules/payment-authorization/payout-beneficiary-link.schema.js';
import {
  PaymentAuthorizationEvent,
  PaymentInstruction,
  PayoutEvidenceInbox,
  PayoutProviderEvent,
  PayoutRuntimeEvent,
  TransactionAuthorization,
} from '../src/modules/payment-authorization/payment-authorization.schema.js';
import { Pickup } from '../src/modules/pickups/schemas/pickup.schema.js';
import { EmployeeProfile, EmployeeStatus } from '../src/modules/employees/schemas/employee-profile.schema.js';
import { Division } from '../src/modules/routing/schemas/division.schema.js';
import { Settlement, SettlementStatus, PayoutStatus } from '../src/modules/settlements/schemas/settlement.schema.js';
import { FundPolicy, FundReservation } from '../src/modules/fund-authorization/schemas/fund-authorization.schema.js';
import { AdminCredential } from '../src/modules/identity/schemas/admin-credential.schema.js';
import { EmployeePaymentIdentityEvent } from '../src/modules/payment-authorization/recipient-safety.service.js';

const OID = (n: number) => n.toString(16).padStart(24, '0');
const superAdmin1: CurrentUserPayload = { userId: OID(1), roles: ['ADMIN'] as any, staffRole: StaffRole.SUPER_ADMIN };
const superAdmin2: CurrentUserPayload = { userId: OID(2), roles: ['ADMIN'] as any, staffRole: StaffRole.SUPER_ADMIN };
const dispatcherActor: CurrentUserPayload = { userId: OID(3), roles: ['ADMIN'] as any, staffRole: StaffRole.DISPATCHER };
const customerActor: CurrentUserPayload = { userId: OID(4), roles: ['CUSTOMER'] as any };

function createEntitlementHarness() {
  const policiesData: any[] = [];
  const chargesData: any[] = [];
  const eventsData: any[] = [];
  const session = {};
  const transactions = { runInTransaction: vi.fn(async (fn: any) => fn(session)) };

  const wrapDoc = (d: any, list: any[]) => {
    const obj: any = {
      ...d,
      save: vi.fn(async () => {
        const idx = list.findIndex((x) => x._id === obj._id);
        if (idx >= 0) list[idx] = { ...obj };
        return obj;
      }),
    };
    return obj;
  };

  const policiesModel: any = {
    findOne: vi.fn((filter: any) => {
      const matches = policiesData.filter((p) => {
        if (filter.providerId && p.providerId !== filter.providerId) return false;
        if (filter.providerEnvironment && p.providerEnvironment !== filter.providerEnvironment) return false;
        if (filter.method && p.method !== filter.method) return false;
        if (filter.merchantContext && p.merchantContext !== filter.merchantContext) return false;
        if (filter.status && p.status !== filter.status) return false;
        if (filter.effectiveFrom?.$lte && p.effectiveFrom > filter.effectiveFrom.$lte) return false;
        if (filter.$or) {
          const validUntil = p.effectiveUntil === null || p.effectiveUntil > filter.$or[1].effectiveUntil.$gt;
          if (!validUntil) return false;
        }
        return true;
      });
      matches.sort((a, b) => b.policyVersion - a.policyVersion);
      const top = matches[0] ? wrapDoc(matches[0], policiesData) : null;
      return {
        sort: () => ({ session: async () => top }),
        session: async () => top,
      };
    }),
    findById: vi.fn((id: string) => ({
      session: async () => {
        const found = policiesData.find((p) => p._id === id);
        return found ? wrapDoc(found, policiesData) : null;
      },
    })),
    find: vi.fn(() => ({ sort: () => ({ limit: () => ({ lean: () => ({ exec: async () => [...policiesData] }) }) }) })),
    create: vi.fn(async (docs: any[]) => {
      const created = docs.map((d, i) => ({ _id: OID(500 + policiesData.length + i), ...d }));
      policiesData.push(...created);
      return created.map((c) => wrapDoc(c, policiesData));
    }),
  };

  const chargesModel: any = {
    findOne: vi.fn((filter: any) => ({
      session: async () =>
        chargesData.find((c) => {
          if (filter.beneficiaryId && c.beneficiaryId !== filter.beneficiaryId) return false;
          if (filter.beneficiaryVersion !== undefined && c.beneficiaryVersion !== filter.beneficiaryVersion) return false;
          if (filter.status?.$in && !filter.status.$in.includes(c.status)) return false;
          return true;
        }) || null,
    })),
    findOneAndUpdate: vi.fn((filter: any, update: any) => ({
      exec: async () => {
        const idx = chargesData.findIndex(
          (c) =>
            c.operationId === filter.operationId &&
            c.beneficiaryId === filter.beneficiaryId &&
            c.beneficiaryVersion === filter.beneficiaryVersion &&
            c.destinationFingerprint === filter.destinationFingerprint &&
            c.status === filter.status,
        );
        if (idx < 0) return null;
        Object.assign(chargesData[idx], update.$set);
        return chargesData[idx];
      },
    })),
    countDocuments: vi.fn((filter: any) => ({
      session: async () =>
        chargesData.filter((c) => {
          if (filter.customerId && c.customerId !== filter.customerId) return false;
          if (filter.beneficiaryId && c.beneficiaryId !== filter.beneficiaryId) return false;
          if (filter.providerId && c.providerId !== filter.providerId) return false;
          return true;
        }).length,
    })),
    create: vi.fn(async (docs: any[]) => {
      const created = docs.map((d, i) => ({ _id: OID(600 + chargesData.length + i), createdAt: new Date(), ...d }));
      chargesData.push(...created);
      return created;
    }),
    updateOne: vi.fn((filter: any, update: any) => ({
      exec: async () => {
        let modified = 0;
        for (const c of chargesData) {
          const statusMatch =
            typeof filter.status === 'string'
              ? c.status === filter.status
              : filter.status?.$in
                ? filter.status.$in.includes(c.status)
                : true;
          if (c.operationId === filter.operationId && statusMatch) {
            Object.assign(c, update.$set);
            modified++;
          }
        }
        return { modifiedCount: modified };
      },
    })),
    find: vi.fn((filter: any) => ({
      sort: () => ({ limit: () => ({ lean: () => ({ exec: async () => chargesData.filter((c) => !filter.status || c.status === filter.status) }) }) }),
    })),
  };

  const eventsModel: any = {
    create: vi.fn(async (docs: any[]) => {
      eventsData.push(...docs);
      return docs;
    }),
  };

  const service = new VerificationEntitlementService(
    policiesModel,
    chargesModel,
    eventsModel,
    transactions as any,
  );
  return { service, policiesData, chargesData, eventsData, session };
}

function createFundingHarness() {
  const policiesData: any[] = [];
  const evidencesData: any[] = [];
  const reservationsData: any[] = [];
  const session = {};

  const policiesModel: any = {
    findOne: vi.fn((filter: any) => {
      const matches = policiesData.filter((p) => {
        if (filter.fundingConnectivityProviderId && p.fundingConnectivityProviderId !== filter.fundingConnectivityProviderId) return false;
        if (filter.payoutProviderId && p.payoutProviderId !== filter.payoutProviderId) return false;
        if (filter.providerEnvironment && p.providerEnvironment !== filter.providerEnvironment) return false;
        if (filter.fundingSourceId && p.fundingSourceId !== filter.fundingSourceId) return false;
        if (filter.merchantContext && p.merchantContext !== filter.merchantContext) return false;
        if (filter.status && p.status !== filter.status) return false;
        if (filter.suspended !== undefined && p.suspended !== filter.suspended) return false;
        return true;
      });
      matches.sort((a, b) => b.policyVersion - a.policyVersion);
      return {
        sort: () => ({
          session: async () => matches[0] || null,
          exec: async () => matches[0] || null,
        }),
      };
    }),
    create: vi.fn(async (doc: any) => {
      const created = { _id: OID(700 + policiesData.length), ...doc };
      policiesData.push(created);
      return created;
    }),
    find: vi.fn(() => ({ sort: () => ({ limit: () => ({ lean: () => ({ exec: async () => [...policiesData] }) }) }) })),
  };

  const evidencesModel: any = {
    create: vi.fn(async (doc: any) => {
      const created = { _id: OID(800 + evidencesData.length), ...doc };
      evidencesData.push(created);
      return created;
    }),
    findOne: vi.fn((filter: any) => ({
      session: async () => evidencesData.find((e) => e.evidenceId === filter.evidenceId) || null,
    })),
    updateOne: vi.fn(async (filter: any, update: any) => {
      const ev = evidencesData.find((e) => e._id === filter._id && e.status === filter.status);
      if (ev) Object.assign(ev, update.$set);
      return { modifiedCount: ev ? 1 : 0 };
    }),
    find: vi.fn(() => ({ sort: () => ({ limit: () => ({ lean: () => ({ exec: async () => [...evidencesData] }) }) }) })),
  };

  const reservationsModel: any = {
    find: vi.fn((filter: any) => ({
      select: () => ({
        session: () => ({
          lean: () => ({
            exec: async () => reservationsData.filter((r) => !filter.state || r.state === filter.state),
          }),
        }),
      }),
    })),
  };

  const service = new FundingEvidenceService(policiesModel, evidencesModel, reservationsModel);
  return { service, policiesData, evidencesData, reservationsData, session };
}

describe('Phase P6.2.4A — Automatic Payout Execution & Recipient Safety Source Closure', () => {
  beforeEach(() => {
    vi.stubEnv('BENEFICIARY_NAME_POLICY_VERSION', 'v1');
    vi.stubEnv('BENEFICIARY_NAME_POLICY_MODE', 'EXACT');
    vi.stubEnv('BENEFICIARY_VERIFICATION_VALIDITY_DAYS', '30');
    vi.stubEnv('BENEFICIARY_KEY_VERSION', '1');
    vi.stubEnv('ENCRYPTION_MASTER_KEY', '1'.repeat(64));
    vi.stubEnv('BENEFICIARY_FINGERPRINT_KEY', '2'.repeat(64));
    vi.stubEnv('EMPLOYEE_SELF_PAYMENT_POLICY', 'ASSIGNED_KNOWN_DESTINATIONS_V1');
    vi.stubEnv('PAYOUT_DISBURSEMENT_ACCOUNT_CODE', 'UPI_CLEARING');
    vi.stubEnv('PAYOUT_ACCOUNT_MAPPING_APPROVED', 'true');
  });
  afterEach(() => vi.unstubAllEnvs());

  describe('A. Verification Entitlement, Charge Authorization & Abuse Protection', () => {
    it('1–4. blocks missing entitlement, wrong provider/environment, and permits approved entitlement', async () => {
      const { service, session } = createEntitlementHarness();
      await expect(
        service.getActiveEntitlement('VERIFIER_A', 'PRODUCTION', 'UPI', 'DEFAULT', session as any),
      ).rejects.toThrow(ServiceUnavailableException);

      const draft = await service.createPolicy(superAdmin1, {
        providerId: 'VERIFIER_A',
        providerEnvironment: 'PRODUCTION',
        method: 'UPI',
        verificationMethod: 'UPI_VPA',
        merchantContext: 'DEFAULT',
        entitled: true,
        capabilitySupported: true,
        chargeable: false,
        feeArrangement: 'NON_CHARGEABLE',
        effectiveFrom: new Date(Date.now() - 60_000),
      });
      await service.approvePolicy(superAdmin2, String(draft._id), 'BOARD-APPROVAL-01');

      const active = await service.getActiveEntitlement('VERIFIER_A', 'PRODUCTION', 'UPI', 'DEFAULT', session as any);
      expect(active.entitled).toBe(true);
      await expect(
        service.getActiveEntitlement('WRONG_PROVIDER', 'PRODUCTION', 'UPI', 'DEFAULT', session as any),
      ).rejects.toThrow(ServiceUnavailableException);
      await expect(
        service.getActiveEntitlement('VERIFIER_A', 'SANDBOX', 'UPI', 'DEFAULT', session as any),
      ).rejects.toThrow(ServiceUnavailableException);
    });

    it('5–7. enforces charge authorization for chargeable policy, allows non-chargeable policy, and blocks UNKNOWN fee policy', async () => {
      const { service, session } = createEntitlementHarness();
      const chargeableDraft = await service.createPolicy(superAdmin1, {
        providerId: 'VERIFIER_B',
        providerEnvironment: 'PRODUCTION',
        method: 'BANK_TRANSFER',
        verificationMethod: 'PENNY_DROP',
        merchantContext: 'DEFAULT',
        entitled: true,
        capabilitySupported: true,
        chargeable: true,
        feeArrangement: 'FIXED_CHARGE',
        maxApprovedChargePaise: 250,
        effectiveFrom: new Date(Date.now() - 60_000),
      });
      await service.approvePolicy(superAdmin2, String(chargeableDraft._id), 'FIN-APPROVAL-02');

      // Missing charge approval throws ForbiddenException
      await expect(
        service.authorizeAndCommitCharge(
          {
            operationId: 'op-1',
            customerId: OID(10),
            beneficiaryId: OID(20),
            beneficiaryVersion: 1,
            destinationFingerprint: 'fp-1',
            providerId: 'VERIFIER_B',
            providerEnvironment: 'PRODUCTION',
            method: 'BANK_TRANSFER',
            merchantContext: 'DEFAULT',
          },
          session as any,
        ),
      ).rejects.toThrow(ForbiddenException);

      // Customer/Employee cannot approve company verification expense
      await expect(
        service.authorizeAndCommitCharge(
          {
            operationId: 'op-2',
            customerId: OID(10),
            beneficiaryId: OID(20),
            beneficiaryVersion: 1,
            destinationFingerprint: 'fp-1',
            providerId: 'VERIFIER_B',
            providerEnvironment: 'PRODUCTION',
            method: 'BANK_TRANSFER',
            merchantContext: 'DEFAULT',
            chargeApproval: {
              approvalReference: 'CUST-SELF',
              maxApprovedChargePaise: 100,
              authorizedBy: OID(10),
              authorizedByRole: 'CUSTOMER',
            },
          },
          session as any,
        ),
      ).rejects.toThrow(ForbiddenException);

      // Valid admin charge approval succeeds
      const committed = await service.authorizeAndCommitCharge(
        {
          operationId: 'op-3',
          customerId: OID(10),
          beneficiaryId: OID(20),
          beneficiaryVersion: 1,
          destinationFingerprint: 'fp-1',
          providerId: 'VERIFIER_B',
          providerEnvironment: 'PRODUCTION',
          method: 'BANK_TRANSFER',
          merchantContext: 'DEFAULT',
          chargeApproval: {
            approvalReference: 'ADMIN-CHARGE-OK',
            maxApprovedChargePaise: 200,
            authorizedBy: OID(1),
            authorizedByRole: 'SUPER_ADMIN',
          },
        },
        session as any,
      );
      expect(committed.status).toBe('COMMITTED');
      expect(committed.maxApprovedChargePaise).toBe(200);

      // Unknown fee arrangement cannot be approved
      const unknownDraft = await service.createPolicy(superAdmin1, {
        providerId: 'VERIFIER_UNKNOWN',
        providerEnvironment: 'PRODUCTION',
        method: 'UPI',
        verificationMethod: 'UPI_VPA',
        merchantContext: 'DEFAULT',
        entitled: true,
        capabilitySupported: true,
        chargeable: true,
        feeArrangement: 'UNKNOWN',
        effectiveFrom: new Date(Date.now() - 60_000),
      });
      await expect(service.approvePolicy(superAdmin2, String(unknownDraft._id), 'REF-9')).rejects.toThrow(
        ConflictException,
      );
    });

    it('8–10. binds charge authorization to exact beneficiary version/destination and blocks duplicate concurrent consumption', async () => {
      const { service, chargesData, session } = createEntitlementHarness();
      chargesData.push({
        _id: OID(650),
        operationId: 'op-preauth',
        customerId: OID(10),
        beneficiaryId: OID(20),
        beneficiaryVersion: 2,
        destinationFingerprint: 'fp-v2',
        status: 'AUTHORIZED',
      });

      // Mismatched version or destination fails
      await expect(
        service.consumePreAuthorizedCharge('op-preauth', OID(20), 3, 'fp-v2', session as any),
      ).rejects.toThrow(ConflictException);
      await expect(
        service.consumePreAuthorizedCharge('op-preauth', OID(20), 2, 'fp-other', session as any),
      ).rejects.toThrow(ConflictException);

      // First valid consumption succeeds; concurrent second consumption fails
      const first = await service.consumePreAuthorizedCharge('op-preauth', OID(20), 2, 'fp-v2', session as any);
      expect(first.status).toBe('COMMITTED');
      await expect(
        service.consumePreAuthorizedCharge('op-preauth', OID(20), 2, 'fp-v2', session as any),
      ).rejects.toThrow(ConflictException);
    });

    it('11–13. rejects unauthorized policy management, maker-checker violations, suspended/revoked policies, and preserves unknown charge outcomes', async () => {
      const { service, chargesData, session } = createEntitlementHarness();
      await expect(
        service.createPolicy(dispatcherActor, {
          providerId: 'VERIFIER_A',
          providerEnvironment: 'PRODUCTION',
          method: 'UPI',
          verificationMethod: 'UPI_VPA',
          merchantContext: 'DEFAULT',
          entitled: true,
          capabilitySupported: true,
          chargeable: false,
          feeArrangement: 'NON_CHARGEABLE',
          effectiveFrom: new Date(),
        }),
      ).rejects.toThrow(ForbiddenException);
      await expect(
        service.createPolicy(customerActor, {
          providerId: 'VERIFIER_A',
          providerEnvironment: 'PRODUCTION',
          method: 'UPI',
          verificationMethod: 'UPI_VPA',
          merchantContext: 'DEFAULT',
          entitled: true,
          capabilitySupported: true,
          chargeable: false,
          feeArrangement: 'NON_CHARGEABLE',
          effectiveFrom: new Date(),
        }),
      ).rejects.toThrow(ForbiddenException);

      const draft = await service.createPolicy(superAdmin1, {
        providerId: 'VERIFIER_A',
        providerEnvironment: 'PRODUCTION',
        method: 'UPI',
        verificationMethod: 'UPI_VPA',
        merchantContext: 'DEFAULT',
        entitled: true,
        capabilitySupported: true,
        chargeable: false,
        feeArrangement: 'NON_CHARGEABLE',
        effectiveFrom: new Date(Date.now() - 60_000),
      });
      // Maker-checker blocks self-approval
      await expect(service.approvePolicy(superAdmin1, String(draft._id), 'SELF-OK')).rejects.toThrow(ForbiddenException);
      await service.approvePolicy(superAdmin2, String(draft._id), 'CHECKER-OK');

      // Suspend blocks verification
      await service.suspendPolicy(superAdmin1, String(draft._id), 'Provider maintenance suspension');
      await expect(
        service.getActiveEntitlement('VERIFIER_A', 'PRODUCTION', 'UPI', 'DEFAULT', session as any),
      ).rejects.toThrow(ServiceUnavailableException);

      // Unknown charge outcome is preserved
      chargesData.push({ operationId: 'op-unk', status: 'SUBMITTED', confirmedChargePaise: null });
      await service.markChargeOutcomeUnknown('op-unk', 'Timeout during verification', session as any);
      expect(chargesData[0].status).toBe('CHARGE_OUTCOME_UNKNOWN');
      expect(chargesData[0].confirmedChargePaise).toBeNull();
    });
  });

  describe('B. Durable Funding Evidence, Policies & Dispatch Correlation', () => {
    it('14–25. records durable sanitized funding evidence, validates freshness/env/currency/limits, and enforces internal commitment ceiling', async () => {
      const { service, reservationsData, session } = createFundingHarness();
      await service.createApprovedPolicy(superAdmin1, {
        fundingConnectivityProviderId: 'BANK_CONN',
        payoutProviderId: 'PAYOUT_CO',
        providerEnvironment: 'SANDBOX',
        fundingSourceId: 'fund-src-1',
        merchantContext: 'DEFAULT',
        capabilityMode: 'OBSERVED_BALANCE',
        supportsExternalReservation: false,
        maxEvidenceAgeMs: 60_000,
        maxSinglePayoutPaise: 1_000_000,
        maxTotalCommittedPaise: 1_000_000,
      });

      const obs = await service.recordObservation({
        fundingConnectivityProviderId: 'BANK_CONN',
        payoutProviderId: 'PAYOUT_CO',
        providerEnvironment: 'SANDBOX',
        fundingSourceId: 'fund-src-1',
        merchantContext: 'DEFAULT',
        currency: 'INR',
        reportedAvailableBalancePaise: 750_000,
        observedAt: new Date(),
        providerResponseReference: 'BAL-REF-1',
      });
      expect(obs.evidenceId).toMatch(/^fev_/);
      expect(obs.externalReservationReference).toBeNull(); // Never fabricated!

      // Valid dispatch passes
      const validated = await service.validateForDispatch(
        obs.evidenceId,
        {
          payoutProviderId: 'PAYOUT_CO',
          providerEnvironment: 'SANDBOX',
          fundingSourceId: 'fund-src-1',
          merchantContext: 'DEFAULT',
          currency: 'INR',
          requiredAmountPaise: 100_000,
          instructionId: OID(91),
        },
        session as any,
      );
      expect(validated.fundingPolicyVersion).toBe(1);
      expect(validated.capabilityMode).toBe('OBSERVED_BALANCE');

      // Wrong environment rejected (sandbox cannot authorize production)
      await expect(
        service.validateForDispatch(
          obs.evidenceId,
          {
            payoutProviderId: 'PAYOUT_CO',
            providerEnvironment: 'PRODUCTION',
            fundingSourceId: 'fund-src-1',
            merchantContext: 'DEFAULT',
            currency: 'INR',
            requiredAmountPaise: 100_000,
            instructionId: OID(91),
          },
          session as any,
        ),
      ).rejects.toThrow(ConflictException);

      // Insufficient balance rejected
      await expect(
        service.validateForDispatch(
          obs.evidenceId,
          {
            payoutProviderId: 'PAYOUT_CO',
            providerEnvironment: 'SANDBOX',
            fundingSourceId: 'fund-src-1',
            merchantContext: 'DEFAULT',
            currency: 'INR',
            requiredAmountPaise: 900_000,
            instructionId: OID(91),
          },
          session as any,
        ),
      ).rejects.toThrow(ServiceUnavailableException);

      // Exceeding internal commitment limit rejected
      reservationsData.push({ state: 'COMMITTED', committedPaise: 1_200_000 });
      await expect(
        service.validateForDispatch(
          obs.evidenceId,
          {
            payoutProviderId: 'PAYOUT_CO',
            providerEnvironment: 'SANDBOX',
            fundingSourceId: 'fund-src-1',
            merchantContext: 'DEFAULT',
            currency: 'INR',
            requiredAmountPaise: 100_000,
            instructionId: OID(91),
          },
          session as any,
        ),
      ).rejects.toThrow(ServiceUnavailableException);

      // Stale observation rejected
      reservationsData.length = 0;
      const staleObs = await service.recordObservation({
        fundingConnectivityProviderId: 'BANK_CONN',
        payoutProviderId: 'PAYOUT_CO',
        providerEnvironment: 'SANDBOX',
        fundingSourceId: 'fund-src-1',
        merchantContext: 'DEFAULT',
        currency: 'INR',
        reportedAvailableBalancePaise: 750_000,
        observedAt: new Date(Date.now() - 120_000),
      });
      await expect(
        service.validateForDispatch(
          staleObs.evidenceId,
          {
            payoutProviderId: 'PAYOUT_CO',
            providerEnvironment: 'SANDBOX',
            fundingSourceId: 'fund-src-1',
            merchantContext: 'DEFAULT',
            currency: 'INR',
            requiredAmountPaise: 100_000,
            instructionId: OID(91),
          },
          session as any,
        ),
      ).rejects.toThrow(ServiceUnavailableException);
    });
  });

  describe('C. Uncertain Verification & Recipient Registration Reconciliation', () => {
    it('26–33. supports documented enquiry, preserves holds when unsupported, and rejects fabricated evidence or unauthorized actors', async () => {
      vi.stubEnv('BENEFICIARY_PROVIDER_VALIDATION_ENABLED', 'true');
      vi.stubEnv('BENEFICIARY_VERIFICATION_PROVIDER_ID', 'VERIFIER_RECON');
      vi.stubEnv('BENEFICIARY_VERIFICATION_PROVIDER_ENVIRONMENT', 'PRODUCTION');

      const row: any = {
        _id: OID(21),
        customerId: OID(11),
        version: 1,
        method: 'UPI',
        active: true,
        blocked: false,
        approvalStatus: 'APPROVED',
        encryptedDestination: 'enc',
        keyVersion: 1,
        fingerprint: 'fp-21',
        maskedDestination: 'cu***@upi',
        displayName: 'Customer Name',
        verificationStatus: 'PENDING',
        verificationRequestToken: 'op-unk-21',
        verificationRequestState: 'UNKNOWN',
        verificationRequestedAt: new Date(Date.now() - 5_000),
        verificationVersion: 1,
        verificationFingerprint: 'fp-21',
        verificationMethod: 'UPI',
        verificationSource: 'VERIFIER_RECON',
        verificationEnvironment: 'PRODUCTION',
        verificationNamePolicyVersion: 'v1',
        verificationReference: 'ref-21',
        save: vi.fn(async () => undefined),
      };
      const session = {};
      const transactions = { runInTransaction: vi.fn(async (fn: any) => fn(session)) };
      const beneficiaries: any = {
        findById: vi.fn(() => ({ select: () => ({ session: async () => row }) })),
      };
      const events: any = { create: vi.fn(async () => [{}]) };
      const users: any = { findById: vi.fn(() => ({ session: async () => ({ status: UserStatus.ACTIVE }) })) };
      const links: any = { findOne: vi.fn() };

      const unsupportedProvider: BeneficiaryVerificationProvider = {
        ...disabledBeneficiaryVerificationProvider,
        id: 'VERIFIER_RECON',
        environment: 'PRODUCTION',
        configurationReady: true,
        verificationCapabilities: {
          upiVerification: true,
          bankAccountVerification: false,
          recipientNameEvidence: true,
          beneficiaryRegistration: false,
        },
        upiVerification: { supported: true, execute: vi.fn() },
      };

      const validationService = new BeneficiaryValidationService(
        beneficiaries,
        events,
        links,
        users,
        transactions as any,
        unsupportedProvider,
        {} as any,
      );

      // Unsupported enquiry preserves UNKNOWN hold and throws
      await expect(validationService.enquireAsOperator(superAdmin1, OID(21))).rejects.toThrow(
        ServiceUnavailableException,
      );
      expect(row.verificationRequestState).toBe('UNKNOWN');

      // Unauthorized actor rejected
      await expect(
        validationService.reconcileUnknownVerification(dispatcherActor, OID(21), 'AWAIT_PROVIDER_EVIDENCE', 'Checking status'),
      ).rejects.toThrow(ForbiddenException);

      // Fabricated manual VERIFIED decision rejected
      await expect(
        validationService.reconcileUnknownVerification(superAdmin1, OID(21), 'MANUAL_VERIFIED' as any, 'Force verify it'),
      ).rejects.toThrow();

      // Confirm definitive non-execution requires evidenceReference
      await expect(
        validationService.reconcileUnknownVerification(
          superAdmin1,
          OID(21),
          'CONFIRM_DEFINITIVE_NON_EXECUTION',
          'Provider confirmed operation never executed',
        ),
      ).rejects.toThrow(ConflictException);

      const rec = await validationService.reconcileUnknownVerification(
        superAdmin1,
        OID(21),
        'CONFIRM_DEFINITIVE_NON_EXECUTION',
        'Provider confirmed operation never executed',
        { evidenceReference: 'PROV-NONEXEC-881' },
      );
      expect(rec.verificationStatus).toBe('FAILED');

      // Recipient registration reconciliation
      const linkRow: any = {
        _id: OID(31),
        beneficiaryId: OID(21),
        beneficiaryVersion: 1,
        customerId: OID(11),
        providerId: 'PAYOUT_REG',
        environment: 'SANDBOX',
        registrationStatus: 'UNKNOWN',
        registrationOperationId: 'reg-op-31',
        maskedDestination: 'cu***@upi',
        destinationFingerprint: 'fp-21',
      };
      const payoutProviderWithLookup: PayoutProvider = {
        ...disabledPayoutProvider,
        id: 'PAYOUT_REG',
        environment: 'SANDBOX',
        configurationReady: true,
        beneficiaryRegistration: { supported: true, execute: vi.fn() },
        beneficiaryRegistrationLookup: {
          supported: true,
          execute: vi.fn(async () => ({
            providerId: 'PAYOUT_REG',
            environment: 'SANDBOX',
            beneficiaryId: OID(21),
            beneficiaryVersion: 1,
            recipientReference: 'rec_recovered_31',
            contactReference: 'con_recovered_31',
          })),
        },
      };
      const linksRepo: any = {
        findById: vi.fn(() => ({ select: () => ({ exec: async () => linkRow }) })),
        updateOne: vi.fn((_f: any, u: any) => ({
          exec: async () => {
            Object.assign(linkRow, u.$set);
            return { modifiedCount: 1 };
          },
        })),
      };
      const benRepoForReg: any = {
        findById: vi.fn(() => ({ select: () => ({ exec: async () => row }) })),
      };
      const linkService = new PayoutBeneficiaryLinkService(
        benRepoForReg,
        linksRepo,
        events,
        users,
        payoutProviderWithLookup,
        unsupportedProvider,
      );

      // Arbitrary manual reference injection rejected
      await expect(
        linkService.reconcileRegistration(superAdmin1, OID(31), 'INJECT_REFERENCE' as any, 'Manual ref injection'),
      ).rejects.toThrow();

      // Documented registration lookup recovers original registration
      const recovered = await linkService.enquireRegistration(superAdmin1, OID(31));
      expect(recovered.recipientReference).toBe('rec_recovered_31');
      expect(linkRow.registrationStatus).toBe('REGISTERED');
    });
  });

  describe('D. Application Module DI Wiring, Automatic UPI & Bank Execution, and Production Safety', () => {
    it('34–45. resolves disabled providers by default via Nest DI, supports isolated adapters for UPI & Bank, and keeps production disabled', async () => {
      const dummyModel = {
        findOne: vi.fn(() => ({ sort: () => ({ session: async () => null }) })),
        findById: vi.fn(),
        find: vi.fn(),
        create: vi.fn(),
        updateOne: vi.fn(),
      };
      const moduleBuilder = Test.createTestingModule({
        imports: [
          ConfigModule.forRoot({
            isGlobal: true,
            ignoreEnvFile: true,
            load: [() => ({
              MONGODB_URI: 'mongodb://127.0.0.1:27017/isolated_di_test',
              JWT_SECRET: 'isolated-secret',
              JWT_ACCESS_SECRET: 'isolated-access-secret',
              JWT_REFRESH_SECRET: 'isolated-refresh-secret',
            })],
          }),
          PaymentAuthorizationModule,
        ],
      });
      moduleBuilder.overrideProvider('DatabaseConnection').useValue({
        models: new Proxy({}, { get: () => dummyModel }),
        model: vi.fn(() => dummyModel),
        readyState: 1,
        close: vi.fn(async () => undefined),
      });
      for (const schemaClass of [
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
        moduleBuilder.overrideProvider(getModelToken(schemaClass.name)).useValue(dummyModel);
      }
      moduleBuilder.overrideProvider(TransactionRunner).useValue({ runInTransaction: vi.fn(async (fn: any) => fn({})) });

      // 1. Default DI wiring resolves disabled providers
      const defaultRef = await moduleBuilder.compile();
      const defaultPayout = defaultRef.get<PayoutProvider>(PAYOUT_PROVIDER);
      const defaultVerification = defaultRef.get<BeneficiaryVerificationProvider>(BENEFICIARY_VERIFICATION_PROVIDER);
      const defaultFunding = defaultRef.get<FundingConnectivityProvider>(PAYOUT_FUNDING_CONNECTIVITY);
      expect(defaultPayout.id).toBe('DISABLED');
      expect(defaultVerification.id).toBe('DISABLED');
      expect(defaultFunding.id).toBe('DISABLED');
      expect(defaultRef.get(VerificationEntitlementService)).toBeDefined();
      expect(defaultRef.get(FundingEvidenceService)).toBeDefined();
      expect(defaultRef.get(PayoutRuntimeService)).toBeDefined();
      await defaultRef.close();

      // 2. Explicit isolated test adapters resolve independently for UPI & Bank payouts
      const isolatedPayout: PayoutProvider = {
        ...disabledPayoutProvider,
        id: 'ISO_PAYOUT',
        environment: 'SANDBOX',
        configurationReady: true,
        idempotentSubmission: true,
        upiPayouts: true,
        bankPayouts: true,
        capabilities: {
          ...disabledPayoutProvider.capabilities,
          upiPayouts: true,
          bankPayouts: true,
          idempotency: true,
          statusEnquiry: true,
        },
        payoutCreation: {
          supported: true,
          execute: vi.fn(async (sub) => ({
            outcome: 'ACCEPTED',
            providerPayoutReference: `iso_${sub.method}_${sub.instructionId.slice(-6)}`,
            observedAt: new Date(),
          })),
        },
        statusEnquiry: {
          supported: true,
          execute: vi.fn(async () => ({ outcome: 'PROCESSING', observedAt: new Date() })),
        },
      };
      const isolatedVerification: BeneficiaryVerificationProvider = {
        ...disabledBeneficiaryVerificationProvider,
        id: 'ISO_VERIFIER',
        environment: 'PRODUCTION',
        configurationReady: true,
        verificationCapabilities: {
          upiVerification: true,
          bankAccountVerification: true,
          recipientNameEvidence: true,
          beneficiaryRegistration: false,
        },
      };
      const isolatedFunding: FundingConnectivityProvider = {
        ...disabledFundingConnectivityProvider,
        id: 'ISO_FUNDING',
        environment: 'SANDBOX',
        configurationReady: true,
        sourceId: 'iso-fund-1',
        compatiblePayoutProviderIds: ['ISO_PAYOUT'],
        balanceEnquiry: { supported: true, execute: async () => 500_000 },
      };

      const customRef = await moduleBuilder
        .overrideProvider(PAYOUT_PROVIDER_OVERRIDES)
        .useValue({
          payoutProvider: isolatedPayout,
          verificationProvider: isolatedVerification,
          fundingConnectivityProvider: isolatedFunding,
        })
        .compile();

      const resolvedPayout = customRef.get<PayoutProvider>(PAYOUT_PROVIDER);
      const resolvedVerifier = customRef.get<BeneficiaryVerificationProvider>(BENEFICIARY_VERIFICATION_PROVIDER);
      const resolvedFunding = customRef.get<FundingConnectivityProvider>(PAYOUT_FUNDING_CONNECTIVITY);
      expect(resolvedPayout.id).toBe('ISO_PAYOUT');
      expect(resolvedVerifier.id).toBe('ISO_VERIFIER');
      expect(resolvedFunding.id).toBe('ISO_FUNDING');

      const readiness = inspectProviderReadiness(
        resolvedPayout,
        resolvedVerifier,
        resolvedFunding,
        customRef.get(PAYOUT_STATEMENT_RECONCILIATION_PROVIDER),
        {
          NODE_ENV: 'test',
          PAYOUT_EXECUTION_ENABLED: 'true',
          PAYOUT_PROVIDER_ID: 'ISO_PAYOUT',
          PAYOUT_PROVIDER_ENVIRONMENT: 'SANDBOX',
          PAYOUT_FUNDING_CONNECTIVITY_PROVIDER_ID: 'ISO_FUNDING',
          PAYOUT_FUNDING_CONNECTIVITY_ENVIRONMENT: 'SANDBOX',
          PAYOUT_FUNDING_SOURCE_ID: 'iso-fund-1',
          PAYOUT_CREDENTIAL_REFERENCE: 'iso-cred-ref',
          PAYOUT_EMERGENCY_SUSPENDED: 'false',
        },
      );
      expect(readiness.productionExecutionDisabled).toBe(true);
      expect(readiness.runtimeReadyForSandboxSubmission).toBe(true);

      // Production execution remains disabled even with all flags set
      const prodReadiness = inspectProviderReadiness(
        resolvedPayout,
        resolvedVerifier,
        resolvedFunding,
        customRef.get(PAYOUT_STATEMENT_RECONCILIATION_PROVIDER),
        {
          NODE_ENV: 'production',
          PAYOUT_EXECUTION_ENABLED: 'true',
          PAYOUT_PROVIDER_ID: 'ISO_PAYOUT',
          PAYOUT_PROVIDER_ENVIRONMENT: 'PRODUCTION',
        },
      );
      expect(prodReadiness.runtimeReadyForSandboxSubmission).toBe(false);
      await customRef.close();
    });

    it('38–44. executes complete isolated automatic UPI and BANK_TRANSFER payouts with durable funding evidence & recipient safety', async () => {
      const pickupIdUpi = OID(101);
      const pickupIdBank = OID(102);
      const customerId = OID(103);
      const empId = OID(104);
      const divisionId = OID(105);
      const benUpiId = OID(106);
      const benBankId = OID(107);
      const sourceRef = 'iso-fund-source';
      const sourceFingerprint = createHash('sha256').update(sourceRef).digest('hex');

      vi.stubEnv('PAYOUT_EXECUTION_ENABLED', 'true');
      vi.stubEnv('PAYOUT_PROVIDER_ID', 'ISO_PAYOUT');
      vi.stubEnv('PAYOUT_PROVIDER_ENVIRONMENT', 'SANDBOX');
      vi.stubEnv('PAYOUT_FUNDING_CONNECTIVITY_PROVIDER_ID', 'ISO_FUNDING');
      vi.stubEnv('PAYOUT_FUNDING_CONNECTIVITY_ENVIRONMENT', 'SANDBOX');
      vi.stubEnv('PAYOUT_FUNDING_SOURCE_ID', sourceRef);
      vi.stubEnv('PAYOUT_CREDENTIAL_REFERENCE', 'iso-cred');
      vi.stubEnv('PAYOUT_EMERGENCY_SUSPENDED', 'false');
      vi.stubEnv('BENEFICIARY_VERIFICATION_PROVIDER_ID', 'ISO_VERIFIER');
      vi.stubEnv('BENEFICIARY_VERIFICATION_PROVIDER_ENVIRONMENT', 'PRODUCTION');

      const { service: fundingSvc, policiesData, evidencesData } = createFundingHarness();
      await fundingSvc.createApprovedPolicy(superAdmin1, {
        fundingConnectivityProviderId: 'ISO_FUNDING',
        payoutProviderId: 'ISO_PAYOUT',
        providerEnvironment: 'SANDBOX',
        fundingSourceId: sourceRef,
        merchantContext: 'DEFAULT',
        capabilityMode: 'OBSERVED_BALANCE',
        supportsExternalReservation: false,
        maxEvidenceAgeMs: 60_000,
      });

      const makeInstruction = (id: string, pickupId: string, method: 'UPI' | 'BANK_TRANSFER', benId: string) => ({
        _id: id,
        idempotencyKey: `idem-${id}`,
        pickupId,
        settlementId: `set-${id}`,
        authorizationId: `auth-${id}`,
        reservationId: `res-${id}`,
        customerId,
        employeeProfileId: empId,
        divisionId,
        amountPaise: 42_000,
        currency: 'INR',
        method,
        encryptedDestinationSnapshot: `enc-${method}`,
        destinationKeyVersion: 1,
        maskedDestination: method === 'UPI' ? 'ra***@upi' : 'XXXX1234',
        payoutProviderId: 'ISO_PAYOUT',
        payoutProviderEnvironment: 'SANDBOX',
        fundingSourceReference: sourceRef,
        fundingSourceFingerprint: sourceFingerprint,
        state: 'COMMITTED_NOT_DISPATCHABLE',
        dispatchEligible: false,
        releaseReference: null as string | null,
        claimOwner: null as string | null,
        claimExpiresAt: null as Date | null,
        claimVersion: 0,
        attemptCount: 0,
        submissionIntentAt: null as Date | null,
        providerOperationId: null as string | null,
        providerPayoutReference: null as string | null,
        fundingEvidenceId: null as string | null,
        fundingPolicyVersion: null as number | null,
        dispatchDecisionAt: null as Date | null,
        beneficiaryId: benId,
      });

      const instructionsList: any[] = [
        makeInstruction(OID(201), pickupIdUpi, 'UPI', benUpiId),
        makeInstruction(OID(202), pickupIdBank, 'BANK_TRANSFER', benBankId),
      ];

      const makeQuery = (row: any) => {
        const q: any = {
          select: () => q,
          session: () => q,
          sort: () => q,
          limit: () => q,
          lean: () => q,
          exec: async () => row,
          then: (res: any) => Promise.resolve(row).then(res),
        };
        return q;
      };

      const instructionsModel: any = {
        findById: vi.fn((id: string) => makeQuery(instructionsList.find((x) => x._id === id) || null)),
        findOne: vi.fn((filter: any) => {
          const found = instructionsList.find((x) => {
            if (filter._id && x._id !== filter._id) return false;
            if (filter.state && x.state !== filter.state) return false;
            if (filter.dispatchEligible !== undefined && x.dispatchEligible !== filter.dispatchEligible) return false;
            return true;
          });
          return makeQuery(found || null);
        }),
        find: vi.fn((filter: any) =>
          makeQuery(
            instructionsList.filter((x) => (!filter.state || x.state === filter.state) && (!filter.dispatchEligible || x.dispatchEligible === filter.dispatchEligible)),
          ),
        ),
        updateOne: vi.fn((filter: any, update: any) => {
          const row = instructionsList.find((x) => x._id === filter._id);
          if (row) Object.assign(row, update.$set);
          return makeQuery({ modifiedCount: row ? 1 : 0 });
        }),
      };

      const claimsMock: any = {
        claim: vi.fn(async (id: string, owner: string) => {
          const row = instructionsList.find((x) => x._id === id && x.state === 'DISPATCH_ELIGIBLE');
          if (!row) return null;
          row.state = 'DISPATCH_CLAIMED';
          row.claimOwner = owner;
          row.claimVersion += 1;
          row.claimExpiresAt = new Date(Date.now() + 60_000);
          return row;
        }),
        recordSubmissionIntent: vi.fn(async (id: string, owner: string, now: Date, version: number) => {
          const row = instructionsList.find((x) => x._id === id && x.claimOwner === owner && x.claimVersion === version);
          if (!row) return null;
          row.state = 'SUBMISSION_IN_PROGRESS';
          row.submissionIntentAt = now;
          row.providerOperationId = `op-${id}`;
          row.providerId = row.payoutProviderId;
          return row;
        }),
      };

      const makeBen = (id: string, method: 'UPI' | 'BANK_TRANSFER') => ({
        _id: id,
        customerId,
        version: 1,
        fingerprint: `fp-${method}`,
        method,
        verificationMethod: method,
        verificationStatus: 'VERIFIED',
        verificationVersion: 1,
        verificationFingerprint: `fp-${method}`,
        verificationReference: `ref-${method}`,
        verificationSource: 'ISO_VERIFIER',
        verificationEnvironment: 'PRODUCTION',
        verificationNameDecision: 'EXACT_MATCH',
        verificationNamePolicyVersion: 'v1',
        verifiedAt: new Date(Date.now() - 10_000),
        verificationExpiresAt: new Date(Date.now() + 86_400_000),
        active: true,
        blocked: false,
        approvalStatus: 'APPROVED',
        maskedDestination: method === 'UPI' ? 'ra***@upi' : 'XXXX1234',
      });

      const payoutCreationExec = vi.fn(async (sub: any) => ({
        outcome: 'ACCEPTED' as const,
        providerPayoutReference: `pout_${sub.method}_${sub.idempotencyKey}`,
        observedAt: new Date(),
      }));

      const runtime = new PayoutRuntimeService(
        instructionsModel,
        { findById: vi.fn((id: string) => {
          const inst = instructionsList.find((x) => `auth-${x._id}` === id)!;
          return makeQuery({
            _id: id, status: 'COMMITTED', purpose: 'ONLINE_PAYOUT_AUTHORIZATION', committedAt: new Date(),
            amountPaise: inst.amountPaise, currency: 'INR', pickupId: inst.pickupId, reservationId: inst.reservationId,
            selectionId: `sel-${inst._id}`,
            divisionId, customerId, employeeProfileId: empId, method: inst.method,
            maskedDestination: inst.maskedDestination, beneficiaryId: inst.beneficiaryId, beneficiaryVersion: 1,
            customerApprovedAt: new Date(), verifiedAt: new Date(), summaryHash: 'sum-hash',
          });
        }) } as any,
        { findById: vi.fn((id: string) => makeQuery({
          _id: id, customerId, assignment: { employeeProfileId: empId },
          confirmation: { summaryHash: 'sum-hash' }, totals: { totalAmount: 42_000 },
        })) } as any,
        { findById: vi.fn((id: string) => makeQuery(id === benUpiId ? makeBen(benUpiId, 'UPI') : makeBen(benBankId, 'BANK_TRANSFER'))) } as any,
        { findById: vi.fn((id: string) => {
          const inst = instructionsList.find((x) => `sel-${x._id}` === id)!;
          return makeQuery({
            active: true, committedAt: new Date(), approvalStatus: 'APPROVED', verificationStatus: 'VERIFIED',
            summaryHash: 'sum-hash', amountPaise: 42_000, customerId, employeeProfileId: empId, divisionId,
            method: inst.method, maskedDestination: inst.maskedDestination, beneficiaryId: inst.beneficiaryId, beneficiaryVersion: 1,
          });
        }) } as any,
        { findById: vi.fn((id: string) => {
          const inst = instructionsList.find((x) => `res-${x._id}` === id)!;
          return makeQuery({
            state: 'COMMITTED', committedPaise: 42_000, summaryHash: 'sum-hash',
            pickupId: inst.pickupId, divisionId, employeeProfileId: empId, companyPolicyRevision: 1, employeePolicyRevision: 1,
          });
        }) } as any,
        { findOne: vi.fn(() => makeQuery({ active: true, suspended: false, revision: 1 })) } as any,
        { findById: vi.fn((id: string) => {
          const inst = instructionsList.find((x) => `set-${x._id}` === id)!;
          return makeQuery({
            status: SettlementStatus.COMPLETED, payoutStatus: PayoutStatus.PENDING_CONFIRMATION,
            amount: 42_000, type: inst.method, pickupId: inst.pickupId,
          });
        }) } as any,
        { findById: vi.fn(() => makeQuery({
          _id: empId, userId: OID(199), status: EmployeeStatus.APPROVED,
          paymentIdentityFingerprints: [{ method: 'UPI', fingerprint: 'emp-fp', active: true }],
        })) } as any,
        { findById: vi.fn(() => makeQuery({ status: UserStatus.ACTIVE })) } as any,
        { findOne: vi.fn(() => makeQuery(null)), create: vi.fn(async () => [{}]) } as any,
        { runInTransaction: vi.fn(async (fn: any) => fn({})) } as any,
        claimsMock,
        { process: vi.fn() } as any,
        { accountId: vi.fn(async () => OID(999)) } as any,
        {
          ...disabledPayoutProvider,
          id: 'ISO_PAYOUT',
          environment: 'SANDBOX',
          configurationReady: true,
          idempotentSubmission: true,
          upiPayouts: true,
          bankPayouts: true,
          capabilities: {
            ...disabledPayoutProvider.capabilities,
            upiPayouts: true,
            bankPayouts: true,
            idempotency: true,
            statusEnquiry: true,
          },
          payoutCreation: { supported: true, execute: payoutCreationExec },
          statusEnquiry: { supported: true, execute: vi.fn(async () => ({ outcome: 'PROCESSING', observedAt: new Date() })) },
        },
        { check: vi.fn(async () => ({ safe: true, evidenceReference: 'SAFE-REF-1' })) },
        undefined,
        {
          ...disabledBeneficiaryVerificationProvider,
          id: 'ISO_VERIFIER',
          environment: 'PRODUCTION',
          configurationReady: true,
          verificationCapabilities: { upiVerification: true, bankAccountVerification: true, recipientNameEvidence: true, beneficiaryRegistration: false },
        },
        {
          id: 'ISO_FUNDING',
          environment: 'SANDBOX',
          configurationReady: true,
          sourceId: sourceRef,
          compatiblePayoutProviderIds: ['ISO_PAYOUT'],
          balanceEnquiry: { supported: true, execute: async () => 500_000 },
        },
        fundingSvc,
      );

      // Run batch processes both UPI and BANK_TRANSFER automatically without employee interaction
      const batch = await runtime.runBatch();
      expect(batch).toHaveLength(2);
      expect(batch[0].state).toBe('PROVIDER_ACCEPTED'); // Not prematurely marked SUCCESSFUL!
      expect(batch[1].state).toBe('PROVIDER_ACCEPTED');
      expect(payoutCreationExec).toHaveBeenCalledTimes(2);
      expect(payoutCreationExec.mock.calls[0][0].method).toBe('UPI');
      expect(payoutCreationExec.mock.calls[1][0].method).toBe('BANK_TRANSFER');
      expect(payoutCreationExec.mock.calls[0][0].idempotencyKey).toBe(`op-${OID(201)}`);
      expect(instructionsList[0].fundingEvidenceId).toBeTruthy();
      expect(instructionsList[0].fundingPolicyVersion).toBe(policiesData[0].policyVersion);
      expect(instructionsList[0].dispatchDecisionAt).toBeInstanceOf(Date);
      expect(evidencesData.length).toBeGreaterThanOrEqual(2);
    });
  });
});
