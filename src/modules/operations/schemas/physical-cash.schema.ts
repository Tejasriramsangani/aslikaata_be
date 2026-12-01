import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema } from 'mongoose';

export type PhysicalCashPolicyDocument = HydratedDocument<PhysicalCashPolicy>;
export type PhysicalCashMovementDocument = HydratedDocument<PhysicalCashMovement>;
export type CashIssuanceRequestDocument = HydratedDocument<CashIssuanceRequest>;
export type PickupCashReservationDocument = HydratedDocument<PickupCashReservation>;
export type CashHandoverDocument = HydratedDocument<CashHandover>;
export type EmployeeCashCountDocument = HydratedDocument<EmployeeCashCount>;
export type PhysicalCashControlDocument = HydratedDocument<PhysicalCashControl>;
export type CashReturnDocument = HydratedDocument<CashReturn>;

/** Transaction write fence; intentionally contains no fabricated balance. */
@Schema({ collection: 'physicalcashcontrols', timestamps: true, optimisticConcurrency: true })
export class PhysicalCashControl {
  @Prop({ type: String, required: true, unique: true }) scopeKey: string;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'Division', default: null }) divisionId?: string | null;
  @Prop({ type: Number, required: true, default: 0 }) lockVersion: number;
  @Prop({ type: Boolean, default: false }) cashSuspended?: boolean;
  @Prop({ type: String, default: null, maxlength: 500 }) cashSuspensionReason?: string | null;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', default: null }) cashSuspendedBy?: string | null;
  @Prop({ type: Date, default: null }) cashSuspendedAt?: Date | null;
}
export const PhysicalCashControlSchema = SchemaFactory.createForClass(PhysicalCashControl);

@Schema({ collection: 'physicalcashreturns', timestamps: true, optimisticConcurrency: true })
export class CashReturn {
  @Prop({ type: String, required: true, unique: true, immutable: true }) idempotencyKey: string;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'EmployeeProfile', required: true, immutable: true }) employeeProfileId: string;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'Division', required: true, immutable: true }) divisionId: string;
  @Prop({ type: Number, required: true, min: 1, immutable: true }) amountPaise: number;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', required: true, immutable: true }) requestedBy: string;
  @Prop({ type: Date, required: true, immutable: true, default: Date.now }) requestedAt: Date;
  @Prop({ type: Number, required: true, immutable: true, min: 1 }) policyRevision: number;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', default: null }) approvedBy?: string | null;
  @Prop({ type: Date, default: null }) approvedAt?: Date | null;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', default: null }) decidedBy?: string | null;
  @Prop({ type: Date, default: null }) decidedAt?: Date | null;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', default: null }) receivingCustodianId?: string | null;
  @Prop({ type: String, required: true, enum: ['REQUESTED', 'APPROVED', 'HANDOVER_PENDING', 'COMPLETED', 'DISPUTED', 'CANCELLED'] }) status: string;
  @Prop({ type: String, required: true, maxlength: 300, immutable: true }) reason: string;
  @Prop({ type: String, default: null, maxlength: 500 }) decisionReason?: string | null;
  @Prop({ type: String, default: null, maxlength: 500 }) cancellationReason?: string | null;
  @Prop({ type: String, default: null }) evidenceReference?: string | null;
  @Prop({ type: Date, default: null }) handedOverAt?: Date | null;
  @Prop({ type: Date, default: null }) receivedAt?: Date | null;
  @Prop({ type: Date, default: null }) cancelledAt?: Date | null;
  @Prop({ type: Date, default: null }) disputedAt?: Date | null;
  @Prop({ type: Number, default: null, min: 1 }) disputedReceivedPaise?: number | null;
  @Prop({ type: String, default: null }) employeeMovementId?: string | null;
  @Prop({ type: String, default: null }) companyMovementId?: string | null;
  @Prop({ type: String, default: null }) firstJournalId?: string | null;
  @Prop({ type: String, default: null }) finalJournalId?: string | null;
}
export const CashReturnSchema = SchemaFactory.createForClass(CashReturn);
CashReturnSchema.index({ employeeProfileId: 1, status: 1 });
CashReturnSchema.index({ divisionId: 1, status: 1, createdAt: -1 });

