import { ServiceUnavailableException } from '@nestjs/common';

/** P6.1 contracts. No production provider or worker is registered. */
export type PayoutOutcome = 'ACCEPTED' | 'PROCESSING' | 'SUCCESSFUL' | 'DEFINITIVELY_FAILED' | 'UNKNOWN' | 'REVERSED' | 'RECONCILIATION_REQUIRED';
export type PayoutExecutionState =
  | 'COMMITTED_NOT_DISPATCHABLE' | 'DISPATCH_ELIGIBLE' | 'DISPATCH_CLAIMED'
  | 'SUBMISSION_IN_PROGRESS' | 'PROVIDER_ACCEPTED' | 'PROCESSING'
  | 'PENDING_CONFIRMATION' | 'SUCCESSFUL' | 'DEFINITIVELY_FAILED'
  | 'UNKNOWN_OUTCOME' | 'REVERSED' | 'RECONCILIATION_REQUIRED';

export interface PayoutResult {
  outcome: PayoutOutcome;
  providerPayoutReference?: string;
  evidenceReference?: string;
  /** Raw provider evidence; only PayoutEvidenceVerifier may authenticate it. */
  rawEvidence?: unknown;
  observedAt: Date;
}

/** Adapters may classify errors, but an uncertain submission is never safe to replace. */
export interface PayoutProviderFailure {
  code: 'RATE_LIMITED' | 'TEMPORARILY_UNAVAILABLE' | 'DEFINITIVELY_REJECTED' | 'UNKNOWN';
  submissionMayHaveOccurred: boolean;
  retryAfterMs?: number;
}

const payoutOutcomes: readonly PayoutOutcome[] = ['ACCEPTED', 'PROCESSING', 'SUCCESSFUL', 'DEFINITIVELY_FAILED',
  'UNKNOWN', 'REVERSED', 'RECONCILIATION_REQUIRED'];
export function assertPayoutResult(value: PayoutResult): void {
  if (!value || !payoutOutcomes.includes(value.outcome) || !(value.observedAt instanceof Date)
    || !Number.isFinite(value.observedAt.getTime())
    || (value.providerPayoutReference !== undefined && !value.providerPayoutReference.trim())) {
    throw new Error('PAYOUT_PROVIDER_RESPONSE_INVALID');
  }
}

export interface AuthenticatedPayoutEvent {
  eventId: string;
  providerId: string;
  providerPayoutReference: string;
  instructionId: string;
  occurredAt: Date;
  outcome: PayoutOutcome;
  amountPaise: number;
  currency: 'INR';
  evidenceReference: string;
  /** Set only by a configured provider verifier after authenticating the original bytes. */
  providerEnvironment: 'SANDBOX' | 'PRODUCTION';
  fundingContextId: string;
  evidenceFingerprint: string;
  source: 'WEBHOOK' | 'STATUS_ENQUIRY' | 'SUBMISSION_RESPONSE';
  providerStatus: string;
  paymentMethod: 'UPI' | 'BANK_TRANSFER';
  operationId?: string;
  authenticationMethod: string;
  reversalAmountPaise?: number;
  reversalMode?: 'FULL' | 'PARTIAL';
  providerReversalId?: string;
  supportsPartialReversals?: boolean;
}

export interface PayoutEvidenceEnvelope {
  providerId: string;
  environment: 'SANDBOX' | 'PRODUCTION';
  source: 'WEBHOOK' | 'STATUS_ENQUIRY' | 'SUBMISSION_RESPONSE';
  rawBody: Buffer;
  headers: Readonly<Record<string, string | string[] | undefined>>;
  receivedAt: Date;
}

/** The configured verifier resolves provider-specific auth, merchant and replay policy. */
export interface PayoutEvidenceVerifier {
  verify(raw: PayoutEvidenceEnvelope | unknown): Promise<AuthenticatedPayoutEvent>;
}

export const disabledPayoutEvidenceVerifier: PayoutEvidenceVerifier = {
  verify: async () => { throw new ServiceUnavailableException('Authenticated payout evidence provider is not configured.'); },
};

