import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';

export type FinancialSecurityPolicyDocument = HydratedDocument<FinancialSecurityPolicy>;
export type FinancialRiskDecisionRecordDocument = HydratedDocument<FinancialRiskDecisionRecord>;
export type SecurityOperationalAlertDocument = HydratedDocument<SecurityOperationalAlert>;
export type FinancialExposureBucketDocument = HydratedDocument<FinancialExposureBucket>;
export type FinancialExposureReservationDocument = HydratedDocument<FinancialExposureReservation>;
export type SecurityAuditRecordDocument = HydratedDocument<SecurityAuditRecord>;

export type SecurityPolicyScopeType = 'COMPANY' | 'DIVISION' | 'EMPLOYEE' | 'PROVIDER' | 'FUNDING_CONTEXT' | 'METHOD';
export type SecurityPolicyStatus =
  | 'DRAFT'
  | 'PENDING_APPROVAL'
  | 'APPROVED'
  | 'ACTIVE'
  | 'REJECTED'
  | 'SUSPENDED'
  | 'REVOKED'
  | 'SUPERSEDED';

export type RiskDecisionOutcome =
  | 'ALLOW'
  | 'ALLOW_WITH_MONITORING'
  | 'REVIEW_REQUIRED'
  | 'TEMPORARILY_BLOCKED'
  | 'SUSPENDED'
  | 'REJECTED';

export type RiskInvestigationStatus =
  | 'NONE'
  | 'OPEN'
  | 'ASSIGNED'
  | 'ESCALATED'
  | 'RELEASED'
  | 'REJECTED'
  | 'CLOSED';

export type ExposureReservationStatus =
  | 'RESERVED'
  | 'COMMITTED'
  | 'SUBMITTED'
  | 'UNKNOWN_OUTCOME'
  | 'CONFIRMED'
  | 'DEFINITIVELY_FAILED_RELEASED'
  | 'REVERSED'
  | 'RETURNED_FUNDS_RELEASED';

@Schema({ timestamps: true })
export class FinancialSecurityPolicy {
  @Prop({ required: true, trim: true })
  policyKey!: string;

  @Prop({ required: true, min: 1 })
  policyVersion!: number;

  @Prop({ type: String, required: true })
  scopeType!: SecurityPolicyScopeType;

  @Prop({ required: true, trim: true })
  scopeKey!: string;

  @Prop({ type: String, required: true, enum: ['SANDBOX', 'PRODUCTION'], default: 'SANDBOX' })
  environment!: 'SANDBOX' | 'PRODUCTION';

  @Prop({ type: String, required: true, default: 'PENDING_APPROVAL' })
  status!: SecurityPolicyStatus;

  @Prop({ required: true, min: 1 })
  maxSinglePayoutPaise!: number;

  @Prop({ required: true, min: 1 })
  maxEmployeeDailyCommittedPaise!: number;

  @Prop({ required: true, min: 1 })
  maxDivisionExposurePaise!: number;

  @Prop({ required: true, min: 1 })
  maxCompanyExposurePaise!: number;

  @Prop({ required: true, min: 0 })
  maxUnknownExposurePaise!: number;

  @Prop({ type: Number, default: null })
  maxProviderExposurePaise?: number | null;

  @Prop({ type: Number, default: null })
  maxFundingContextExposurePaise?: number | null;

  @Prop({ type: Number, default: null })
  maxMethodExposurePaise?: number | null;

  @Prop({ type: Number, default: null })
  maxCustomerOutstandingPaise?: number | null;

  @Prop({ default: 3 })
  maxBeneficiaryChangesPerDay!: number;

  @Prop({ default: 5 })
  maxOtpFailuresPerPickup!: number;

  @Prop({ default: 5 })
  maxBeneficiariesVerifiedPerDay!: number;

  @Prop({ default: 5 })
  maxAuthorizationRequestsPerPickup!: number;

