import { ServiceUnavailableException } from '@nestjs/common';
import {
  disabledBeneficiaryVerificationProvider,
  disabledFundingConnectivityProvider,
  disabledPayoutProvider,
  disabledPayoutStatementReconciliationProvider,
  type BeneficiaryVerificationProvider,
  type FundingConnectivityProvider,
  type PayoutProvider,
  type PayoutStatementReconciliationProvider,
} from './payout-execution.js';
import type { ProviderPayoutEvidenceAdapter } from './payout-evidence-verifier.js';
import { readPayoutRuntimeConfig, assertPayoutRuntimeReady } from './payout-runtime.config.js';

export const PAYOUT_PROVIDER_OVERRIDES = 'PAYOUT_PROVIDER_OVERRIDES';

export interface PayoutProviderOverrides {
  payoutProvider?: PayoutProvider;
  verificationProvider?: BeneficiaryVerificationProvider;
  fundingConnectivityProvider?: FundingConnectivityProvider;
  statementReconciliationProvider?: PayoutStatementReconciliationProvider;
  evidenceAdapters?: readonly ProviderPayoutEvidenceAdapter[];
}

export function resolvePayoutProvider(overrides?: PayoutProviderOverrides): PayoutProvider {
  if (process.env.NODE_ENV === 'production') return disabledPayoutProvider;
  return overrides?.payoutProvider ?? disabledPayoutProvider;
}

export function resolveBeneficiaryVerificationProvider(
  overrides?: PayoutProviderOverrides,
): BeneficiaryVerificationProvider {
  if (process.env.NODE_ENV === 'production') return disabledBeneficiaryVerificationProvider;
  return overrides?.verificationProvider ?? disabledBeneficiaryVerificationProvider;
}

export function resolveFundingConnectivityProvider(
  overrides?: PayoutProviderOverrides,
): FundingConnectivityProvider {
  if (process.env.NODE_ENV === 'production') return disabledFundingConnectivityProvider;
  return overrides?.fundingConnectivityProvider ?? disabledFundingConnectivityProvider;
}

export function resolveStatementReconciliationProvider(
  overrides?: PayoutProviderOverrides,
): PayoutStatementReconciliationProvider {
  if (process.env.NODE_ENV === 'production') return disabledPayoutStatementReconciliationProvider;
  return overrides?.statementReconciliationProvider ?? disabledPayoutStatementReconciliationProvider;
}

export function resolveEvidenceAdapters(
  overrides?: PayoutProviderOverrides,
): readonly ProviderPayoutEvidenceAdapter[] {
  if (process.env.NODE_ENV === 'production') return [];
  return overrides?.evidenceAdapters ?? [];
}

export interface ProviderReadinessSummary {
  productionExecutionDisabled: true;
  payoutProvider: {
    id: string;
    environment: string;
    configurationReady: boolean;
    upiPayouts: boolean;
    bankPayouts: boolean;
    idempotentSubmission: boolean;
    statusEnquirySupported: boolean;
    requiresBeneficiaryRegistration: boolean;
  };
  verificationProvider: {
    id: string;
    environment: string;
    configurationReady: boolean;
    upiVerification: boolean;
    bankAccountVerification: boolean;
    recipientNameEvidence: boolean;
    requiresBeneficiaryRegistration: boolean;
  };
  fundingConnectivity: {
    id: string;
    environment: string;
    configurationReady: boolean;
    sourceId: string | null;
    compatibleWithPayoutProvider: boolean;
  };
  statementReconciliation: {
    id: string;
    environment: string;
    configurationReady: boolean;
    reconcilesPayoutProvider: boolean;
  };
  runtimeReadyForSandboxSubmission: boolean;
  readinessError: string | null;
}

export function inspectProviderReadiness(
  payout: PayoutProvider,
  verification: BeneficiaryVerificationProvider,
  funding: FundingConnectivityProvider,
  statement: PayoutStatementReconciliationProvider,
  env: NodeJS.ProcessEnv = process.env,
): ProviderReadinessSummary {
  let runtimeReadyForSandboxSubmission = false;
  let readinessError: string | null = null;
  try {
    const config = readPayoutRuntimeConfig(env);
    assertPayoutRuntimeReady(config, payout, true);
    if (
      funding.id !== 'DISABLED' &&
      (funding.id !== config.fundingConnectivityProviderId ||
        funding.environment !== config.fundingConnectivityEnvironment ||
        funding.sourceId !== config.fundingSourceId ||
        !funding.compatiblePayoutProviderIds.includes(payout.id))
    ) {
      throw new ServiceUnavailableException('Funding connectivity binding is incompatible or mismatched.');
    }
    runtimeReadyForSandboxSubmission = true;
  } catch (error) {
    readinessError = error instanceof Error ? error.message : 'Provider configuration is not ready.';
  }

  return {
    productionExecutionDisabled: true,
    payoutProvider: {
      id: payout.id,
      environment: payout.environment,
      configurationReady: payout.configurationReady,
      upiPayouts: payout.capabilities.upiPayouts,
      bankPayouts: payout.capabilities.bankPayouts,
      idempotentSubmission: payout.idempotentSubmission && payout.capabilities.idempotency,
      statusEnquirySupported: payout.statusEnquiry.supported && payout.capabilities.statusEnquiry,
      requiresBeneficiaryRegistration: Boolean(payout.requiresBeneficiaryRegistration),
    },
    verificationProvider: {
      id: verification.id,
      environment: verification.environment,
      configurationReady: verification.configurationReady,
      upiVerification: verification.verificationCapabilities.upiVerification,
      bankAccountVerification: verification.verificationCapabilities.bankAccountVerification,
      recipientNameEvidence: verification.verificationCapabilities.recipientNameEvidence,
      requiresBeneficiaryRegistration: verification.requiresBeneficiaryRegistration,
    },
    fundingConnectivity: {
      id: funding.id,
      environment: funding.environment,
      configurationReady: funding.configurationReady,
      sourceId: funding.sourceId,
      compatibleWithPayoutProvider: funding.compatiblePayoutProviderIds.includes(payout.id),
    },
    statementReconciliation: {
      id: statement.id,
      environment: statement.environment,
      configurationReady: statement.configurationReady,
      reconcilesPayoutProvider: statement.reconcilesProviderIds.includes(payout.id),
    },
    runtimeReadyForSandboxSubmission,
    readinessError,
  };
}