/** Correlation validation is separate from the adapter's cryptographic authentication. */
export function assertPayoutEvidence(event: AuthenticatedPayoutEvent, instruction: {
  id: string; amountPaise: number; currency: string; providerId: string;
  providerEnvironment: string; fundingContextId: string; method: string; operationId?: string | null;
}): void {
  if (!event.eventId || !event.evidenceReference || !event.providerPayoutReference ||
      event.providerId !== instruction.providerId || event.instructionId !== instruction.id ||
      event.providerEnvironment !== instruction.providerEnvironment || event.fundingContextId !== instruction.fundingContextId ||
      event.paymentMethod !== instruction.method ||
      (event.operationId !== undefined && event.operationId !== instruction.operationId) || typeof event.authenticationMethod !== 'string' || !event.authenticationMethod.trim() ||
      !/^[a-f\d]{64}$/i.test(event.evidenceFingerprint) || !event.providerStatus ||
      !Number.isSafeInteger(event.amountPaise) || event.amountPaise !== instruction.amountPaise ||
      event.currency !== instruction.currency || !Number.isFinite(event.occurredAt.getTime())) {
    throw new Error('PAYOUT_EVIDENCE_INVALID');
  }
}

export interface ProviderCapability<TInput, TOutput> {
  supported: boolean;
  execute(input: TInput): Promise<TOutput>;
}

export interface PayoutSubmission {
  instructionId: string;
  idempotencyKey: string;
  amountPaise: number;
  currency: 'INR';
  encryptedDestinationSnapshot: string;
  /** Provider-specific recipient reference, only when registration is a declared requirement. */
  providerRecipientReference?: string;
  method?: 'UPI' | 'BANK_TRANSFER';
}

export interface ProviderBeneficiaryRegistration {
  /** Stable internal identity; adapters may use it only when their API documents idempotent registration. */
  registrationOperationId?: string;
  beneficiaryId: string;
  beneficiaryVersion: number;
  customerId: string;
  method: 'UPI' | 'BANK_TRANSFER';
  displayName: string;
  encryptedDestination: string;
  keyVersion: number;
}

export interface ProviderBeneficiaryReference {
  providerId: string;
  environment: 'SANDBOX' | 'PRODUCTION';
  beneficiaryId: string;
  beneficiaryVersion: number;
  recipientReference: string;
  contactReference?: string;
}

export interface ProviderValidationRequest {
  method: 'UPI' | 'BANK_TRANSFER';
  /** Present only when the verification adapter requires a registered recipient. */
  registration?: { recipientReference: string; contactReference?: string };
  encryptedDestination: string;
  keyVersion: number;
}

export interface ProviderValidationResult {
  providerId: string;
  environment: 'SANDBOX' | 'PRODUCTION';
  reference: string;
  recipientReference?: string;
  state: 'PENDING' | 'ACTIVE' | 'INACTIVE' | 'FAILED' | 'UNKNOWN';
  registeredName?: string;
  observedAt: Date;
}

export interface PayoutProvider {
  readonly id: string;
  readonly environment: 'SANDBOX' | 'PRODUCTION' | 'DISABLED';
  readonly configurationReady: boolean;
  /** Optional adapter-managed source; core funding is selected through FundingConnectivityProvider. */
  readonly fundingAccountIdentity?: string | null;
  /** Adapter must document whether an identical operation key prevents duplicate transfers. */
  readonly idempotentSubmission: boolean;
  /** A registered provider fund account must be bound to the approved beneficiary version. */
  readonly requiresBeneficiaryRegistration?: boolean;
  readonly upiPayouts?: boolean;
  readonly bankPayouts?: boolean;
  readonly reversalHandling?: ProviderCapability<string, PayoutResult>;
  readonly capabilities: PayoutProviderCapabilities;
  /** @deprecated Verification moved to BeneficiaryVerificationProvider; retained for source compatibility only. */
  readonly upiVerification?: ProviderCapability<ProviderValidationRequest, ProviderValidationResult>;
  /** @deprecated Verification moved to BeneficiaryVerificationProvider; retained for source compatibility only. */
  readonly bankVerification?: ProviderCapability<ProviderValidationRequest, ProviderValidationResult>;
  readonly beneficiaryRegistration: ProviderCapability<ProviderBeneficiaryRegistration, ProviderBeneficiaryReference>;
  readonly beneficiaryRegistrationLookup?: ProviderCapability<
    { registrationOperationId: string; beneficiaryId: string; beneficiaryVersion: number },
    ProviderBeneficiaryReference | null
  >;
  readonly payoutCreation: ProviderCapability<PayoutSubmission, PayoutResult>;
  readonly statusEnquiry: ProviderCapability<string, PayoutResult>;
  readonly errorNormalization: ProviderCapability<unknown, PayoutProviderFailure>;
  readonly fundingEnquiry: ProviderCapability<void, number>;
  readonly webhookAuthentication: ProviderCapability<{ body: Buffer; signature: string }, boolean>;
  readonly eventNormalization: ProviderCapability<unknown, PayoutResult>;
  readonly reconciliation: ProviderCapability<string, PayoutResult>;
}

