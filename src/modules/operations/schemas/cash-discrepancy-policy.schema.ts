import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema } from 'mongoose';

export type CashDiscrepancyPolicyDocument = HydratedDocument<CashDiscrepancyPolicy>;
export type CashCorrectionDocument = HydratedDocument<CashCorrection>;
export const DISCREPANCY_KINDS = ['EMPLOYEE_SHORTAGE', 'EMPLOYEE_EXCESS', 'COMPANY_SHORTAGE', 'COMPANY_EXCESS'] as const;
export type DiscrepancyKind = typeof DISCREPANCY_KINDS[number];

@Schema({ _id: false })
export class CashDiscrepancyTreatment {
  @Prop({ type: String, required: true, enum: DISCREPANCY_KINDS }) kind: DiscrepancyKind;
  @Prop({ type: String, required: true }) debitAccountCode: string;
  @Prop({ type: String, required: true }) creditAccountCode: string;
  @Prop({ type: String, required: true, enum: ['ACCOUNTANT', 'SUPER_ADMIN'] }) correctionRole: 'ACCOUNTANT' | 'SUPER_ADMIN';
  @Prop({ type: Boolean, required: true, default: true }) evidenceRequired: boolean;
}
export const CashDiscrepancyTreatmentSchema = SchemaFactory.createForClass(CashDiscrepancyTreatment);

/** An approved policy is append-only; later versions supersede it by effective date. */
@Schema({ collection: 'cashdiscrepancypolicies', timestamps: { createdAt: true, updatedAt: false }, strict: 'throw' })
export class CashDiscrepancyPolicy {
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'Division', required: true, immutable: true }) divisionId: string;
  @Prop({ type: Number, required: true, min: 1, immutable: true }) version: number;
  @Prop({ type: [CashDiscrepancyTreatmentSchema], required: true, immutable: true }) treatments: CashDiscrepancyTreatment[];
  @Prop({ type: Date, required: true, immutable: true }) effectiveAt: Date;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', required: true, immutable: true }) approvedBy: string;
  @Prop({ type: Date, required: true, immutable: true }) approvedAt: Date;
  @Prop({ type: String, required: true, maxlength: 500, immutable: true }) approvalReason: string;
}
export const CashDiscrepancyPolicySchema = SchemaFactory.createForClass(CashDiscrepancyPolicy);
CashDiscrepancyPolicySchema.index({ divisionId: 1, version: 1 }, { unique: true });
CashDiscrepancyPolicySchema.index({ divisionId: 1, effectiveAt: -1, version: -1 });

@Schema({ collection: 'cashreconciliationcorrections', timestamps: { createdAt: true, updatedAt: false }, strict: 'throw' })
export class CashCorrection {
  @Prop({ type: String, required: true, unique: true, immutable: true }) idempotencyKey: string;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'CashReconciliation', required: true, unique: true, immutable: true }) reconciliationId: string;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'Division', required: true, immutable: true }) divisionId: string;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'EmployeeProfile', default: null, immutable: true }) employeeProfileId?: string | null;
  @Prop({ type: String, required: true, enum: DISCREPANCY_KINDS, immutable: true }) kind: DiscrepancyKind;
  @Prop({ type: Number, required: true, min: 1, immutable: true }) amountPaise: number;
  @Prop({ type: String, required: true, immutable: true }) statementHash: string;
  @Prop({ type: String, required: true, immutable: true }) postCorrectionStatementHash: string;
  @Prop({ type: String, required: true, immutable: true }) correctionBusinessDate: string;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'CashDiscrepancyPolicy', required: true, immutable: true }) policyId: string;
  @Prop({ type: Number, required: true, immutable: true }) policyVersion: number;
  @Prop({ type: String, required: true, immutable: true }) debitAccountCode: string;
  @Prop({ type: String, required: true, immutable: true }) creditAccountCode: string;
  @Prop({ type: String, required: true, immutable: true }) movementId: string;
  @Prop({ type: String, required: true, immutable: true }) journalId: string;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', required: true, immutable: true }) correctedBy: string;
  @Prop({ type: String, required: true, maxlength: 500, immutable: true }) reason: string;
  @Prop({ type: String, required: true, maxlength: 200, immutable: true }) evidenceReference: string;
}
export const CashCorrectionSchema = SchemaFactory.createForClass(CashCorrection);
CashCorrectionSchema.index({ divisionId: 1, createdAt: -1 });