  @Prop({ default: 3 })
  maxRepaymentRequestsPerDay!: number;

  @Prop({ default: 900 })
  sensitiveActionMaxAgeSeconds!: number;

  @Prop({ required: true })
  proposedBy!: string;

  @Prop({ type: String, default: null })
  approvedBy?: string | null;

  @Prop({ type: String, default: null })
  rejectedBy?: string | null;

  @Prop({ type: String, default: null })
  suspendedBy?: string | null;

  @Prop({ type: Date, default: null })
  approvedAt?: Date | null;

  @Prop({ type: Date, default: null })
  suspendedAt?: Date | null;

  @Prop({ type: Date, default: null })
  supersededAt?: Date | null;

  @Prop({ type: Date, default: () => new Date() })
  effectiveFrom!: Date;

  @Prop({ type: Date, default: null })
  expiresAt?: Date | null;

  @Prop({ required: true })
  proposalHash!: string;

  @Prop({ required: true })
  reason!: string;
}

export const FinancialSecurityPolicySchema = SchemaFactory.createForClass(FinancialSecurityPolicy);
FinancialSecurityPolicySchema.index({ policyKey: 1, policyVersion: -1 }, { unique: true });

@Schema({ timestamps: true })
export class FinancialRiskDecisionRecord {
  @Prop({ required: true })
  entityType!: 'PICKUP' | 'BENEFICIARY' | 'INSTRUCTION' | 'EMPLOYEE' | 'CUSTOMER';

  @Prop({ required: true, index: true })
  entityId!: string;

  @Prop({ type: String, default: null, index: true })
  pickupId?: string | null;

  @Prop({ type: String, default: null })
  instructionId?: string | null;

  @Prop({ type: String, default: null })
  customerId?: string | null;

  @Prop({ type: String, default: null })
  employeeProfileId?: string | null;

  @Prop({ type: String, default: null })
  beneficiaryId?: string | null;

  @Prop({ required: true })
  divisionId!: string;

  @Prop({ required: true })
  policyVersion!: number;

  @Prop({ type: String, required: true })
  decision!: RiskDecisionOutcome;

  @Prop({ type: [String], default: [] })
  reasonCodes!: string[];

  @Prop({ type: [String], default: [] })
  evidenceReferences!: string[];

  @Prop({ type: String, default: 'NONE' })
  investigationStatus!: RiskInvestigationStatus;

  @Prop({ type: String, default: null })
  assignedInvestigatorId?: string | null;

  @Prop({ type: String, default: null })
  reviewedBy?: string | null;

  @Prop({ type: Date, default: null })
  reviewedAt?: Date | null;

  @Prop({ type: String, default: null })
  resolutionNotes?: string | null;

  @Prop({ type: Date, default: null })
  escalatedAt?: Date | null;

  @Prop({ type: Date, default: null })
  expiresAt?: Date | null;
}

export const FinancialRiskDecisionRecordSchema = SchemaFactory.createForClass(FinancialRiskDecisionRecord);

@Schema({ timestamps: true })
export class SecurityOperationalAlert {
  @Prop({ required: true, unique: true })
  alertKey!: string;

  @Prop({ required: true })
  category!: string;

