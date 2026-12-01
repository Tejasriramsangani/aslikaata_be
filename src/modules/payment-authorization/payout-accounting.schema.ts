import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema } from 'mongoose';

export type PayoutAccountingPolicyDocument = HydratedDocument<PayoutAccountingPolicy>;
export type PayoutFinancialPostingRecordDocument = HydratedDocument<PayoutFinancialPostingRecord>;

export type FundingAccountingModel =
  | 'DIRECT_BANK'
  | 'PREFUNDED_PROVIDER'
  | 'CONNECTED_BANKING'
  | 'CLEARING';

export type PostingCategory =
  | 'PAYOUT_CONFIRMED'
  | 'FUNDING_TRANSFER'
  | 'BANK_SETTLEMENT'
  | 'PROVIDER_FEE'
  | 'PROVIDER_FEE_REFUND'
  | 'VERIFICATION_FEE'
  | 'VERIFICATION_FEE_REFUND'
  | 'REVERSAL_FULL'
  | 'REVERSAL_PARTIAL';

@Schema({ collection: 'payoutaccountingpolicies', timestamps: true, optimisticConcurrency: true })
export class PayoutAccountingPolicy {
  @Prop({ type: Number, required: true, min: 1 }) policyVersion: number;
  @Prop({ type: String, required: true }) providerId: string;
  @Prop({ type: String, required: true, enum: ['SANDBOX', 'PRODUCTION'] }) providerEnvironment: 'SANDBOX' | 'PRODUCTION';
  @Prop({ type: String, required: true, enum: ['UPI', 'BANK_TRANSFER'] }) method: 'UPI' | 'BANK_TRANSFER';
  @Prop({
    type: String,
    required: true,
    enum: ['DIRECT_BANK', 'PREFUNDED_PROVIDER', 'CONNECTED_BANKING', 'CLEARING'],
  })
  fundingModel: FundingAccountingModel;
  @Prop({
    type: String,
    required: true,
    enum: ['BANK', 'PROVIDER_HELD_FUNDS', 'UPI_CLEARING', 'PAYMENT_CLEARING'],
  })
  principalCreditAccountCode: 'BANK' | 'PROVIDER_HELD_FUNDS' | 'UPI_CLEARING' | 'PAYMENT_CLEARING';
  @Prop({ type: String, required: true, enum: ['BANK', 'PROVIDER_HELD_FUNDS'], default: 'BANK' })
  settlementCreditAccountCode: 'BANK' | 'PROVIDER_HELD_FUNDS';
  @Prop({ type: String, required: true, enum: ['PAYOUT_FEE_EXPENSE', 'BANK_CHARGES_EXPENSE'], default: 'PAYOUT_FEE_EXPENSE' })
  feeExpenseAccountCode: 'PAYOUT_FEE_EXPENSE' | 'BANK_CHARGES_EXPENSE';
  @Prop({ type: String, required: true, enum: ['BANK', 'PROVIDER_HELD_FUNDS', 'PAYMENT_CLEARING'], default: 'BANK' })
  feeCreditAccountCode: 'BANK' | 'PROVIDER_HELD_FUNDS' | 'PAYMENT_CLEARING';
  @Prop({ type: String, required: true, enum: ['VERIFICATION_FEE_EXPENSE'], default: 'VERIFICATION_FEE_EXPENSE' })
  verificationExpenseAccountCode: 'VERIFICATION_FEE_EXPENSE';
  @Prop({ type: String, required: true, enum: ['BANK', 'PROVIDER_HELD_FUNDS', 'PAYMENT_CLEARING'], default: 'BANK' })
  verificationCreditAccountCode: 'BANK' | 'PROVIDER_HELD_FUNDS' | 'PAYMENT_CLEARING';
  @Prop({ type: String, required: true, enum: ['BANK', 'PROVIDER_HELD_FUNDS', 'REVERSAL_CLEARING'], default: 'REVERSAL_CLEARING' })
  reversalDebitAccountCode: 'BANK' | 'PROVIDER_HELD_FUNDS' | 'REVERSAL_CLEARING';
  @Prop({ type: String, enum: ['TAX_INPUT_OR_EXPENSE', null], default: null })
  taxAccountCode?: 'TAX_INPUT_OR_EXPENSE' | null;
  @Prop({ type: Boolean, required: true, default: false }) taxTreatmentApproved: boolean;
  @Prop({ type: Boolean, required: true, default: false }) allowPartialReversalAccounting: boolean;
  @Prop({ type: String, required: true, enum: ['PENDING_APPROVAL', 'APPROVED', 'SUSPENDED', 'REVOKED', 'REJECTED'], default: 'APPROVED' })
  status: 'PENDING_APPROVAL' | 'APPROVED' | 'SUSPENDED' | 'REVOKED' | 'REJECTED';
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', default: null }) proposedBy?: string | null;
  @Prop({ type: Date, default: null }) proposedAt?: Date | null;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', default: null }) createdBy?: string | null;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', default: null }) approvedBy?: string | null;
  @Prop({ type: Date, default: null }) approvedAt?: Date | null;
  @Prop({ type: Date, default: null }) effectiveFrom?: Date | null;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', default: null }) revokedBy?: string | null;
  @Prop({ type: Date, default: null }) revokedAt?: Date | null;
  @Prop({ type: String, default: null }) revokeReason?: string | null;
  createdAt?: Date;
  updatedAt?: Date;
}
export const PayoutAccountingPolicySchema = SchemaFactory.createForClass(PayoutAccountingPolicy);
PayoutAccountingPolicySchema.index(
  { providerId: 1, providerEnvironment: 1, method: 1, policyVersion: 1 },
  { unique: true },
);