@Schema({ collection: 'physicalcashpolicies', timestamps: true, optimisticConcurrency: true })
export class PhysicalCashPolicy {
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'Division', required: true, immutable: true }) divisionId: string;
  @Prop({ type: Number, required: true, min: 1 }) revision: number;
  @Prop({ type: Number, required: true, min: 1 }) companyExposureLimitPaise: number;
  @Prop({ type: Number, required: true, min: 1 }) locationExposureLimitPaise: number;
  @Prop({ type: Number, required: true, min: 1 }) employeeCustodyLimitPaise: number;
  @Prop({ type: Number, required: true, min: 1 }) employeeDailySpendLimitPaise: number;
  @Prop({ type: Number, required: true, min: 1 }) perPickupLimitPaise: number;
  @Prop({ type: Number, required: true, min: 1 }) customerDailyLimitPaise: number;
  @Prop({ type: Number, required: true, min: 1 }) approvalThresholdPaise: number;
  @Prop({ type: Number, required: true, min: 1 }) maxUnresolvedExposurePaise: number;
  @Prop({ type: Boolean, default: false }) reconciliationRequired?: boolean;
  @Prop({ type: Number, default: null, min: 0 }) countDeadlineHours?: number | null;
  @Prop({ type: Boolean, default: false }) restrictJourneyOnOverdue?: boolean;
  @Prop({ type: Boolean, default: false }) restrictCashOnDiscrepancy?: boolean;
  @Prop({ type: Number, default: null, min: 0 }) reviewDeadlineHours?: number | null;
  @Prop({ type: Boolean, default: null }) overnightCustodyAllowed?: boolean | null;
  @Prop({ type: Number, default: null, min: 0 }) maxOvernightCustodyPaise?: number | null;
  @Prop({ type: Number, default: null, min: 0 }) maxUnresolvedDiscrepancyPaise?: number | null;
  @Prop({ type: Boolean, default: false }) restrictJourneyOnOvernight?: boolean;
  @Prop({ type: Date, required: true }) effectiveAt: Date;
  @Prop({ type: Boolean, required: true, default: false }) active: boolean;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', required: true }) updatedBy: string;
  @Prop({ type: String, required: true, maxlength: 500 }) reason: string;
}
export const PhysicalCashPolicySchema = SchemaFactory.createForClass(PhysicalCashPolicy);
PhysicalCashPolicySchema.index({ divisionId: 1, revision: 1 }, { unique: true });
PhysicalCashPolicySchema.index({ divisionId: 1, active: 1, effectiveAt: -1 });

@Schema({ collection: 'physicalcashmovements', timestamps: { createdAt: true, updatedAt: false }, strict: 'throw' })
export class PhysicalCashMovement {
  @Prop({ type: String, required: true, unique: true, immutable: true }) idempotencyKey: string;
  @Prop({ type: String, required: true, immutable: true, enum: ['OPENING_CUSTODY', 'CASH_RECEIPT', 'ISSUANCE', 'TOP_UP', 'CUSTOMER_CASH_PAYMENT', 'CASH_RETURN', 'APPROVED_ADJUSTMENT', 'REVERSAL'] }) type: string;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'EmployeeProfile', default: null, immutable: true }) employeeProfileId?: string | null;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'Division', required: true, immutable: true }) divisionId: string;
  @Prop({ type: String, required: true, immutable: true }) businessDate: string;
  @Prop({ type: Number, required: true, min: 1, immutable: true }) amountPaise: number;
  @Prop({ type: String, required: true, immutable: true, enum: ['COMPANY', 'EMPLOYEE', 'IN_TRANSIT', 'RECONCILIATION_VARIANCE'] }) fromCustody: string;
  @Prop({ type: String, required: true, immutable: true, enum: ['COMPANY', 'EMPLOYEE', 'IN_TRANSIT', 'CUSTOMER', 'RECONCILIATION_VARIANCE'] }) toCustody: string;
  @Prop({ type: String, required: true, immutable: true }) sourceType: string;
  @Prop({ type: String, required: true, immutable: true }) sourceId: string;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'Pickup', default: null, immutable: true }) pickupId?: string | null;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', default: null, immutable: true }) customerId?: string | null;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', required: true, immutable: true }) actorId: string;
  @Prop({ type: String, required: true, immutable: true }) actorRole: string;
  @Prop({ type: String, default: null, immutable: true }) reason?: string | null;
  @Prop({ type: String, default: null, immutable: true }) journalId?: string | null;
  @Prop({ type: Date, required: true, immutable: true }) occurredAt: Date;
}
export const PhysicalCashMovementSchema = SchemaFactory.createForClass(PhysicalCashMovement);
PhysicalCashMovementSchema.index({ divisionId: 1, employeeProfileId: 1, businessDate: 1 });
PhysicalCashMovementSchema.index({ sourceType: 1, sourceId: 1, type: 1 }, { unique: true });

