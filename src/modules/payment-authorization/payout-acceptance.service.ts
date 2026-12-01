import { ForbiddenException, Inject, Injectable, Optional, ServiceUnavailableException } from '@nestjs/common';
import type { CurrentUserPayload } from '../../common/decorators/current-user.decorator.js';
import { StaffRole } from '../../common/decorators/staff-access.decorator.js';
import type {
  BeneficiaryVerificationProvider,
  FundingConnectivityProvider,
  PayoutProvider,
  PayoutStatementReconciliationProvider,
} from './payout-execution.js';
import { inspectProviderReadiness } from './payout-provider-registry.js';
import {
  BENEFICIARY_VERIFICATION_PROVIDER,
  PAYOUT_FUNDING_CONNECTIVITY,
  PAYOUT_PROVIDER,
  PAYOUT_STATEMENT_RECONCILIATION_PROVIDER,
} from './provider.tokens.js';
import { PayoutRecoveryService } from './payout-recovery.service.js';

export type AcceptanceLevel =
  | 'LEVEL_1_SOURCE'
  | 'LEVEL_2_ISOLATED'
  | 'LEVEL_3_DATABASE'
  | 'LEVEL_4_EXTERNAL_SANDBOX'
  | 'LEVEL_5_PRODUCTION';

export type AcceptanceStatus = 'PASSED' | 'FAILED' | 'BLOCKED' | 'NOT_PERFORMED';

export interface CapabilityClassification {
  documented: boolean;
  sourceImplemented: boolean;
  isolatedTested: boolean;
  configured: boolean;
  merchantEntitled: boolean;
  externallyAccepted: boolean;
  unsupported: boolean;
  unverified: boolean;
  notes?: string;
}

export interface ProviderCapabilityMatrix {
  providerIdentity: string;
  environment: string;
  merchantContext: string;
  fundingAccountContext: string | null;
  productionExecutionDisabled: true;
  capabilities: Record<
    | 'upiPayouts'
    | 'bankPayouts'
    | 'supportedBankTransferModes'
    | 'upiVerification'
    | 'bankAccountVerification'
    | 'accountHolderNameEvidence'
    | 'recipientRegistration'
    | 'registrationLookup'
    | 'verificationEntitlement'
    | 'verificationCharges'
    | 'fundingBalanceEvidence'
    | 'externalFundingReservation'
    | 'prefundedOrApprovedFunding'
    | 'payoutIdempotency'
    | 'idempotencyRetention'
    | 'authenticatedStatusEnquiries'
    | 'webhookAuthentication'
    | 'merchantContextValidation'
    | 'fullReversals'
    | 'partialReversals'
    | 'statementAvailability'
    | 'transactionReferences'
    | 'rateLimits'
    | 'payoutLimits'
    | 'sandboxCapabilityLimitations',
    CapabilityClassification
  >;
}

export interface SanitizedAcceptanceReportEntry {
  scenarioId: string;
  acceptanceLevel: AcceptanceLevel;
  providerId: string;
  environment: string;
  capabilityTested: string;
  fixtureIdentity: string;
  expectedOutcome: string;
  observedOutcome: string;
  status: AcceptanceStatus;
  maskedOperationReference: string | null;
  evidenceFingerprint: string | null;
  financialInvariantVerified: boolean;
  remainingDependency: string | null;
  executedAt: string;
}

export interface CommercialBankingReadinessItem {
  key: string;
  requirement: string;
  businessContext: string;
  status: 'PENDING_EXTERNAL_BANK_ONBOARDING';
  blockingForLive: boolean;
}

@Injectable()
export class PayoutAcceptanceService {
  constructor(
    @Optional() @Inject(PAYOUT_PROVIDER) private readonly payoutProvider?: PayoutProvider,
    @Optional() @Inject(BENEFICIARY_VERIFICATION_PROVIDER) private readonly verificationProvider?: BeneficiaryVerificationProvider,
    @Optional() @Inject(PAYOUT_FUNDING_CONNECTIVITY) private readonly fundingConnectivity?: FundingConnectivityProvider,
    @Optional() @Inject(PAYOUT_STATEMENT_RECONCILIATION_PROVIDER) private readonly statementReconciliation?: PayoutStatementReconciliationProvider,
    @Optional() private readonly recovery?: PayoutRecoveryService,
  ) {}

  private assertFinanceOrAdmin(actor: CurrentUserPayload): void {
    if (actor.staffRole !== StaffRole.SUPER_ADMIN && actor.staffRole !== StaffRole.ACCOUNTANT) {
      throw new ForbiddenException('Super Admin or Accountant authorization is required.');
    }
  }

