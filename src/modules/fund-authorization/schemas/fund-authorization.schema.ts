import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema } from 'mongoose';

export type FundPolicyDocument = HydratedDocument<FundPolicy>;
export type FundReservationDocument = HydratedDocument<FundReservation>;
export type FundApprovalDocument = HydratedDocument<FundApproval>;
export type FundEventDocument = HydratedDocument<FundEvent>;

@Schema({ collection: 'fundauthorizationpolicies', timestamps: true, optimisticConcurrency: true })
export class FundPolicy {
  @Prop({ type: String, required: true, unique: true }) key: string;
  @Prop({ type: String, required: true, enum: ['COMPANY', 'EMPLOYEE'] }) scope: 'COMPANY' | 'EMPLOYEE';
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'EmployeeProfile', default: null }) employeeProfileId?: string | null;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'Division', default: null }) divisionId?: string | null;
  @Prop({ type: Number, required: true, min: 1 }) dailyLimitPaise: number;
  @Prop({ type: Number, required: true, min: 1 }) perPickupLimitPaise: number;
  @Prop({ type: Number, required: true, min: 0, default: 0 }) provisionalAmountPaise: number;
  @Prop({ type: Date, required: true }) effectiveAt: Date;
  @Prop({ type: Boolean, required: true, default: true }) active: boolean;
  @Prop({ type: Boolean, required: true, default: false }) suspended: boolean;
  @Prop({ type: Number, required: true, default: 1 }) revision: number;
  /** Every exposure-changing transaction writes this field to serialize company-wide checks. */
  @Prop({ type: Number, required: true, default: 0 }) lockVersion: number;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', required: true }) updatedBy: string;
  @Prop({ type: String, default: null }) reason?: string | null;
}
export const FundPolicySchema = SchemaFactory.createForClass(FundPolicy);
FundPolicySchema.index({ scope: 1, divisionId: 1 });

export type FundReservationState = 'ESTIMATE_REQUIRED' | 'RESERVED' | 'APPROVAL_PENDING' | 'COMMITTED' | 'UTILIZED' | 'RELEASED' | 'CANCELLED' | 'RECONCILIATION_REQUIRED';

@Schema({ collection: 'fundauthorizationreservations', timestamps: true, optimisticConcurrency: true })
export class FundReservation {
  @Prop({ type: String, required: true, unique: true }) assignmentKey: string;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'Pickup', required: true, index: true }) pickupId: string;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'EmployeeProfile', required: true, index: true }) employeeProfileId: string;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'Division', required: true, index: true }) divisionId: string;
  @Prop({ type: Date, required: true }) assignedAt: Date;
  @Prop({ type: Number, required: true }) employeePolicyRevision: number;
  @Prop({ type: Number, required: true }) companyPolicyRevision: number;
  @Prop({ type: Number, default: null }) estimatedAmountPaise?: number | null;
  @Prop({ type: Number, required: true, default: 0 }) reservedPaise: number;
  @Prop({ type: Number, required: true, default: 0 }) committedPaise: number;
  @Prop({ type: Number, required: true, default: 0 }) utilizedPaise: number;
  @Prop({ type: Date, default: null }) committedAt?: Date | null;
  @Prop({ type: Date, default: null }) utilizedAt?: Date | null;
  @Prop({ type: Number, default: null }) finalAmountPaise?: number | null;
  @Prop({ type: String, default: null }) summaryHash?: string | null;
  @Prop({ type: String, required: true }) state: FundReservationState;
  @Prop({ type: Boolean, required: true, default: true }) active: boolean;
  @Prop({ type: String, default: null }) approvalId?: string | null;
  @Prop({ type: Date, default: null }) releasedAt?: Date | null;
  @Prop({ type: String, default: null }) releaseReason?: string | null;
}
export const FundReservationSchema = SchemaFactory.createForClass(FundReservation);
FundReservationSchema.index({ pickupId: 1 }, { unique: true, partialFilterExpression: { active: true } });
FundReservationSchema.index({ employeeProfileId: 1, active: 1 });
FundReservationSchema.index({ divisionId: 1, active: 1 });

@Schema({ collection: 'fundauthorizationapprovals', timestamps: true, optimisticConcurrency: true })
export class FundApproval {
  @Prop({ type: String, required: true, unique: true }) requestKey: string;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'FundReservation', required: true }) reservationId: string;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'Pickup', required: true }) pickupId: string;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'EmployeeProfile', required: true }) employeeProfileId: string;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'Division', required: true }) divisionId: string;
  @Prop({ type: String, required: true }) summaryHash: string;
  @Prop({ type: Date, required: true }) assignedAt: Date;
  @Prop({ type: Number, required: true }) employeePolicyRevision: number;
  @Prop({ type: Number, required: true }) companyPolicyRevision: number;
  @Prop({ type: Number, required: true }) finalAmountPaise: number;
  @Prop({ type: Number, required: true }) reservedBeforePaise: number;
  @Prop({ type: Number, required: true }) requestedAdditionalPaise: number;
  @Prop({ type: String, required: true, enum: ['PENDING', 'APPROVED', 'REJECTED', 'STALE'] }) state: 'PENDING' | 'APPROVED' | 'REJECTED' | 'STALE';
  @Prop({ type: String, required: true }) reason: string;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', required: true }) requestedBy: string;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', default: null }) decidedBy?: string | null;
  @Prop({ type: String, default: null }) decisionReason?: string | null;
  @Prop({ type: Date, default: null }) decidedAt?: Date | null;
  @Prop({ type: Date, required: true }) expiresAt: Date;
}
export const FundApprovalSchema = SchemaFactory.createForClass(FundApproval);
FundApprovalSchema.index({ divisionId: 1, state: 1, createdAt: -1 });

@Schema({ collection: 'fundauthorizationevents', timestamps: { createdAt: true, updatedAt: false } })
export class FundEvent {
  @Prop({ type: String, required: true, unique: true }) correlationKey: string;
  @Prop({ type: String, required: true }) action: string;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', required: true }) actorId: string;
  @Prop({ type: String, required: true }) actorRole: string;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'EmployeeProfile', default: null }) employeeProfileId?: string | null;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'Pickup', default: null }) pickupId?: string | null;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'Division', default: null }) divisionId?: string | null;
  @Prop({ type: String, default: null }) previousState?: string | null;
  @Prop({ type: String, default: null }) newState?: string | null;
  @Prop({ type: Number, default: null }) previousAmountPaise?: number | null;
  @Prop({ type: Number, default: null }) newAmountPaise?: number | null;
  @Prop({ type: String, required: true }) reason: string;
  @Prop({ type: MongooseSchema.Types.Mixed, default: {} }) metadata?: Record<string, unknown>;
  createdAt?: Date;
}
export const FundEventSchema = SchemaFactory.createForClass(FundEvent);
FundEventSchema.index({ pickupId: 1, createdAt: -1 });
FundEventSchema.index({ employeeProfileId: 1, createdAt: -1 });