@Schema({ collection: 'cashissuancerequests', timestamps: true, optimisticConcurrency: true })
export class CashIssuanceRequest {
  @Prop({ type: String, required: true, unique: true, immutable: true }) idempotencyKey: string;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'EmployeeProfile', required: true, immutable: true }) employeeProfileId: string;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'Division', required: true, immutable: true }) divisionId: string;
  @Prop({ type: Number, required: true, min: 1, immutable: true }) requestedPaise: number;
  @Prop({ type: Number, default: null, min: 1 }) approvedPaise?: number | null;
  @Prop({ type: String, required: true, enum: ['INITIAL', 'TOP_UP'] }) purpose: string;
  @Prop({ type: String, required: true, maxlength: 300 }) requestReason: string;
  @Prop({ type: String, required: true, default: 'REQUESTED', enum: ['REQUESTED', 'APPROVED', 'REJECTED', 'ISSUED_PENDING_ACK', 'ACKNOWLEDGED', 'DISPUTED', 'CANCELLED'] }) status: string;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', required: true, immutable: true }) requestedBy: string;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', default: null }) decidedBy?: string | null;
  @Prop({ type: Date, default: null }) decidedAt?: Date | null;
  @Prop({ type: String, default: null }) decisionReason?: string | null;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', default: null }) issuerId?: string | null;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', default: null }) acknowledgedBy?: string | null;
  @Prop({ type: Date, default: null }) issuedAt?: Date | null;
  @Prop({ type: Date, default: null }) acknowledgedAt?: Date | null;
  @Prop({ type: String, default: null }) evidenceReference?: string | null;
  @Prop({ type: String, default: null }) movementId?: string | null;
  @Prop({ type: Number, required: true }) policyRevision: number;
}
export const CashIssuanceRequestSchema = SchemaFactory.createForClass(CashIssuanceRequest);
CashIssuanceRequestSchema.index({ divisionId: 1, status: 1, createdAt: -1 });
CashIssuanceRequestSchema.index({ employeeProfileId: 1, createdAt: -1 });

@Schema({ collection: 'pickupcashreservations', timestamps: true, optimisticConcurrency: true })
export class PickupCashReservation {
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'Pickup', required: true, immutable: true }) pickupId: string;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', required: true, immutable: true }) customerId: string;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'EmployeeProfile', required: true, immutable: true }) employeeProfileId: string;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'Division', required: true, immutable: true }) divisionId: string;
  @Prop({ type: Number, required: true, immutable: true }) assignmentRevision: number;
  @Prop({ type: Number, required: true, immutable: true, default: 0 }) summaryVersion: number;
  @Prop({ type: String, required: true, immutable: true, enum: ['CASH'], default: 'CASH' }) paymentMethod: 'CASH';
  @Prop({ type: Number, required: true, immutable: true }) policyRevision: number;
  @Prop({ type: String, required: true, immutable: true }) summaryHash: string;
  @Prop({ type: String, required: true, immutable: true, match: /^\d{4}-\d{2}-\d{2}$/ }) businessDate: string;
  @Prop({ type: Number, required: true, min: 1, immutable: true }) amountPaise: number;
  @Prop({ type: String, required: true, enum: ['PENDING_ESTIMATE', 'ACTIVE', 'HANDOVER_PENDING', 'CONSUMED', 'RELEASED', 'DISPUTED'] }) status: string;
  @Prop({ type: Boolean, required: true, default: false }) active: boolean;
  @Prop({ type: String, required: true, unique: true }) idempotencyKey: string;
  @Prop({ type: Date, default: null }) consumedAt?: Date | null;
  @Prop({ type: Date, default: null }) releasedAt?: Date | null;
  @Prop({ type: String, default: null, maxlength: 300 }) releaseReason?: string | null;
}
export const PickupCashReservationSchema = SchemaFactory.createForClass(PickupCashReservation);
PickupCashReservationSchema.index({ pickupId: 1, status: 1 });
PickupCashReservationSchema.index({ employeeProfileId: 1, status: 1 });
PickupCashReservationSchema.index({ pickupId: 1 }, { unique: true, partialFilterExpression: { active: true } });
PickupCashReservationSchema.index({ customerId: 1, businessDate: 1, status: 1 });