  @Prop({ type: String, required: true, enum: ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'] })
  severity!: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';

  @Prop({ required: true })
  divisionId!: string;

  @Prop({ type: String, required: true, enum: ['OPEN', 'ACKNOWLEDGED', 'RESOLVED'], default: 'OPEN' })
  status!: 'OPEN' | 'ACKNOWLEDGED' | 'RESOLVED';

  @Prop({ default: 1 })
  occurrenceCount!: number;

  @Prop({ type: Date, default: () => new Date() })
  lastOccurredAt!: Date;

  @Prop({ required: true })
  safeSummary!: string;

  @Prop({ type: String, default: null })
  acknowledgedBy?: string | null;

  @Prop({ type: Date, default: null })
  acknowledgedAt?: Date | null;
}

export const SecurityOperationalAlertSchema = SchemaFactory.createForClass(SecurityOperationalAlert);

/** Atomic exposure bucket enforced conditionally via findOneAndUpdate ($expr / transactional guard). */
@Schema({ collection: 'financialexposurebuckets', timestamps: true })
export class FinancialExposureBucket {
  @Prop({ required: true, unique: true })
  bucketKey!: string;

  @Prop({ required: true })
  scopeType!: string;

  @Prop({ type: Number, required: true, default: 0, min: 0 })
  reservedPaise!: number;

  @Prop({ type: Number, required: true, default: 0, min: 0 })
  confirmedPaise!: number;

  @Prop({ type: Number, required: true, default: 0, min: 0 })
  unknownOutcomePaise!: number;

  @Prop({ type: Number, required: true, default: 0, min: 0 })
  activeRepaymentPaise!: number;

  @Prop({ type: Number, required: true, default: 0, min: 0 })
  reversedPendingReturnPaise!: number;

  @Prop({ type: Number, required: true, default: 0, min: 0 })
  returnedFundsPaise!: number;
}

export const FinancialExposureBucketSchema = SchemaFactory.createForClass(FinancialExposureBucket);

/** Per-obligation exposure reservation preventing double counting across lifecycle stages. */
@Schema({ collection: 'financialexposurereservations', timestamps: true })
export class FinancialExposureReservation {
  @Prop({ required: true, unique: true })
  reservationKey!: string;

  @Prop({ type: String, default: null, index: true })
  pickupId?: string | null;

  @Prop({ type: String, default: null, index: true })
  instructionId?: string | null;

  @Prop({ required: true, index: true })
  divisionId!: string;

  @Prop({ type: String, default: null })
  employeeProfileId?: string | null;

  @Prop({ type: String, default: null })
  customerId?: string | null;

  @Prop({ type: String, default: null })
  providerId?: string | null;

  @Prop({ type: String, default: null })
  fundingContextId?: string | null;

  @Prop({ type: String, default: null })
  method?: string | null;

  @Prop({ type: Number, required: true, min: 1 })
  amountPaise!: number;

  @Prop({ type: String, required: true, default: 'RESERVED' })
  status!: ExposureReservationStatus;

  @Prop({ type: Number, required: true })
  policyVersion!: number;

  @Prop({ type: [String], default: [] })
  bucketKeys!: string[];
}

export const FinancialExposureReservationSchema = SchemaFactory.createForClass(FinancialExposureReservation);
FinancialExposureReservationSchema.index({ divisionId: 1, status: 1 });

/** Append-only financial security audit log (never stores raw OTPs, full bank numbers, or secrets). */
@Schema({ collection: 'securityauditrecords', timestamps: { createdAt: true, updatedAt: false } })
export class SecurityAuditRecord {
  @Prop({ required: true, unique: true })
  correlationKey!: string;

  @Prop({ required: true })
  actorId!: string;

  @Prop({ required: true })
  actorRole!: string;

  @Prop({ required: true })
  action!: string;

  @Prop({ required: true })
  resourceType!: string;

  @Prop({ required: true })
  resourceId!: string;

  @Prop({ required: true, default: 'GLOBAL' })
  divisionId!: string;

  @Prop({ type: String, default: null })
  priorStateSummary?: string | null;

  @Prop({ type: String, default: null })
  resultingStateSummary?: string | null;

  @Prop({ type: Number, default: null })
  policyVersion?: number | null;

  @Prop({ required: true })
  reason!: string;

  @Prop({ type: String, default: null })
  evidenceReference?: string | null;

  @Prop({ type: Date, default: () => new Date() })
  occurredAt!: Date;
}

export const SecurityAuditRecordSchema = SchemaFactory.createForClass(SecurityAuditRecord);
SecurityAuditRecordSchema.index({ resourceType: 1, resourceId: 1, occurredAt: -1 });
