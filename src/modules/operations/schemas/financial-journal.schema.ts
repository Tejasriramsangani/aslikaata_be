import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema } from 'mongoose';

export type FinancialJournalDocument = HydratedDocument<FinancialJournal>;
@Schema({ collection: 'financial_journals', timestamps: true })
export class FinancialJournal {
  @Prop({ required: true, unique: true, index: true, immutable: true }) idempotencyKey: string;
  @Prop({ required: true, trim: true, immutable: true }) payloadHash: string;
  @Prop({ required: true, trim: true, immutable: true, index: true }) sourceType: string;
  @Prop({ required: true, trim: true, immutable: true, index: true }) sourceId: string;
  @Prop({ required: true, trim: true, immutable: true }) postingType: string;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'Division', default: null, index: true, immutable: true }) divisionId?: string | null;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', required: true, immutable: true }) actorId: string;
  @Prop({ required: true, immutable: true }) actorRole: string;
  @Prop({ type: Date, required: true, immutable: true, index: true }) effectiveAt: Date;
  @Prop({ type: String, required: true, enum: ['INR'], immutable: true }) currency: 'INR';
  @Prop({ required: true, min: 0, immutable: true }) debitTotalPaise: number;
  @Prop({ required: true, min: 0, immutable: true }) creditTotalPaise: number;
  @Prop({ type: String, default: null, immutable: true }) reversalOfId?: string | null;
  @Prop({ type: String, default: null, immutable: true }) reversalReason?: string | null;
}
export const FinancialJournalSchema = SchemaFactory.createForClass(FinancialJournal);
FinancialJournalSchema.index({ sourceType: 1, sourceId: 1, postingType: 1 }, { unique: true, name: 'unique_source_posting' });
FinancialJournalSchema.index({ reversalOfId: 1 }, { unique: true, partialFilterExpression: { reversalOfId: { $type: 'string' } }, name: 'unique_financial_journal_reversal' });

export type FinancialJournalLineDocument = HydratedDocument<FinancialJournalLine>;
@Schema({ collection: 'financial_journal_lines', timestamps: { createdAt: true, updatedAt: false } })
export class FinancialJournalLine {
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'FinancialJournal', required: true, index: true, immutable: true }) journalId: string;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'FinancialAccount', required: true, index: true, immutable: true }) accountId: string;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'Division', default: null, index: true, immutable: true }) divisionId?: string | null;
  @Prop({ required: true, min: 0, immutable: true }) debitPaise: number;
  @Prop({ required: true, min: 0, immutable: true }) creditPaise: number;
  @Prop({ type: String, default: null, immutable: true }) memo?: string | null;
}
export const FinancialJournalLineSchema = SchemaFactory.createForClass(FinancialJournalLine);
FinancialJournalLineSchema.index({ journalId: 1, accountId: 1 });
