import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema } from 'mongoose';

export type CashReconciliationDocument = HydratedDocument<CashReconciliation>;
export type CashReconciliationStatus = 'SUBMITTED' | 'MATCHED' | 'SHORTAGE' | 'EXCESS' | 'STALE' | 'INVESTIGATING' | 'RECONCILIATION_REQUIRED' | 'RECOUNT_REQUESTED' | 'FINANCIALLY_CORRECTED' | 'APPROVED' | 'CLOSED';

/** Each count/recount is a new record. The existing one-count-per-day legacy collection is untouched. */
@Schema({ collection: 'cashreconciliations', timestamps: true, optimisticConcurrency: true })
export class CashReconciliation {
  @Prop({ type: String, required: true, immutable: true, unique: true }) idempotencyKey: string;
  @Prop({ type: String, required: true, immutable: true }) scopeKey: string;
  @Prop({ type: String, required: true, enum: ['EMPLOYEE', 'COMPANY'], immutable: true }) custody: 'EMPLOYEE' | 'COMPANY';
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'Division', required: true, immutable: true }) divisionId: string;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'EmployeeProfile', default: null, immutable: true }) employeeProfileId?: string | null;
  @Prop({ type: String, required: true, immutable: true, match: /^\d{4}-\d{2}-\d{2}$/ }) businessDate: string;
  @Prop({ type: Number, required: true, min: 1, immutable: true }) revision: number;
  @Prop({ type: String, required: true, immutable: true }) statementHash: string;
  @Prop({ type: Date, required: true, immutable: true }) countedAt: Date;
  @Prop({ type: Number, required: true, min: 0, immutable: true }) expectedPaise: number;
  @Prop({ type: Number, required: true, min: 0, immutable: true }) countedPaise: number;
  @Prop({ type: Number, required: true, immutable: true }) differencePaise: number;
  @Prop({ type: String, required: true, immutable: true, maxlength: 500 }) employeeExplanation: string;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', required: true, immutable: true }) submittedBy: string;
  @Prop({ type: String, required: true, enum: ['SUBMITTED', 'MATCHED', 'SHORTAGE', 'EXCESS', 'STALE', 'INVESTIGATING', 'RECONCILIATION_REQUIRED', 'RECOUNT_REQUESTED', 'FINANCIALLY_CORRECTED', 'APPROVED', 'CLOSED'] }) status: CashReconciliationStatus;
  @Prop({ type: [String], default: [], immutable: true }) blockerCodes: string[];
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', default: null }) reviewedBy?: string | null;
  @Prop({ type: Date, default: null }) reviewedAt?: Date | null;
  @Prop({ type: String, default: null, maxlength: 500 }) reviewReason?: string | null;
  @Prop({ type: Date, default: null }) closedAt?: Date | null;
}
export const CashReconciliationSchema = SchemaFactory.createForClass(CashReconciliation);
CashReconciliationSchema.index({ scopeKey: 1, revision: 1 }, { unique: true });
CashReconciliationSchema.index({ divisionId: 1, businessDate: -1, status: 1 });
