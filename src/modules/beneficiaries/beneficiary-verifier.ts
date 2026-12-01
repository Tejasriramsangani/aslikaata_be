import type { BeneficiaryMethod } from './beneficiary-data.js';

export type VerificationResult = { status: 'PENDING' | 'VERIFIED' | 'FAILED'; source: string; reference?: string; verifiedAt?: Date; expiresAt?: Date; failureReason?: string };

/** A production provider must be explicitly approved and implemented in a later phase. */
export interface BeneficiaryVerifier {
  verify(method: BeneficiaryMethod, encryptedDestination: string): Promise<VerificationResult>;
}

export class UnavailableBeneficiaryVerifier implements BeneficiaryVerifier {
  async verify(): Promise<VerificationResult> {
    return { status: 'PENDING', source: 'NOT_CONFIGURED' };
  }
}
