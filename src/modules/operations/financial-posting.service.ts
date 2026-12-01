import { BadRequestException, ConflictException, Injectable, Logger, Optional, ServiceUnavailableException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { createHash } from 'node:crypto';
import type { ClientSession } from 'mongoose';
import { Model } from 'mongoose';
import { FinancialAccount, FinancialAccountDocument } from './schemas/financial-account.schema.js';
import { FinancialJournal, FinancialJournalDocument, FinancialJournalLine, FinancialJournalLineDocument } from './schemas/financial-journal.schema.js';
import { validateJournal, type JournalInput } from '../finance/financial-journal.js';
import { AuditLog, AuditLogDocument } from '../../common/audit/audit-log.schema.js';
import { TransactionRunner } from '../../common/database/transaction-runner.js';
import { Division, DivisionDocument } from '../routing/schemas/division.schema.js';

@Injectable()
export class FinancialPostingService {
  private readonly logger = new Logger(FinancialPostingService.name);

  constructor(
    @InjectModel(FinancialAccount.name) private readonly accounts: Model<FinancialAccountDocument>,
    @InjectModel(FinancialJournal.name) private readonly journals: Model<FinancialJournalDocument>,
    @InjectModel(FinancialJournalLine.name) private readonly lines: Model<FinancialJournalLineDocument>,
    @InjectModel(AuditLog.name) private readonly audits: Model<AuditLogDocument>,
    private readonly transactions: TransactionRunner,
    @Optional() @InjectModel(Division.name) private readonly divisions?: Model<DivisionDocument>,
  ) {}

  async resolveFinancialLocationId(divisionId: string, session?: ClientSession): Promise<string> {
    if (!this.divisions || !/^[a-f\d]{24}$/i.test(divisionId)) return divisionId;
    let query = this.divisions.findById(divisionId).select('operationalOwnerDivisionId');
    if (session) query = query.session(session);
    const division = await query.lean().exec();
    if (!division?.operationalOwnerDivisionId) return divisionId;
    const mappedId = String(division.operationalOwnerDivisionId);
    let mappedQuery = this.divisions.findById(mappedId).select('isActive operationalOwnerDivisionId');
    if (session) mappedQuery = mappedQuery.session(session);
    const mapped = await mappedQuery.lean().exec();
    if (!mapped || mapped.isActive !== true || mapped.operationalOwnerDivisionId) {
      throw new ServiceUnavailableException('The mapped Service Location is unavailable. Please ask an administrator to review the location setup.');
    }
    return mappedId;
  }

  private dateBound(value: string | undefined, upperInclusive = false): Date | undefined {
    if (!value) return undefined;
    const date = new Date(value);
    if (!Number.isFinite(date.getTime())) throw new BadRequestException('Finance date filters must be valid dates.');
    if (upperInclusive && /^\d{4}-\d{2}-\d{2}$/.test(value)) date.setUTCHours(23, 59, 59, 999);
    return date;
  }

  async provisionLocationAccounts(divisionId: string, actor: { userId: string; staffRole?: string }) {
    const financialLocationId = await this.resolveFinancialLocationId(divisionId);
    if (financialLocationId !== divisionId) throw new ConflictException('This archived Service Location maps to a canonical owner. Provision accounts for the canonical location instead.');
    const provision = () => this.transactions.runInTransaction(session => this.initializeLocationAccounts(divisionId, actor, session));
    try { return await provision(); } catch (error) {
      if ((error as { code?: number }).code !== 11000) throw error;
      return provision(); // Retry the whole transaction against the winning account records.
    }
  }

  async initializeLocationAccounts(divisionId: string, actor: { userId: string; staffRole?: string }, session: ClientSession) {
    if (!session) throw new ServiceUnavailableException('Account provisioning requires a transaction.');
    const definitions = [
      ['ACCOUNTS_RECEIVABLE', 'Buyer receivables', 'ASSET', 'DEBIT'],
      ['SCRAP_SALES_REVENUE', 'Scrap sales revenue', 'INCOME', 'CREDIT'],
      ['INVENTORY_ASSET', 'Inventory asset', 'ASSET', 'DEBIT'],
      ['COST_OF_GOODS_SOLD', 'Cost of goods sold', 'EXPENSE', 'DEBIT'],
      ['SUPPLIER_PAYABLES', 'Supplier payables', 'LIABILITY', 'CREDIT'],
      ['CASH', 'Cash on hand', 'ASSET', 'DEBIT'],
      ['BANK', 'Bank', 'ASSET', 'DEBIT'],
      ['UPI_CLEARING', 'UPI clearing', 'ASSET', 'DEBIT'],
      ['PAYMENT_CLEARING', 'Payment clearing', 'ASSET', 'DEBIT'],
      ['PICKUP_ACQUISITION_EXPENSE', 'Doorstep pickup acquisition', 'EXPENSE', 'DEBIT'],
      ['PICKUP_PAYABLES', 'Customer pickup payables', 'LIABILITY', 'CREDIT'],
      ['DONATION_PAYABLES', 'Donation obligations', 'LIABILITY', 'CREDIT'],
      ['PROVIDER_HELD_FUNDS', 'Provider-held payout funds', 'ASSET', 'DEBIT'],
      ['PAYOUT_FEE_EXPENSE', 'Provider payout fee expense', 'EXPENSE', 'DEBIT'],
      ['VERIFICATION_FEE_EXPENSE', 'Beneficiary verification fee expense', 'EXPENSE', 'DEBIT'],
      ['BANK_CHARGES_EXPENSE', 'Bank charges expense', 'EXPENSE', 'DEBIT'],
      ['REVERSAL_CLEARING', 'Payout reversal clearing', 'ASSET', 'DEBIT'],
      ['TAX_INPUT_OR_EXPENSE', 'Approved tax component account', 'EXPENSE', 'DEBIT'],
      ['FINANCIAL_SUSPENSE', 'Financial suspense', 'LIABILITY', 'CREDIT'],
    ] as const;
    await this.accounts.bulkWrite(definitions.map(([code, name, classification, normalBalance]) => ({
      updateOne: { filter: { code, divisionId }, update: { $setOnInsert: { code, name, classification, normalBalance, divisionId, active: true, system: true, provisionedById: actor.userId, provisionedAt: new Date() } }, upsert: true },
    })), { ordered: true, session });
    const accounts = await this.accounts.find({ divisionId }).sort({ code: 1 }).session(session).lean().exec();
    const missing = this.pickupCompletionAccountCodes('CASH').filter(code => !accounts.some(a => a.code === code && a.active));
    if (missing.length) throw new ConflictException('Inactive or missing pickup accounts: ' + missing.join(', '));
    await this.audits.create([{ actorId: actor.userId, actorRole: actor.staffRole || 'ACCOUNTANT', action: 'FINANCIAL_ACCOUNTS_PROVISIONED', resource: 'FinancialAccount', resourceId: divisionId, metadata: { divisionId, accountCodes: definitions.map(([code]) => code), accountCount: definitions.length } }], { session, ordered: true });
    return accounts;
  }

  async accountId(code: string, divisionId: string, session: ClientSession): Promise<string> {
    const financialLocationId = await this.resolveFinancialLocationId(divisionId, session);
    const account = await this.accounts.findOne({ code, active: true, $or: [{ divisionId: financialLocationId }, { divisionId: null }] }).session(session).lean().exec();
    if (!account) {
      this.logger.error(`Required financial account ${code} is missing or inactive for Service Location ${divisionId}.`);
      throw new ServiceUnavailableException('Pickup completion is temporarily unavailable. Please ask an administrator to check the payout setup.');
    }
    return String(account._id);
  }

  pickupCompletionAccountCodes(paymentType: 'CASH' | 'UPI' | 'DONATE'): string[] {
    return ['PICKUP_ACQUISITION_EXPENSE', 'PICKUP_PAYABLES', ...(paymentType === 'CASH' ? ['CASH'] : paymentType === 'UPI' ? ['UPI_CLEARING'] : ['DONATION_PAYABLES'])];
  }

  async pickupCompletionAccountReadiness(divisionId: string, paymentType: 'CASH' | 'UPI' | 'DONATE', session?: ClientSession) {
    const requiredAccountCodes = this.pickupCompletionAccountCodes(paymentType);
    if (!/^[a-f\d]{24}$/i.test(divisionId)) {
      return { ready: false, divisionId, paymentType, requiredAccountCodes, missingAccountCodes: requiredAccountCodes };
    }
    const financialLocationId = await this.resolveFinancialLocationId(divisionId, session);
    const query = this.accounts.find({
      code: { $in: requiredAccountCodes },
      active: true,
      $or: [{ divisionId: financialLocationId }, { divisionId: null }],
    }).select('code');
    if (session) query.session(session);
    const configured = await query.lean().exec();
    const configuredCodes = new Set(configured.map((account) => account.code));
    const missingAccountCodes = requiredAccountCodes.filter((code) => !configuredCodes.has(code));
    return { ready: missingAccountCodes.length === 0, divisionId, financialDivisionId: financialLocationId, paymentType, requiredAccountCodes, missingAccountCodes };
  }

  async listAccounts(scope: Record<string, unknown>, query: { q?: string; active?: string } = {}) {
    const filter: Record<string, unknown> = { ...scope };
    if (query.active === 'true') filter.active = true;
    if (query.active === 'false') filter.active = false;
    if (query.q?.trim()) { const q = query.q.trim().slice(0, 80); filter.$or = [{ code: { $regex: q, $options: 'i' } }, { name: { $regex: q, $options: 'i' } }]; }
    return this.accounts.find(filter).sort({ code: 1 }).lean().exec();
  }

  async setAccountActive(id: string, scope: Record<string, unknown>, active: boolean, actor: { userId: string; staffRole?: string }) {
    return this.transactions.runInTransaction(async (session) => {
      if (!session) throw new ServiceUnavailableException('Account status changes require a transaction-capable database.');
      const account = await this.accounts.findOne({ _id: id, ...scope }).session(session).exec();
      if (!account) return null;
      if (!active && account.system) throw new ConflictException('Required operational accounts cannot be deactivated.');
      if (account.active === active) return account.toObject();
      account.active = active; await account.save({ session });
      await this.audits.create([{ actorId: actor.userId, actorRole: actor.staffRole || 'ACCOUNTANT', action: active ? 'FINANCIAL_ACCOUNT_ACTIVATED' : 'FINANCIAL_ACCOUNT_DEACTIVATED', resource: 'FinancialAccount', resourceId: String(account._id), metadata: { divisionId: String(account.divisionId), code: account.code, active } }], { session, ordered: true });
      return account.toObject();
    });
  }

  async listJournals(scope: Record<string, unknown>, query: { q?: string; from?: string; to?: string; page?: number; limit?: number } = {}) {
    const page = Math.max(1, Math.floor(query.page || 1)); const limit = Math.min(100, Math.max(1, Math.floor(query.limit || 25)));
    const filter: Record<string, unknown> = { ...scope };
    if (query.from || query.to) filter.effectiveAt = { ...(query.from ? { $gte: this.dateBound(query.from) } : {}), ...(query.to ? { $lte: this.dateBound(query.to, true) } : {}) };
    if (query.q?.trim()) { const q = query.q.trim().slice(0, 100); filter.$or = [{ sourceType: { $regex: q, $options: 'i' } }, { sourceId: { $regex: q, $options: 'i' } }, { postingType: { $regex: q, $options: 'i' } }, { idempotencyKey: { $regex: q, $options: 'i' } }]; }
    const [items, total] = await Promise.all([this.journals.find(filter).sort({ effectiveAt: -1, _id: -1 }).skip((page - 1) * limit).limit(limit).lean().exec(), this.journals.countDocuments(filter).exec()]);
    return { items, total, page, limit, totalPages: Math.ceil(total / limit) };
  }

  async journalDetails(id: string, scope: Record<string, unknown>) {
    const journal = await this.journals.findOne({ _id: id, ...scope }).lean().exec();
    if (!journal) return null;
    const lines = await this.lines.find({ journalId: id }).populate('accountId', 'code name classification').lean().exec();
    const linkedJournal = journal.reversalOfId
      ? await this.journals.findOne({ _id: journal.reversalOfId, ...scope }).lean().exec()
      : await this.journals.findOne({ reversalOfId: String(journal._id), divisionId: journal.divisionId, ...scope }).lean().exec();
    return { ...journal, lines, linkedJournal };
  }

  async trialBalance(scope: Record<string, unknown>, from?: string, to?: string) {
    const dateStage = from || to ? [{ $match: { effectiveAt: { ...(from ? { $gte: this.dateBound(from) } : {}), ...(to ? { $lte: this.dateBound(to, true) } : {}) } } }] : [];
    const rows = await this.lines.aggregate([
      { $lookup: { from: 'financial_journals', let: { journal: '$journalId' }, pipeline: [
        { $match: { $expr: { $eq: ['$_id', '$$journal'] } } }, { $match: scope },
        ...dateStage,
      ], as: 'journal' } },
      { $unwind: '$journal' },
      { $group: { _id: '$accountId', debitPaise: { $sum: '$debitPaise' }, creditPaise: { $sum: '$creditPaise' } } },
      { $lookup: { from: 'financial_accounts', localField: '_id', foreignField: '_id', as: 'account' } },
      { $unwind: '$account' }, { $sort: { 'account.code': 1 } },
    ]).exec();
    const accounts = rows.map((row) => ({ accountId: String(row._id), code: row.account.code, name: row.account.name, classification: row.account.classification, divisionId: row.account.divisionId ? String(row.account.divisionId) : null, debitPaise: Number(row.debitPaise), creditPaise: Number(row.creditPaise), balancePaise: Number(row.debitPaise) - Number(row.creditPaise) }));
    const debitPaise = accounts.reduce((sum, row) => sum + row.debitPaise, 0); const creditPaise = accounts.reduce((sum, row) => sum + row.creditPaise, 0);
    return { accounts, debitPaise, creditPaise, balanced: debitPaise === creditPaise, period: { from: from ?? null, to: to ?? null }, historicalOpeningBalances: 'NOT_BACKFILLED' };
  }

  async reverseSourceJournal(input: { sourceType: string; sourceId: string; postingType: string; reversalType?: string; divisionId: string; actorId: string; actorRole: string; reason: string }, scope: Record<string, unknown>, session: ClientSession) {
    const reason = input.reason.trim();
    if (reason.length < 3 || reason.length > 500) throw new ConflictException('A reversal reason between 3 and 500 characters is required.');
    const original = await this.journals.findOne({ sourceType: input.sourceType, sourceId: input.sourceId, postingType: input.postingType, divisionId: input.divisionId, ...scope }).session(session).lean().exec();
    if (!original) throw new ConflictException('The confirmed source event has no matching financial journal; it cannot be reversed safely.');
    const existing = await this.journals.findOne({ reversalOfId: String(original._id) }).session(session).lean().exec();
    if (existing) {
      if (String(existing.actorId) === input.actorId && existing.reversalReason === reason) return existing;
      throw new ConflictException('This source journal has already been reversed.');
    }
    const originalLines = await this.lines.find({ journalId: String(original._id) }).session(session).lean().exec();
    const reversal = await this.post({
      currency: 'INR', sourceType: 'FINANCIAL_JOURNAL_REVERSAL', sourceId: String(original._id),
      postingType: input.reversalType || `REVERSAL_${original.postingType}`,
      idempotencyKey: `journal-reversal:${String(original._id)}`, divisionId: input.divisionId,
      actorId: input.actorId, actorRole: input.actorRole, effectiveAt: new Date(),
      reversalOfId: String(original._id), reversalReason: reason,
      lines: originalLines.map((line) => ({ accountId: String(line.accountId), debitPaise: Number(line.creditPaise), creditPaise: Number(line.debitPaise), serviceLocationId: line.divisionId ? String(line.divisionId) : null, memo: `Reversal of ${original.sourceType} ${original.sourceId}` })),
    }, session);
    await this.audits.create([{ actorId: input.actorId, actorRole: input.actorRole, action: 'FINANCIAL_JOURNAL_REVERSED', resource: 'FinancialJournal', resourceId: String(original._id), metadata: { divisionId: input.divisionId, originalJournalId: String(original._id), reversalJournalId: String(reversal._id), sourceType: original.sourceType, sourceId: original.sourceId, reason } }], { session, ordered: true });
    return reversal;
  }

  async accountBalances(scope: Record<string, unknown>, query: { from?: string; to?: string; q?: string } = {}) {
    const [all, period, accountDocs] = await Promise.all([this.trialBalance(scope), this.trialBalance(scope, query.from, query.to), this.listAccounts(scope)]);
    const fromDate = this.dateBound(query.from);
    const opening = fromDate ? await this.trialBalance(scope, undefined, new Date(fromDate.getTime() - 1).toISOString()) : { accounts: [] as typeof all.accounts };
    const openingById = new Map(opening.accounts.map((row) => [row.accountId, row]));
    const closing = await this.trialBalance(scope, undefined, query.to);
    const closingById = new Map(closing.accounts.map((row) => [row.accountId, row]));
    const q = query.q?.trim().toLowerCase();
    const allById = new Map(all.accounts.map((row) => [row.accountId, row]));
    const rows = accountDocs.filter((account) => !q || `${account.code} ${account.name} ${account.classification}`.toLowerCase().includes(q)).map((account) => {
      const row = allById.get(String(account._id));
      return {
      accountId: String(account._id), code: account.code, name: account.name, classification: account.classification, divisionId: account.divisionId ? String(account.divisionId) : null,
      debitPaise: row?.debitPaise || 0, creditPaise: row?.creditPaise || 0, balancePaise: row?.balancePaise || 0,
      openingDebitPaise: openingById.get(String(account._id))?.debitPaise || 0,
      openingCreditPaise: openingById.get(String(account._id))?.creditPaise || 0,
      openingBalancePaise: openingById.get(String(account._id))?.balancePaise || 0,
      periodDebitPaise: period.accounts.find((value) => value.accountId === String(account._id))?.debitPaise || 0,
      periodCreditPaise: period.accounts.find((value) => value.accountId === String(account._id))?.creditPaise || 0,
      closingBalancePaise: closingById.get(String(account._id))?.balancePaise || 0,
      };
    });
    return { items: rows, debitPaise: rows.reduce((sum, row) => sum + row.periodDebitPaise, 0), creditPaise: rows.reduce((sum, row) => sum + row.periodCreditPaise, 0), from: query.from || null, to: query.to || null, historicalOpeningBalances: 'NOT_BACKFILLED' };
  }

  async sourceJournals(sourceType: string, sourceId: string, scope: Record<string, unknown>) {
    return this.journals.find({ sourceType, sourceId, ...scope }).sort({ effectiveAt: 1 }).lean().exec();
  }

  async reversalHistory(scope: Record<string, unknown>, query: { from?: string; to?: string; q?: string; page?: number; limit?: number } = {}) {
    return this.listJournals({ ...scope, reversalOfId: { $type: 'string' } }, query);
  }

  async auditHistory(scope: Record<string, unknown>, query: { resourceId?: string; action?: string; q?: string; from?: string; to?: string; page?: number; limit?: number } = {}) {
    const page = Math.max(1, Math.floor(query.page || 1)); const limit = Math.min(100, Math.max(1, Math.floor(query.limit || 25)));
    const filter: Record<string, unknown> = { resource: { $in: ['FinancialAccount', 'FinancialJournal'] } };
    const division = scope.divisionId;
    if (division && typeof division === 'object' && '$type' in division) filter['metadata.divisionId'] = { $type: 'string' };
    else if (division) filter['metadata.divisionId'] = String(division);
    if (query.resourceId) filter.resourceId = query.resourceId;
    if (query.action) filter.action = query.action;
    if (query.from || query.to) filter.createdAt = { ...(query.from ? { $gte: this.dateBound(query.from) } : {}), ...(query.to ? { $lte: this.dateBound(query.to, true) } : {}) };
    if (query.q?.trim()) { const q = query.q.trim().slice(0, 100); filter.$or = [{ action: { $regex: q, $options: 'i' } }, { resource: { $regex: q, $options: 'i' } }, { resourceId: { $regex: q, $options: 'i' } }, { actorRole: { $regex: q, $options: 'i' } }]; }
    const [items, total] = await Promise.all([this.audits.find(filter).sort({ createdAt: -1, _id: -1 }).skip((page - 1) * limit).limit(limit).lean().exec(), this.audits.countDocuments(filter).exec()]);
    return { items, total, page, limit, totalPages: Math.ceil(total / limit) };
  }

  async financeOverview(scope: Record<string, unknown>, query: { from?: string; to?: string } = {}) {
    const [accounts, journals, balance, locationTotals] = await Promise.all([
      this.listAccounts(scope), this.listJournals(scope, { ...query, limit: 8 }), this.trialBalance(scope, query.from, query.to),
      this.journals.aggregate([{ $match: { ...scope, ...(query.from || query.to ? { effectiveAt: { ...(query.from ? { $gte: this.dateBound(query.from) } : {}), ...(query.to ? { $lte: this.dateBound(query.to, true) } : {}) } } : {}) } }, { $group: { _id: '$divisionId', journalCount: { $sum: 1 }, debitPaise: { $sum: '$debitTotalPaise' }, creditPaise: { $sum: '$creditTotalPaise' } } }, { $sort: { _id: 1 } }]).exec(),
    ]);
    return { accountCount: accounts.length, activeAccountCount: accounts.filter((account) => account.active).length, journalCountInPeriod: journals.total, debitPaise: balance.debitPaise, creditPaise: balance.creditPaise, balanced: balance.balanced, recentJournals: journals.items, serviceLocationTotals: locationTotals.map((row) => ({ divisionId: row._id ? String(row._id) : null, journalCount: row.journalCount, debitPaise: Number(row.debitPaise), creditPaise: Number(row.creditPaise) })), historicalOpeningBalances: 'NOT_BACKFILLED' };
  }

  async accountAuditHistory(scope: Record<string, unknown>, accountId: string, query: { page?: number; limit?: number } = {}) {
    return this.auditHistory(scope, { ...query, resourceId: accountId });
  }

  async provisioningHistory(scope: Record<string, unknown>, query: { page?: number; limit?: number } = {}) {
    return this.auditHistory(scope, { ...query, action: 'FINANCIAL_ACCOUNTS_PROVISIONED' });
  }

  async post(input: JournalInput & { divisionId: string | null; actorId: string; actorRole: string; effectiveAt?: Date; reversalOfId?: string; reversalReason?: string }, session: ClientSession) {
    const divisionId = input.divisionId ? await this.resolveFinancialLocationId(input.divisionId, session) : null;
    const lines = await Promise.all(input.lines.map(async (line) => ({
      ...line,
      serviceLocationId: line.serviceLocationId ? await this.resolveFinancialLocationId(line.serviceLocationId, session) : null,
    })));
    const normalizedInput = { ...input, divisionId, lines };
    const totals = validateJournal(normalizedInput);
    const hash = createHash('sha256').update(JSON.stringify({ ...normalizedInput, lines: [...normalizedInput.lines].sort((a, b) => a.accountId.localeCompare(b.accountId)) })).digest('hex');
    const prior = await this.journals.findOne({ $or: [{ idempotencyKey: input.idempotencyKey }, { sourceType: input.sourceType, sourceId: input.sourceId, postingType: input.postingType }] }).session(session).lean().exec();
    if (prior) {
      if (prior.payloadHash !== hash) throw new ConflictException('A journal already exists for this source with different posting details.');
      return prior;
    }
    const accountIds = [...new Set(normalizedInput.lines.map((line) => line.accountId))];
    const accounts = await this.accounts.find({ _id: { $in: accountIds }, active: true, $or: [{ divisionId }, { divisionId: null }] }).session(session).lean().exec();
    if (accounts.length !== accountIds.length) throw new ConflictException('Journal references an inactive, missing, or out-of-location account.');
    const [journal] = await this.journals.create([{
      idempotencyKey: normalizedInput.idempotencyKey, payloadHash: hash, sourceType: normalizedInput.sourceType, sourceId: normalizedInput.sourceId,
      postingType: normalizedInput.postingType, divisionId, actorId: normalizedInput.actorId, actorRole: normalizedInput.actorRole,
      effectiveAt: normalizedInput.effectiveAt ?? new Date(), currency: normalizedInput.currency, debitTotalPaise: totals.debitPaise, creditTotalPaise: totals.creditPaise,
      reversalOfId: normalizedInput.reversalOfId ?? null, reversalReason: normalizedInput.reversalReason ?? null,
    }], { session, ordered: true });
    await this.lines.create(normalizedInput.lines.map((line) => ({ journalId: String(journal!._id), accountId: line.accountId, divisionId: line.serviceLocationId, debitPaise: line.debitPaise, creditPaise: line.creditPaise, memo: line.memo ?? null })), { session, ordered: true });
    return journal;
  }
}
