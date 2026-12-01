import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { FinancialAccount, FinancialAccountSchema } from '../operations/schemas/financial-account.schema.js';
import { FinancialJournal, FinancialJournalSchema, FinancialJournalLine, FinancialJournalLineSchema } from '../operations/schemas/financial-journal.schema.js';
import { FinancialPostingService } from '../operations/financial-posting.service.js';
import { AuditLog, AuditLogSchema } from '../../common/audit/audit-log.schema.js';
import { DatabaseModule } from '../../common/database/database.module.js';
import { Division, DivisionSchema } from '../routing/schemas/division.schema.js';

@Module({
  imports: [DatabaseModule, MongooseModule.forFeature([
    { name: FinancialAccount.name, schema: FinancialAccountSchema },
    { name: FinancialJournal.name, schema: FinancialJournalSchema },
    { name: FinancialJournalLine.name, schema: FinancialJournalLineSchema },
    { name: AuditLog.name, schema: AuditLogSchema },
    { name: Division.name, schema: DivisionSchema },
  ])],
  providers: [FinancialPostingService],
  exports: [FinancialPostingService, MongooseModule],
})
export class FinancialLedgerModule {}
