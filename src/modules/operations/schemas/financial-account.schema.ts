import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema } from 'mongoose';

export type FinancialAccountDocument = HydratedDocument<FinancialAccount>;
export const FINANCIAL_ACCOUNT_TYPES = ['ASSET', 'LIABILITY', 'EQUITY', 'INCOME', 'EXPENSE'] as const;

@Schema({ collection: 'financial_accounts', timestamps: true })
export class FinancialAccount {
  @Prop({ required: true, trim: true, uppercase: true }) code: string;
  @Prop({ required: true, trim: true }) name: string;
  @Prop({ type: String, required: true, enum: FINANCIAL_ACCOUNT_TYPES }) classification: typeof FINANCIAL_ACCOUNT_TYPES[number];
  @Prop({ type: String, required: true, enum: ['DEBIT', 'CREDIT'] }) normalBalance: 'DEBIT' | 'CREDIT';
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'Division', default: null, index: true }) divisionId?: string | null;
  @Prop({ type: Boolean, default: true, index: true }) active: boolean;
  @Prop({ type: Boolean, default: false, immutable: true }) system: boolean;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', default: null, immutable: true }) provisionedById?: string | null;
  @Prop({ type: Date, default: null, immutable: true }) provisionedAt?: Date | null;
}
export const FinancialAccountSchema = SchemaFactory.createForClass(FinancialAccount);
FinancialAccountSchema.index({ code: 1, divisionId: 1 }, { unique: true, name: 'unique_financial_account_location' });