@Schema({ collection: 'cashhandovers', timestamps: true, optimisticConcurrency: true })
export class CashHandover {
  @Prop({ type: String, required: true, unique: true, immutable: true }) idempotencyKey: string;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'Pickup', required: true, immutable: true }) pickupId: string;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'EmployeeProfile', required: true, immutable: true }) employeeProfileId: string;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', required: true, immutable: true }) customerId: string;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'Division', required: true, immutable: true }) divisionId: string;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'PickupCashReservation', required: true, immutable: true }) reservationId: string;
  @Prop({ type: String, required: true, immutable: true }) summaryHash: string;
  @Prop({ type: Number, required: true, immutable: true, default: 0 }) summaryVersion: number;
  @Prop({ type: Number, required: true, min: 1, immutable: true }) amountPaise: number;
  @Prop({ type: Number, required: true, immutable: true }) assignmentRevision: number;
  @Prop({ type: Number, required: true, immutable: true }) policyRevision: number;
  @Prop({ type: String, required: true, immutable: true, enum: ['CASH'], default: 'CASH' }) paymentMethod: 'CASH';
  @Prop({ type: String, required: true, enum: ['INTENDED', 'AUTHORIZED', 'OUTCOME_UNCERTAIN', 'HANDED_OVER', 'ACKNOWLEDGMENT_PENDING', 'ACKNOWLEDGED', 'DISPUTED', 'RECONCILIATION_REQUIRED'] }) status: string;
  @Prop({ type: Date, default: null }) instructionIssuedAt?: Date | null;
  @Prop({ type: Date, default: null }) handedOverAt?: Date | null;
  @Prop({ type: Number, default: null, min: 1 }) employeeReportedAmountPaise?: number | null;
  @Prop({ type: Date, default: null }) deliveryConfirmedAt?: Date | null;
  @Prop({ type: Date, default: null }) customerAcknowledgedAt?: Date | null;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', default: null }) employeeActorId?: string | null;
  @Prop({ type: String, default: null }) otpChallengeId?: string | null;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'Settlement', default: null }) settlementId?: string | null;
  @Prop({ type: String, default: null }) journalId?: string | null;
}
export const CashHandoverSchema = SchemaFactory.createForClass(CashHandover);
CashHandoverSchema.index({ pickupId: 1 }, { unique: true });
CashHandoverSchema.index({ employeeProfileId: 1, status: 1 });

@Schema({ collection: 'employeecashcounts', timestamps: true, optimisticConcurrency: true })
export class EmployeeCashCount {
  @Prop({ type: String, required: true, unique: true }) idempotencyKey: string;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'EmployeeProfile', required: true, immutable: true }) employeeProfileId: string;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'Division', required: true, immutable: true }) divisionId: string;
  @Prop({ type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ }) businessDate: string;
  @Prop({ type: Number, required: true, min: 0, immutable: true }) expectedClosingPaise: number;
  @Prop({ type: Number, required: true, min: 0, immutable: true }) countedClosingPaise: number;
  @Prop({ type: Number, required: true, immutable: true }) differencePaise: number;
  @Prop({ type: String, required: true, enum: ['SUBMITTED', 'MATCHED', 'SHORTAGE', 'EXCESS', 'DISPUTED', 'RECONCILIATION_REQUIRED', 'APPROVED', 'CLOSED'] }) status: string;
  @Prop({ type: String, required: true, maxlength: 500 }) employeeExplanation: string;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', default: null }) reviewedBy?: string | null;
  @Prop({ type: String, default: null }) reviewerNotes?: string | null;
}
export const EmployeeCashCountSchema = SchemaFactory.createForClass(EmployeeCashCount);
EmployeeCashCountSchema.index({ employeeProfileId: 1, businessDate: 1 }, { unique: true });