  inspectCapabilityMatrix(
    actor?: CurrentUserPayload,
    env: NodeJS.ProcessEnv = process.env,
  ): ProviderCapabilityMatrix {
    if (actor) this.assertFinanceOrAdmin(actor);
    const summary = inspectProviderReadiness(
      this.payoutProvider!,
      this.verificationProvider!,
      this.fundingConnectivity!,
      this.statementReconciliation!,
      env,
    );
    const configured = summary.runtimeReadyForSandboxSubmission;
    const mk = (
      sourceImplemented: boolean,
      isolatedTested: boolean,
      capConfigured: boolean,
      unsupported = false,
      notes?: string,
    ): CapabilityClassification => ({
      documented: sourceImplemented,
      sourceImplemented,
      isolatedTested,
      configured: capConfigured,
      // Documentation or sandbox config never proves commercial merchant entitlement or external acceptance.
      merchantEntitled: false,
      externallyAccepted: false,
      unsupported,
      unverified: !capConfigured || !unsupported,
      ...(notes ? { notes } : {}),
    });

    const partialReversalSupported = Boolean(this.payoutProvider?.capabilities?.partialReversals);

    return {
      providerIdentity: summary.payoutProvider.id,
      environment: summary.payoutProvider.environment,
      merchantContext: env.PAYOUT_MERCHANT_CONTEXT?.trim() || 'DEFAULT',
      fundingAccountContext: summary.fundingConnectivity.sourceId,
      productionExecutionDisabled: true,
      capabilities: {
        upiPayouts: mk(true, true, summary.payoutProvider.upiPayouts),
        bankPayouts: mk(true, true, summary.payoutProvider.bankPayouts),
        supportedBankTransferModes: mk(true, true, summary.payoutProvider.bankPayouts, false, 'IMPS/NEFT/RTGS adapter-dependent'),
        upiVerification: mk(true, true, summary.verificationProvider.upiVerification),
        bankAccountVerification: mk(true, true, summary.verificationProvider.bankAccountVerification),
        accountHolderNameEvidence: mk(true, true, summary.verificationProvider.recipientNameEvidence),
        recipientRegistration: mk(true, true, summary.payoutProvider.requiresBeneficiaryRegistration),
        registrationLookup: mk(true, true, summary.payoutProvider.requiresBeneficiaryRegistration),
        verificationEntitlement: mk(true, true, true),
        verificationCharges: mk(true, true, true),
        fundingBalanceEvidence: mk(true, true, summary.fundingConnectivity.configurationReady),
        externalFundingReservation: mk(false, false, false, true, 'External reservation depends on selected bank'),
        prefundedOrApprovedFunding: mk(true, true, summary.fundingConnectivity.configurationReady),
        payoutIdempotency: mk(true, true, summary.payoutProvider.idempotentSubmission),
        idempotencyRetention: mk(true, true, configured),
        authenticatedStatusEnquiries: mk(true, true, summary.payoutProvider.statusEnquirySupported),
        webhookAuthentication: mk(true, true, configured),
        merchantContextValidation: mk(true, true, configured),
        fullReversals: mk(true, true, configured),
        partialReversals: mk(true, true, partialReversalSupported, !partialReversalSupported),
        statementAvailability: mk(true, true, summary.statementReconciliation.configurationReady),
        transactionReferences: mk(true, true, configured),
        rateLimits: mk(true, true, configured),
        payoutLimits: mk(true, true, configured),
        sandboxCapabilityLimitations: mk(true, true, configured, false, 'External sandbox acceptance not yet performed'),
      },
    };
  }

  getCommercialBankingReadinessChecklist(actor?: CurrentUserPayload): {
    businessModel: string;
    commercialProviderSelected: false;
    productionExecutionDisabled: true;
    items: CommercialBankingReadinessItem[];
  } {
    if (actor) this.assertFinanceOrAdmin(actor);
    return {
      businessModel: 'Direct household scrap purchase and B2B/dealer resale (non-marketplace)',
      commercialProviderSelected: false,
      productionExecutionDisabled: true,
      items: [
        {
          key: 'SOLE_PROPRIETORSHIP_ELIGIBILITY',
          requirement: 'Sole proprietorship eligibility confirmation with commercial bank / payout aggregator',
          businessContext: 'ASLI KAATA operating entity structure',
          status: 'PENDING_EXTERNAL_BANK_ONBOARDING',
          blockingForLive: true,
        },
        {
          key: 'BUSINESS_CURRENT_ACCOUNT',
          requirement: 'Active business current account with API payout & statement reconciliation access',
          businessContext: 'Company-funded disbursements for scrap purchases',
          status: 'PENDING_EXTERNAL_BANK_ONBOARDING',
          blockingForLive: true,
        },
        {
          key: 'SCRAP_TRADING_USE_CASE_APPROVAL',
          requirement: 'Written merchant onboarding and scrap-trading use-case approval',
          businessContext: 'Direct scrap purchase + dealer resale',
          status: 'PENDING_EXTERNAL_BANK_ONBOARDING',
          blockingForLive: true,
        },
        {
          key: 'KYC_AND_NON_GST_STATUS',
          requirement: 'Applicable KYC verification and non-GST registration status acceptance',
          businessContext: 'Sole proprietorship non-GST status',
          status: 'PENDING_EXTERNAL_BANK_ONBOARDING',
          blockingForLive: true,
        },
        {
          key: 'PAYOUT_AND_VERIFICATION_ENTITLEMENTS',
          requirement: 'Explicit merchant entitlement for UPI/Bank payout APIs and beneficiary verification',
          businessContext: 'Separate verification entitlement and payout capability governance',
          status: 'PENDING_EXTERNAL_BANK_ONBOARDING',
          blockingForLive: true,
        },
        {
          key: 'CHARGES_LIMITS_AND_SETTLEMENT',
          requirement: 'Verified commercial fee schedule, per-transaction/daily limits, funding & settlement SLA, and escalation contacts',
          businessContext: 'Exact paise accounting and operational recovery SLA',
          status: 'PENDING_EXTERNAL_BANK_ONBOARDING',
          blockingForLive: true,
        },
      ],
    };
  }

