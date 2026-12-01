import { ConflictException, ServiceUnavailableException } from '@nestjs/common';

/** A completed provider validation proves destination activity, not customer ownership. */
export type ProviderValidationState = 'REQUESTED' | 'PENDING' | 'ACTIVE' | 'INACTIVE' | 'FAILED' | 'UNKNOWN';
export interface ProviderValidationEvidence {
  providerId: string;
  environment: 'SANDBOX' | 'PRODUCTION';
  reference: string;
  recipientReference?: string;
  state: ProviderValidationState;
  registeredName?: string;
  observedAt: Date;
}

export type RecipientNameDecision = 'EXACT_MATCH' | 'MISMATCH' | 'UNAVAILABLE';
export interface RecipientNamePolicy { version: string; mode: 'EXACT' | 'HUMAN_REVIEW'; validityMs: number }

export function recipientNameDecision(providerName: string | undefined, customerApprovedName: string): RecipientNameDecision {
  const normalize = (value: string) => value.normalize('NFKC').toLocaleUpperCase('en-IN')
    .replace(/[^\p{L}\p{N}]+/gu, ' ').trim().replace(/\s+/g, ' ');
  if (!providerName?.trim()) return 'UNAVAILABLE';
  const expected = normalize(customerApprovedName);
  const actual = normalize(providerName);
  if (!expected || !actual) return 'UNAVAILABLE';
  return actual === expected ? 'EXACT_MATCH' : 'MISMATCH';
}

export function approvedNamePolicy(env: NodeJS.ProcessEnv = process.env): RecipientNamePolicy {
  const version = env.BENEFICIARY_NAME_POLICY_VERSION;
  const mode = env.BENEFICIARY_NAME_POLICY_MODE;
  const validityDays = Number(env.BENEFICIARY_VERIFICATION_VALIDITY_DAYS);
  if (!version || !/^[A-Za-z0-9._-]{1,32}$/.test(version)
    || (mode !== 'EXACT' && mode !== 'HUMAN_REVIEW')
    || !Number.isSafeInteger(validityDays) || validityDays < 1 || validityDays > 365) {
    throw new ServiceUnavailableException('Approved beneficiary verification policy is unavailable.');
  }
  return { version, mode, validityMs: validityDays * 86_400_000 };
}

export interface BoundVerification {
  beneficiaryId: string;
  beneficiaryVersion: number;
  destinationFingerprint: string;
  providerId: string;
  environment: 'SANDBOX' | 'PRODUCTION';
  providerReference: string;
  recipientReference?: string;
  method: 'UPI' | 'BANK_TRANSFER';
  observedAt: Date;
  expiresAt: Date;
  nameDecision: RecipientNameDecision;
  namePolicyVersion: string;
}

export function bindVerification(input: {
  beneficiaryId: string; beneficiaryVersion: number; destinationFingerprint: string;
  method: 'UPI' | 'BANK_TRANSFER'; recipientReference?: string;
  customerApprovedName: string; evidence: ProviderValidationEvidence;
  policy: RecipientNamePolicy;
}): BoundVerification {
  const { evidence, policy } = input;
  if (evidence.state !== 'ACTIVE' || !evidence.reference
    || (input.recipientReference !== undefined && evidence.recipientReference !== input.recipientReference)
    || !Number.isSafeInteger(input.beneficiaryVersion) || input.beneficiaryVersion < 1
    || !input.destinationFingerprint || !Number.isFinite(evidence.observedAt?.getTime())
    || evidence.observedAt.getTime() > Date.now() + 30_000) {
    throw new ConflictException('Provider validation evidence is incomplete or mismatched.');
  }
  const decision = recipientNameDecision(evidence.registeredName, input.customerApprovedName);
  if (decision !== 'EXACT_MATCH') throw new ConflictException('Recipient name evidence requires review.');
  return { beneficiaryId: input.beneficiaryId, beneficiaryVersion: input.beneficiaryVersion,
    destinationFingerprint: input.destinationFingerprint, providerId: evidence.providerId,
    environment: evidence.environment, providerReference: evidence.reference,
    recipientReference: evidence.recipientReference, method: input.method, observedAt: evidence.observedAt,
    expiresAt: new Date(evidence.observedAt.getTime() + policy.validityMs),
    nameDecision: decision, namePolicyVersion: policy.version };
}

export function assertCurrentVerification(row: {
  id: string; version: number; fingerprint: string; method?: string; verificationMethod?: string | null; verificationStatus: string;
  verificationVersion?: number | null; verificationFingerprint?: string | null;
  verificationReference?: string | null; verificationSource?: string;
  verificationEnvironment?: string | null; verificationRecipientReference?: string | null; verificationFundAccountId?: string | null;
  verificationNameDecision?: string | null; verificationNamePolicyVersion?: string | null;
  verificationNameReviewedBy?: string | null; verificationNameReviewedAt?: Date | null;
  verificationNameReviewReason?: string | null;
  verificationExpiresAt?: Date | null; active: boolean; blocked: boolean; approvalStatus: string;
}, context: { providerId: string; environment: string; namePolicyVersion: string; method?: string; recipientReference?: string; now?: Date }): void {
  if (!row.active || row.blocked || row.approvalStatus !== 'APPROVED'
    || row.verificationStatus !== 'VERIFIED' || row.verificationVersion !== row.version
    || row.verificationFingerprint !== row.fingerprint || !row.verificationReference
    || row.verificationSource !== context.providerId || row.verificationEnvironment !== context.environment
    || (row.verificationNameDecision !== 'EXACT_MATCH'
      && !(row.verificationNameDecision === 'APPROVED_VARIATION' && !!row.verificationNameReviewedBy
        && !!row.verificationNameReviewedAt && !!row.verificationNameReviewReason?.trim()))
    || row.verificationNamePolicyVersion !== context.namePolicyVersion
    || (context.method && row.verificationMethod !== context.method)
    || (context.recipientReference && (row.verificationRecipientReference || row.verificationFundAccountId) !== context.recipientReference)
    || !row.verificationExpiresAt || row.verificationExpiresAt.getTime() <= (context.now || new Date()).getTime()) {
    throw new ConflictException('Current beneficiary verification and approval are required.');
  }
}