@Schema({ collection: 'payoutfinancialpostings', timestamps: true })
export class PayoutFinancialPostingRecord {
  @Prop({ type: String, required: true, unique: true, immutable: true }) idempotencyKey: string;
  @Prop({
    type: String,
    required: true,
    enum: [
      'PAYOUT_CONFIRMED',
      'FUNDING_TRANSFER',
      'BANK_SETTLEMENT',
      'PROVIDER_FEE',
      'PROVIDER_FEE_REFUND',
      'VERIFICATION_FEE',
      'VERIFICATION_FEE_REFUND',
      'REVERSAL_FULL',
      'REVERSAL_PARTIAL',
    ],
    immutable: true,
  })
  postingCategory: PostingCategory;
  @Prop({ type: String, default: null, index: true }) instructionId?: string | null;
  @Prop({ type: String, default: null, index: true }) pickupId?: string | null;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'Division', required: true, index: true, immutable: true })
  divisionId: string;
  @Prop({ type: String, default: null }) journalId?: string | null;
  @Prop({ type: Number, required: true, min: 1 }) accountingPolicyVersion: number;
  @Prop({ type: String, required: true }) fundingModel: FundingAccountingModel;
  @Prop({ type: Number, required: true, min: 0 }) amountPaise: number;
  @Prop({ type: Number, required: true, min: 0, default: 0 }) principalPaise: number;
  @Prop({ type: Number, required: true, min: 0, default: 0 }) feePaise: number;
  @Prop({ type: Number, required: true, min: 0, default: 0 }) taxPaise: number;
  @Prop({ type: Number, required: true, min: 0, default: 0 }) cumulativeRefundedPaise: number;
  @Prop({ type: String, required: true, enum: ['INR'], default: 'INR' }) currency: 'INR';
  @Prop({ type: String, required: true }) providerId: string;
  @Prop({ type: String, required: true, enum: ['SANDBOX', 'PRODUCTION'] }) providerEnvironment: 'SANDBOX' | 'PRODUCTION';
  @Prop({ type: String, default: null }) providerReference?: string | null;
  @Prop({ type: String, required: true }) evidenceReference: string;
  @Prop({ type: String, required: true, enum: ['POSTED', 'EXCEPTION'], default: 'POSTED' })
  status: 'POSTED' | 'EXCEPTION';
  @Prop({ type: String, default: null }) exceptionReason?: string | null;
  createdAt?: Date;
}
export const PayoutFinancialPostingRecordSchema = SchemaFactory.createForClass(PayoutFinancialPostingRecord);
PayoutFinancialPostingRecordSchema.index({ divisionId: 1, postingCategory: 1, createdAt: -1 });
