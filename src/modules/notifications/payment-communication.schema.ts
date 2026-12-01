import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema } from 'mongoose';

export type CommunicationTemplateDocument = HydratedDocument<CommunicationTemplate>;
export type PaymentNotificationDeliveryDocument = HydratedDocument<PaymentNotificationDelivery>;

export type CommunicationPurpose =
  | 'LOGIN_OTP'
  | 'ONLINE_TRANSACTION_AUTHORIZATION_OTP'
  | 'CASH_RECEIPT_ACKNOWLEDGMENT_OTP'
  | 'PURCHASE_SUMMARY_READY'
  | 'BENEFICIARY_APPROVAL_REQUIRED'
  | 'PAYMENT_PROCESSING'
  | 'PAYMENT_PENDING_CONFIRMATION'
  | 'PAYMENT_SUCCESSFUL'
  | 'PAYMENT_UNSUCCESSFUL'
  | 'PAYMENT_UNDER_INVESTIGATION'
  | 'PAYMENT_PARTIAL_REVERSAL'
  | 'PAYMENT_FULL_REVERSAL'
  | 'REPAYMENT_PROCESSING'
  | 'REPAYMENT_CONFIRMED'
  | 'RECEIPT_AVAILABLE'
  | 'INTERNAL_OPERATIONAL_ALERT';

export type CommunicationChannel = 'SMS' | 'WHATSAPP' | 'IN_APP' | 'PUSH';

export type TemplateApprovalStatus =
  | 'DRAFT'
  | 'SUBMITTED_FOR_APPROVAL'
  | 'APPROVED'
  | 'CONFIGURED'
  | 'REJECTED'
  | 'SUSPENDED'
  | 'REVOKED'
  | 'APPROVAL_UNVERIFIED';

export type NotificationDeliveryState =
  | 'QUEUED'
  | 'VALIDATION_PENDING'
  | 'BLOCKED_TEMPLATE_UNAVAILABLE'
  | 'BLOCKED_CONFIGURATION'
  | 'READY_FOR_DELIVERY'
  | 'DELIVERY_IN_PROGRESS'
  | 'PROVIDER_ACCEPTED'
  | 'DELIVERED'
  | 'DELIVERY_FAILED'
  | 'DELIVERY_OUTCOME_UNKNOWN'
  | 'RETRY_SCHEDULED'
  | 'EXPIRED'
  | 'SUPPRESSED'
  | 'CANCELLED'
  | 'DEAD_LETTERED';

export type DeliveryFailureCategory =
  | 'INVALID_RECIPIENT'
  | 'UNAPPROVED_TEMPLATE'
  | 'MISSING_TEMPLATE'
  | 'INVALID_VARIABLES'
  | 'PROVIDER_AUTH_FAILURE'
  | 'PROVIDER_ENTITLEMENT_FAILURE'
  | 'RATE_LIMITED'
  | 'TEMPORARY_OUTAGE'
  | 'DEFINITIVE_NON_DELIVERY'
  | 'UNKNOWN_DELIVERY_OUTCOME'
  | 'EXPIRED_COMMUNICATION'
  | 'UNSUPPORTED_CHANNEL'
  | 'CONFIGURATION_FAILURE';

@Schema({ timestamps: true })
export class CommunicationTemplate {
  @Prop({ required: true, trim: true })
  templateId!: string;

  @Prop({ required: true, min: 1 })
  templateVersion!: number;

  @Prop({ type: String, required: true })
  purpose!: CommunicationPurpose;

  @Prop({ type: String, required: true })
  channel!: CommunicationChannel;

  @Prop({ required: true, trim: true })
  providerId!: string;

  @Prop({ type: String, default: null })
  externalTemplateRef?: string | null;

  @Prop({ required: true, default: 'en' })
  language!: string;

  @Prop({ type: [String], default: [] })
  requiredVariables!: string[];

  @Prop({ type: String, required: true, default: 'DRAFT' })
  approvalStatus!: TemplateApprovalStatus;

  @Prop({ type: String, required: true, enum: ['SANDBOX', 'PRODUCTION'], default: 'SANDBOX' })
  environment!: 'SANDBOX' | 'PRODUCTION';

  @Prop({ type: Date, default: () => new Date() })
  effectiveFrom!: Date;

  @Prop({ type: Date, default: null })
  revokedAt?: Date | null;

  @Prop({ type: Date, default: null })
  lastVerifiedAt?: Date | null;

  @Prop({ required: true })
  createdBy!: string;
}

export const CommunicationTemplateSchema = SchemaFactory.createForClass(CommunicationTemplate);
CommunicationTemplateSchema.index({ templateId: 1, templateVersion: -1 }, { unique: true });

@Schema({ timestamps: true })
export class PaymentNotificationDelivery {
  @Prop({ required: true, unique: true })
  notificationKey!: string;

  @Prop({ required: true })
  domainEventId!: string;

  @Prop({ type: String, required: true })
  purpose!: CommunicationPurpose;

  @Prop({ required: true })
  recipientUserId!: string;

  @Prop({ type: String, required: true, enum: ['CUSTOMER', 'EMPLOYEE', 'ADMIN'] })
  recipientRole!: 'CUSTOMER' | 'EMPLOYEE' | 'ADMIN';

  @Prop({ type: String, required: true })
  channel!: CommunicationChannel;

  @Prop({ type: String, default: null })
  maskedDestination?: string | null;

  @Prop({ type: String, default: null })
  templateId?: string | null;

  @Prop({ type: Number, default: null })
  templateVersion?: number | null;

  @Prop({ type: String, default: null, index: true })
  pickupId?: string | null;

  @Prop({ type: String, default: null, index: true })
  instructionId?: string | null;

  @Prop({ type: String, default: null })
  operationId?: string | null;

  @Prop({ type: String, default: null })
  divisionId?: string | null;

  @Prop({ type: String, default: null })
  providerId?: string | null;

  @Prop({ type: String, enum: ['SANDBOX', 'PRODUCTION'], default: 'SANDBOX' })
  environment!: 'SANDBOX' | 'PRODUCTION';

  @Prop({ type: String, required: true, default: 'QUEUED' })
  deliveryState!: NotificationDeliveryState;

  @Prop({ default: 0 })
  attemptCount!: number;

  @Prop({ default: 3 })
  maxAttempts!: number;

  @Prop({ type: String, default: null })
  providerMessageRef?: string | null;

  @Prop({ type: Date, default: null })
  lastAttemptAt?: Date | null;

  @Prop({ type: Date, default: null })
  nextRetryAt?: Date | null;

  @Prop({ type: Date, default: null })
  deliveredAt?: Date | null;

  @Prop({ type: String, default: null })
  failureCategory?: DeliveryFailureCategory | null;

  @Prop({ type: Date, default: null })
  expiresAt?: Date | null;

  @Prop({ type: String, default: null })
  claimOwner?: string | null;

  @Prop({ default: 0 })
  claimVersion!: number;

  @Prop({ type: Date, default: null })
  claimExpiresAt?: Date | null;

  @Prop({ type: String, default: null })
  suppressedReason?: string | null;

  @Prop({ type: String, default: null })
  safeSummaryText?: string | null;

  @Prop({ type: MongooseSchema.Types.Mixed, default: {} })
  safeMetadata!: Record<string, string | number | boolean | null>;
}

export const PaymentNotificationDeliverySchema = SchemaFactory.createForClass(PaymentNotificationDelivery);
PaymentNotificationDeliverySchema.index({ recipientUserId: 1, createdAt: -1 });
PaymentNotificationDeliverySchema.index({ deliveryState: 1, nextRetryAt: 1 });
