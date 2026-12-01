import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema } from 'mongoose';

export type PayoutBeneficiaryLinkDocument = HydratedDocument<PayoutBeneficiaryLink>;

/** Provider registration is a reference, never proof that the beneficiary was verified. */
@Schema({ collection: 'payoutbeneficiarylinks', timestamps: { createdAt: true, updatedAt: false } })
export class PayoutBeneficiaryLink {
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'Beneficiary', required: true, immutable: true }) beneficiaryId: string;
  @Prop({ type: Number, required: true, immutable: true }) beneficiaryVersion: number;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', required: true, immutable: true }) customerId: string;
  @Prop({ type: String, required: true, immutable: true }) providerId: string;
  @Prop({ type: String, required: true, enum: ['SANDBOX', 'PRODUCTION'], immutable: true }) environment: 'SANDBOX' | 'PRODUCTION';
  /** Generic adapter registration references; these are scoped to providerId + environment. */
  @Prop({ type: String, default: null }) contactReference?: string | null;
  @Prop({ type: String, default: null }) recipientReference?: string | null;
  /** Durable registration intent; unresolved attempts are never automatically replaced. */
  @Prop({ type: String, default: 'REGISTERED', enum: ['REQUESTED', 'UNKNOWN', 'REGISTERED'] }) registrationStatus?: 'REQUESTED' | 'UNKNOWN' | 'REGISTERED';
  @Prop({ type: String, default: null, immutable: true }) registrationOperationId?: string | null;
  @Prop({ type: Date, default: null }) registrationAttemptedAt?: Date | null;
  /** Legacy RazorpayX fields, retained for existing registrations and adapter mapping only. */
  @Prop({ type: String, default: null, immutable: true }) contactId?: string | null;
  @Prop({ type: String, default: null, immutable: true }) fundAccountId?: string | null;
  @Prop({ type: String, required: true, immutable: true }) maskedDestination: string;
  @Prop({ type: String, select: false, immutable: true }) destinationFingerprint?: string;
  @Prop({ type: Date, default: null }) registeredAt?: Date | null;
}

export const PayoutBeneficiaryLinkSchema = SchemaFactory.createForClass(PayoutBeneficiaryLink);
PayoutBeneficiaryLinkSchema.index({ providerId: 1, environment: 1, beneficiaryId: 1, beneficiaryVersion: 1 }, { unique: true });

/** Read the normalized adapter reference, with a compatibility fallback for existing RazorpayX rows. */
export function registeredRecipientReference(link: Pick<PayoutBeneficiaryLink, 'recipientReference' | 'fundAccountId' | 'registrationStatus'> | null | undefined): string | undefined {
  if (link?.registrationStatus && link.registrationStatus !== 'REGISTERED') return undefined;
  return link?.recipientReference || link?.fundAccountId || undefined;
}

/** Generic adapters may use a secondary registration reference; legacy rows store it as contactId. */
export function registeredContactReference(link: Pick<PayoutBeneficiaryLink, 'contactReference' | 'contactId'> | null | undefined): string | undefined {
  return link?.contactReference || link?.contactId || undefined;
}
