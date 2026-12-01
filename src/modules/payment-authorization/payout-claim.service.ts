import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { createHash } from 'node:crypto';
import { PaymentInstruction, type PaymentInstructionDocument } from './payment-authorization.schema.js';

/** Durable, fenced claim primitive. P6.2.2A has no production worker schedule. */
@Injectable()
export class PayoutClaimService {
  constructor(@InjectModel(PaymentInstruction.name) private readonly instructions: Model<PaymentInstructionDocument>) {}

  async claim(instructionId: string, owner: string, now = new Date(), leaseMs = 60_000): Promise<PaymentInstructionDocument | null> {
    // Execution is restricted to an explicitly enabled sandbox outside production.
    if (process.env.NODE_ENV === 'production' || process.env.PAYOUT_EXECUTION_ENABLED !== 'true') return null;
    // A disabled or unidentified provider can never claim a payout.
    if (!process.env.PAYOUT_PROVIDER_ID || process.env.PAYOUT_PROVIDER_ID === 'DISABLED') return null;
    const environment = process.env.PAYOUT_PROVIDER_ENVIRONMENT;
    if (environment !== 'SANDBOX') return null;
    if (!owner || !instructionId || !Number.isSafeInteger(leaseMs) || leaseMs < 5_000) return null;
    return this.instructions.findOneAndUpdate({
      _id: instructionId, state: 'DISPATCH_ELIGIBLE', dispatchEligible: true,
      payoutProviderId: process.env.PAYOUT_PROVIDER_ID, payoutProviderEnvironment: environment,
      providerId: null,
      $or: [{ nextAttemptAt: null }, { nextAttemptAt: { $lte: now } }],
    }, {
      $set: { state: 'DISPATCH_CLAIMED', claimOwner: owner, claimExpiresAt: new Date(now.getTime() + leaseMs) },
      $inc: { claimVersion: 1 },
    }, { new: true }).exec();
  }

  /** A stale claim can only be released if no submission intent was persisted. */
  async recoverExpired(instructionId: string, now = new Date()): Promise<boolean> {
    const result = await this.instructions.updateOne({
      _id: instructionId, state: 'DISPATCH_CLAIMED', claimExpiresAt: { $lte: now }, submissionIntentAt: null,
    }, { $set: { state: 'DISPATCH_ELIGIBLE', claimOwner: null, claimExpiresAt: null } }).exec();
    return result.modifiedCount === 1;
  }

  /** Persist the submission intent before the future provider call; a lost response requires enquiry. */
  async recordSubmissionIntent(instructionId: string, owner: string, now: Date, claimVersion: number): Promise<boolean> {
    if (process.env.NODE_ENV === 'production' || process.env.PAYOUT_EXECUTION_ENABLED !== 'true'
      || !process.env.PAYOUT_PROVIDER_ID || process.env.PAYOUT_PROVIDER_ID === 'DISABLED'
      || process.env.PAYOUT_PROVIDER_ENVIRONMENT !== 'SANDBOX'
      || !Number.isSafeInteger(claimVersion) || claimVersion < 1) return false;
    const providerOperationId = createHash('sha256').update(`aslikaata:payout:${instructionId}`).digest('hex').slice(0, 32);
    const result = await this.instructions.updateOne({
      _id: instructionId, state: 'DISPATCH_CLAIMED', claimOwner: owner,
      payoutProviderId: process.env.PAYOUT_PROVIDER_ID,
      payoutProviderEnvironment: process.env.PAYOUT_PROVIDER_ENVIRONMENT,
      providerId: null, claimExpiresAt: { $gt: now }, submissionIntentAt: null, attemptCount: 0, claimVersion,
    }, { $set: { state: 'SUBMISSION_IN_PROGRESS', submissionIntentAt: now,
      providerId: process.env.PAYOUT_PROVIDER_ID, providerOperationId }, $inc: { attemptCount: 1 } }).exec();
    return result.modifiedCount === 1;
  }

  /** Expired submitted work may be claimed for enquiry, never for another submission. */
  async claimRecovery(instructionId: string, owner: string, now = new Date(), leaseMs = 60_000): Promise<PaymentInstructionDocument | null> {
    if (process.env.NODE_ENV === 'production' || process.env.PAYOUT_EXECUTION_ENABLED !== 'true'
      || !owner || !instructionId || !process.env.PAYOUT_PROVIDER_ID
      || process.env.PAYOUT_PROVIDER_ENVIRONMENT !== 'SANDBOX'
      || !Number.isSafeInteger(leaseMs) || leaseMs < 5_000) return null;
    return this.instructions.findOneAndUpdate({ _id: instructionId, submissionIntentAt: { $ne: null },
      payoutProviderId: process.env.PAYOUT_PROVIDER_ID,
      payoutProviderEnvironment: process.env.PAYOUT_PROVIDER_ENVIRONMENT,
      providerId: process.env.PAYOUT_PROVIDER_ID,
      state: { $in: ['SUBMISSION_IN_PROGRESS', 'PROVIDER_ACCEPTED', 'PROCESSING', 'PENDING_CONFIRMATION', 'UNKNOWN_OUTCOME'] },
      $and: [
        { $or: [{ claimExpiresAt: null }, { claimExpiresAt: { $lte: now } }] },
        { $or: [{ nextAttemptAt: null }, { nextAttemptAt: { $lte: now } }] },
      ],
    }, { $set: { claimOwner: owner, claimExpiresAt: new Date(now.getTime() + leaseMs) },
      $inc: { claimVersion: 1 } }, { new: true }).exec();
  }
}