/** Verification can be supplied by an approved organization other than the payout provider. */
export interface BeneficiaryVerificationProvider {
  readonly id: string;
  readonly environment: 'SANDBOX' | 'PRODUCTION' | 'DISABLED';
  readonly configurationReady: boolean;
  readonly requiresBeneficiaryRegistration: boolean;
  readonly verificationCapabilities: BeneficiaryVerificationCapabilities;
  readonly beneficiaryRegistration: ProviderCapability<ProviderBeneficiaryRegistration, ProviderBeneficiaryReference>;
  readonly beneficiaryRegistrationLookup?: ProviderCapability<
    { registrationOperationId: string; beneficiaryId: string; beneficiaryVersion: number },
    ProviderBeneficiaryReference | null
  >;
  readonly upiVerification: ProviderCapability<ProviderValidationRequest, ProviderValidationResult>;
  readonly bankVerification: ProviderCapability<ProviderValidationRequest, ProviderValidationResult>;
  readonly validationEnquiry?: ProviderCapability<{ reference: string; input: ProviderValidationRequest }, ProviderValidationResult>;
}

export interface BeneficiaryVerificationCapabilities {
  upiVerification: boolean;
  bankAccountVerification: boolean;
  recipientNameEvidence: boolean;
  beneficiaryRegistration: boolean;
}

export interface PayoutProviderCapabilities {
  upiPayouts: boolean;
  bankPayouts: boolean;
  beneficiaryRegistration: boolean;
  idempotency: boolean;
  statusEnquiry: boolean;
  authenticatedWebhooks: boolean;
  reversalHandling: boolean;
  partialReversals?: boolean;
  statementReconciliation: boolean;
  providerManagedFunding: boolean;
}

/** Independent approved funding/banking connectivity, with an explicit provider compatibility list. */
export interface FundingConnectivityProvider {
  readonly id: string;
  readonly environment: 'SANDBOX' | 'PRODUCTION' | 'DISABLED';
  readonly configurationReady: boolean;
  readonly sourceId: string | null;
  readonly compatiblePayoutProviderIds: readonly string[];
  readonly balanceEnquiry: ProviderCapability<void, number>;
  readonly externalReservation?: ProviderCapability<
    { instructionId: string; amountPaise: number; currency: 'INR' },
    { reservationReference: string; observedAt: Date }
  >;
}

/** Statement reconciliation may be supplied by a bank or a service separate from payout execution. */
export interface PayoutStatementReconciliationProvider {
  readonly id: string;
  readonly environment: 'SANDBOX' | 'PRODUCTION' | 'DISABLED';
  readonly configurationReady: boolean;
  readonly reconcilesProviderIds: readonly string[];
  readonly statementReconciliation: ProviderCapability<{ payoutProviderId: string; statementReference: string }, PayoutResult>;
}

export const disabledFundingConnectivityProvider: FundingConnectivityProvider = {
  id: 'DISABLED', environment: 'DISABLED', configurationReady: false,
  sourceId: null, compatiblePayoutProviderIds: [], balanceEnquiry: unavailable(),
};

export const disabledPayoutStatementReconciliationProvider: PayoutStatementReconciliationProvider = {
  id: 'DISABLED', environment: 'DISABLED', configurationReady: false,
  reconcilesProviderIds: [], statementReconciliation: unavailable(),
};

export const disabledBeneficiaryVerificationProvider: BeneficiaryVerificationProvider = {
  id: 'DISABLED', environment: 'DISABLED', configurationReady: false,
  requiresBeneficiaryRegistration: false,
  verificationCapabilities: { upiVerification: false, bankAccountVerification: false,
    recipientNameEvidence: false, beneficiaryRegistration: false },
  beneficiaryRegistration: unavailable(), upiVerification: unavailable(), bankVerification: unavailable(),
};

function unavailable<TInput, TOutput>(): ProviderCapability<TInput, TOutput> {
  return { supported: false, execute: async () => { throw new Error('PAYOUT_PROVIDER_DISABLED'); } };
}