  /** Enforce fail-closed activation & configuration safeguards (Section 16). */
  assertActivationSafeguards(input: {
    env?: NodeJS.ProcessEnv;
    payoutProvider?: PayoutProvider;
    method?: 'UPI' | 'BANK_TRANSFER';
    isSyntheticAdapter?: boolean;
    evidenceEnvironment?: 'SANDBOX' | 'PRODUCTION';
    targetEnvironment?: 'SANDBOX' | 'PRODUCTION';
  }): void {
    const env = input.env ?? process.env;
    if (env.NODE_ENV === 'production') {
      throw new ServiceUnavailableException('Production payout execution remains disabled.');
    }
    if (input.isSyntheticAdapter && input.targetEnvironment === 'PRODUCTION') {
      throw new ServiceUnavailableException('Synthetic test adapters cannot activate production execution.');
    }
    if (input.evidenceEnvironment === 'SANDBOX' && input.targetEnvironment === 'PRODUCTION') {
      throw new ConflictErrorProxy('Sandbox evidence cannot confirm production payments.');
    }
    if (!this.recovery) {
      throw new ServiceUnavailableException('Mandatory PayoutRecoveryService dependency is missing.');
    }
    const provider = input.payoutProvider ?? this.payoutProvider;
    if (!provider || provider.id === 'DISABLED' || !provider.configurationReady) {
      throw new ServiceUnavailableException('Approved payout provider configuration is missing or not ready.');
    }
    if (env.PAYOUT_ACCOUNT_MAPPING_APPROVED !== 'true') {
      throw new ServiceUnavailableException('Approved financial account mapping is required.');
    }
    if (!env.PAYOUT_FUNDING_SOURCE_ID?.trim()) {
      throw new ServiceUnavailableException('Approved funding configuration is missing.');
    }
    if (input.method === 'UPI' && !provider.capabilities.upiPayouts) {
      throw new ServiceUnavailableException('Configured provider does not support UPI payouts.');
    }
    if (input.method === 'BANK_TRANSFER' && !provider.capabilities.bankPayouts) {
      throw new ServiceUnavailableException('Configured provider does not support BANK_TRANSFER payouts.');
    }
  }

  /** Build a sanitized acceptance report entry with no secrets or raw bank account numbers. */
  buildSanitizedReportEntry(
    input: Omit<SanitizedAcceptanceReportEntry, 'executedAt' | 'maskedOperationReference'> & {
      operationReference?: string | null;
    },
  ): SanitizedAcceptanceReportEntry {
    const rawRef = input.operationReference?.trim() || null;
    const maskedOperationReference = rawRef
      ? rawRef.length <= 6
        ? '****'
        : `${rawRef.slice(0, 3)}****${rawRef.slice(-3)}`
      : null;

    return {
      scenarioId: input.scenarioId,
      acceptanceLevel: input.acceptanceLevel,
      providerId: input.providerId,
      environment: input.environment,
      capabilityTested: input.capabilityTested,
      fixtureIdentity: input.fixtureIdentity,
      expectedOutcome: input.expectedOutcome,
      observedOutcome: input.observedOutcome,
      status: input.status,
      maskedOperationReference,
      evidenceFingerprint: input.evidenceFingerprint,
      financialInvariantVerified: input.financialInvariantVerified,
      remainingDependency: input.remainingDependency,
      executedAt: new Date().toISOString(),
    };
  }
}

class ConflictErrorProxy extends ServiceUnavailableException {}