/** This is the only runtime provider in P6.1. Tests may inject fakes directly. */
export const disabledPayoutProvider: PayoutProvider = {
  id: 'DISABLED',
  environment: 'DISABLED', configurationReady: false, fundingAccountIdentity: null, idempotentSubmission: false,
  capabilities: { upiPayouts: false, bankPayouts: false, beneficiaryRegistration: false, idempotency: false,
    statusEnquiry: false, authenticatedWebhooks: false, reversalHandling: false,
    statementReconciliation: false, providerManagedFunding: false },
  upiVerification: unavailable(), bankVerification: unavailable(),
  payoutCreation: unavailable(),
  beneficiaryRegistration: unavailable(),
  statusEnquiry: unavailable(), fundingEnquiry: unavailable(), webhookAuthentication: unavailable(),
  errorNormalization: unavailable(), eventNormalization: unavailable(), reconciliation: unavailable(),
};

const transitions: Record<PayoutExecutionState, readonly PayoutExecutionState[]> = {
  COMMITTED_NOT_DISPATCHABLE: ['DISPATCH_ELIGIBLE'],
  DISPATCH_ELIGIBLE: ['DISPATCH_CLAIMED', 'RECONCILIATION_REQUIRED'],
  DISPATCH_CLAIMED: ['DISPATCH_ELIGIBLE', 'SUBMISSION_IN_PROGRESS', 'RECONCILIATION_REQUIRED'],
  SUBMISSION_IN_PROGRESS: ['PROVIDER_ACCEPTED', 'PROCESSING', 'PENDING_CONFIRMATION', 'SUCCESSFUL', 'UNKNOWN_OUTCOME', 'DEFINITIVELY_FAILED', 'RECONCILIATION_REQUIRED'],
  PROVIDER_ACCEPTED: ['PROCESSING', 'PENDING_CONFIRMATION', 'SUCCESSFUL', 'UNKNOWN_OUTCOME', 'DEFINITIVELY_FAILED', 'RECONCILIATION_REQUIRED'],
  PROCESSING: ['PENDING_CONFIRMATION', 'SUCCESSFUL', 'UNKNOWN_OUTCOME', 'DEFINITIVELY_FAILED', 'RECONCILIATION_REQUIRED'],
  PENDING_CONFIRMATION: ['PROCESSING', 'SUCCESSFUL', 'UNKNOWN_OUTCOME', 'DEFINITIVELY_FAILED', 'RECONCILIATION_REQUIRED'],
  UNKNOWN_OUTCOME: ['PROCESSING', 'PENDING_CONFIRMATION', 'SUCCESSFUL', 'DEFINITIVELY_FAILED', 'RECONCILIATION_REQUIRED'],
  DEFINITIVELY_FAILED: ['RECONCILIATION_REQUIRED'],
  SUCCESSFUL: ['REVERSED', 'RECONCILIATION_REQUIRED'],
  REVERSED: ['RECONCILIATION_REQUIRED'],
  RECONCILIATION_REQUIRED: ['PROCESSING', 'PENDING_CONFIRMATION', 'SUCCESSFUL', 'DEFINITIVELY_FAILED', 'REVERSED'],
};

export function assertPayoutTransition(from: PayoutExecutionState, to: PayoutExecutionState): void {
  if (!transitions[from]?.includes(to)) throw new Error(`INVALID_PAYOUT_TRANSITION:${from}:${to}`);
}

export function assertDispatchEligibility(input: {
  state: PayoutExecutionState; dispatchEligible: boolean; authorizationCommitted: boolean;
  reservationCommitted: boolean; amountPaise: number; authorizedAmountPaise: number;
  reservationAmountPaise: number; currency: string; beneficiaryVerified: boolean;
  customerApproved: boolean; locationMatches: boolean; conflicts: boolean;
  providerApproved: boolean; fundingApproved: boolean; riskApproved: boolean;
}): void {
  if (input.state !== 'DISPATCH_ELIGIBLE' || !input.dispatchEligible) throw new Error('PAYOUT_NOT_RELEASED');
  if (!input.authorizationCommitted || !input.reservationCommitted || !input.customerApproved) throw new Error('PAYOUT_AUTHORIZATION_INVALID');
  if (!Number.isSafeInteger(input.amountPaise) || input.amountPaise <= 0 || input.amountPaise !== input.authorizedAmountPaise || input.amountPaise !== input.reservationAmountPaise || input.currency !== 'INR') throw new Error('PAYOUT_AMOUNT_MISMATCH');
  if (!input.beneficiaryVerified) throw new Error('PAYOUT_BENEFICIARY_UNVERIFIED');
  if (!input.locationMatches || input.conflicts || !input.providerApproved || !input.fundingApproved || !input.riskApproved) throw new Error('PAYOUT_EXECUTION_BLOCKED');
}
