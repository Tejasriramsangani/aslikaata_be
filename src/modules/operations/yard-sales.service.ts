import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { createHash, randomUUID } from 'node:crypto';
import { Model, Types } from 'mongoose';
import type { ClientSession, Connection } from 'mongoose';
import { TransactionRunner } from '../../common/database/transaction-runner.js';
import { AuditLog, AuditLogDocument } from '../../common/audit/audit-log.schema.js';
import { ScrapProduct, ScrapProductDocument } from '../catalog/schemas/scrap-product.schema.js';
import { ScrapCategory, ScrapCategoryDocument } from '../catalog/schemas/scrap-category.schema.js';
import { YardStock, YardStockDocument } from './schemas/yard-stock.schema.js';
import { YardStockMovement, YardStockMovementDocument } from './schemas/yard-stock-movement.schema.js';
import { YardLocation, YardLocationDocument } from './schemas/yard-location.schema.js';
import { YardBin, YardBinDocument } from './schemas/yard-bin.schema.js';
import { YardBuyer, YardBuyerDocument } from './schemas/yard-buyer.schema.js';
import { YardSale, YardSaleDocument } from './schemas/yard-sale.schema.js';
import { YardSalePayment, YardSalePaymentDocument } from './schemas/yard-sale-payment.schema.js';
import { makeAgeCohort, normalizeAgeCohorts, takeOldestAgeCohorts, type StockAgeCohort } from './yard-stock-aging.js';
import { FinancialPostingService } from './financial-posting.service.js';

type SalesActor = { userId: string; staffRole?: string; name?: string };
type StockLineInput = { productId: unknown; binId: unknown; classification: unknown; quantityKg: unknown; sellingRatePaisePerKg?: unknown; rateOverrideReason?: unknown };
const CLASSIFICATIONS = ['RAW_UNSORTED', 'SEGREGATED', 'PROCESSED_GRADED', 'REJECTED_DAMAGED', 'REUSABLE_RESALE_READY', 'SORTING_IN_PROGRESS', 'BALED_READY_FOR_SALE'];

@Injectable()
export class YardSalesService {
  constructor(
    @InjectModel(YardBuyer.name) private readonly buyers: Model<YardBuyerDocument>,
    @InjectModel(YardSale.name) private readonly sales: Model<YardSaleDocument>,
    @InjectModel(YardSalePayment.name) private readonly payments: Model<YardSalePaymentDocument>,
    @InjectModel(YardStock.name) private readonly stock: Model<YardStockDocument>,
    @InjectModel(YardStockMovement.name) private readonly movements: Model<YardStockMovementDocument>,
    @InjectModel(YardLocation.name) private readonly yards: Model<YardLocationDocument>,
    @InjectModel(YardBin.name) private readonly bins: Model<YardBinDocument>,
    @InjectModel(ScrapProduct.name) private readonly products: Model<ScrapProductDocument>,
    @InjectModel(ScrapCategory.name) private readonly categories: Model<ScrapCategoryDocument>,
    @InjectModel(AuditLog.name) private readonly audits: Model<AuditLogDocument>,
    @InjectConnection() private readonly connection: Connection,
    private readonly transactions: TransactionRunner,
    private readonly financialPosting: FinancialPostingService,
  ) {}

  private atomic<T>(work: (session: ClientSession) => Promise<T>) {
    return this.transactions.runInTransaction((session) => {
      if (!session) throw new ServiceUnavailableException('Yard sales require a transaction-capable database.');
      return work(session);
    });
  }

  async listBuyers(scope: Record<string, unknown>, query: { q?: string; status?: string; page?: number; limit?: number } = {}) {
    const page = Math.max(1, Math.floor(query.page || 1)); const limit = Math.min(100, Math.max(1, Math.floor(query.limit || 25)));
    const filter: Record<string, unknown> = { ...scope };
    if (query.status) filter.status = query.status;
    if (query.q?.trim()) { const q = query.q.trim().slice(0, 100); filter.$or = [{ name: { $regex: q, $options: 'i' } }, { businessName: { $regex: q, $options: 'i' } }, { phone: { $regex: q, $options: 'i' } }]; }
    const [items, total] = await Promise.all([this.buyers.find(filter).sort({ name: 1 }).skip((page - 1) * limit).limit(limit).lean().exec(), this.buyers.countDocuments(filter).exec()]);
    const buyerIds = items.map((item) => item._id);
    const outstanding = buyerIds.length ? await this.sales.aggregate([{ $match: { ...scope, buyerId: { $in: buyerIds }, status: 'CONFIRMED' } }, { $group: { _id: '$buyerId', receivablePaise: { $sum: '$outstandingReceivablePaise' }, saleCount: { $sum: 1 } } }]).exec() : [];
    const aggregates = new Map(outstanding.map((row) => [String(row._id), row]));
    return { items: items.map((item) => ({ ...item, outstandingReceivablePaise: aggregates.get(String(item._id))?.receivablePaise ?? 0, confirmedSaleCount: aggregates.get(String(item._id))?.saleCount ?? 0 })), total, page, limit, totalPages: Math.ceil(total / limit) };
  }

  async createBuyer(data: Record<string, unknown>, actor: SalesActor, scope: Record<string, unknown>) {
    const divisionId = this.locationId(data.divisionId); this.assertScope(scope, divisionId); await this.requireLocation(divisionId);
    const name = this.text(data.name, 'Buyer name', 160);
    const buyerType = String(data.buyerType || 'BUSINESS');
    if (!['INDIVIDUAL', 'BUSINESS', 'DEALER', 'THIRD_PARTY'].includes(buyerType)) throw new BadRequestException('Choose a supported buyer type.');
    const phone = data.phone == null ? null : this.phone(data.phone);
    const email = data.email == null ? null : this.email(data.email);
    const buyer = { divisionId, name, normalizedName: name.toLowerCase(), buyerType, phone, email, businessName: this.optionalText(data.businessName, 160), gstin: this.optionalText(data.gstin, 24)?.toUpperCase() ?? null, address: this.optionalText(data.address, 500), status: 'ACTIVE', createdById: actor.userId };
    const duplicate = await this.buyers.findOne({ divisionId, normalizedName: buyer.normalizedName, phone }).lean().exec();
    if (duplicate) throw new ConflictException('A buyer with this name and phone is already registered at this Service Location.');
    try {
      return await this.atomic(async (session) => {
        await this.requireLocation(divisionId, session);
        const [saved] = await this.buyers.create([buyer], { session, ordered: true });
        await this.audit(session, actor, 'YARD_BUYER_CREATED', 'YardBuyer', String(saved._id), { divisionId, buyerType, phone: phone ? 'present' : 'absent' });
        return saved;
      });
    } catch (error) { if ((error as { code?: number })?.code === 11000) throw new ConflictException('A duplicate buyer already exists in this Service Location.'); throw error; }
  }

  async listSales(scope: Record<string, unknown>, query: { q?: string; buyerId?: string; status?: string; page?: number; limit?: number } = {}) {
    const page = Math.max(1, Math.floor(query.page || 1)); const limit = Math.min(100, Math.max(1, Math.floor(query.limit || 25)));
    const filter: Record<string, unknown> = { ...scope };
    if (query.buyerId) filter.buyerId = this.oid(query.buyerId, 'buyer');
    if (query.status) filter.status = query.status;
    if (query.q?.trim()) { const q = query.q.trim().slice(0, 100); filter.$or = [{ saleCode: { $regex: q, $options: 'i' } }, { buyerNameSnapshot: { $regex: q, $options: 'i' } }, { 'lines.productNameSnapshot': { $regex: q, $options: 'i' } }]; }
    const [items, total] = await Promise.all([this.sales.find(filter).sort({ createdAt: -1, _id: -1 }).skip((page - 1) * limit).limit(limit).lean().exec(), this.sales.countDocuments(filter).exec()]);
    return { items, total, page, limit, totalPages: Math.ceil(total / limit) };
  }

  async getSale(id: string, scope: Record<string, unknown>) {
    const sale = await this.sales.findOne({ _id: this.oid(id, 'sale'), ...scope }).lean().exec();
    if (!sale) throw new NotFoundException('Yard sale was not found in this Service Location.');
    const payments = await this.payments.find({ saleId: String(sale._id), ...scope }).sort({ createdAt: 1 }).lean().exec();
    return { ...sale, payments };
  }

  async createDraft(data: Record<string, unknown>, actor: SalesActor, scope: Record<string, unknown>) {
    const divisionId = this.locationId(data.divisionId); this.assertScope(scope, divisionId); await this.requireLocation(divisionId);
    const draftRequestId = this.uuid(data.requestId, 'Draft request ID');
    const buyerId = this.oid(data.buyerId, 'buyer');
    const rawLines = Array.isArray(data.lines) ? data.lines as StockLineInput[] : [];
    if (rawLines.length < 1 || rawLines.length > 50) throw new BadRequestException('A sale requires between 1 and 50 KG product lines.');
    const buyer = await this.buyers.findOne({ _id: buyerId, divisionId, status: 'ACTIVE' }).lean().exec();
    if (!buyer) throw new NotFoundException('Active buyer not found in this Service Location.');
    const lines: Record<string, unknown>[] = [];
    const requestedByStockKey = new Map<string, number>();
    for (const [index, raw] of rawLines.entries()) {
      const productId = this.oid(raw.productId, `line ${index + 1} product`); const binId = this.oid(raw.binId, `line ${index + 1} bin`);
      const classification = String(raw.classification || '');
      if (!CLASSIFICATIONS.includes(classification)) throw new BadRequestException(`Line ${index + 1} has an unsupported classification.`);
      const quantityKg = this.kg(raw.quantityKg, `Line ${index + 1} quantity`);
      if (quantityKg <= 0) throw new BadRequestException(`Line ${index + 1} quantity must be greater than zero.`);
      const product = await this.activeKgProduct(String(productId));
      const category = await this.categories.findById(product.categoryId).lean().exec();
      const bin = await this.bins.findOne({ _id: binId, divisionId, isActive: true }).lean().exec();
      if (!category || !bin) throw new NotFoundException(`Line ${index + 1} product or active bin was not found in this Service Location.`);
      const yard = await this.yards.findOne({ _id: bin.yardId, divisionId, isActive: true }).lean().exec();
      if (!yard) throw new NotFoundException(`Line ${index + 1} active yard was not found.`);
      this.assertBinAccess(actor, bin, yard);
      if (!this.binAllows(bin, String(product.categoryId), String(productId))) throw new ForbiddenException(`Line ${index + 1} product is not permitted in the selected storage bin.`);
      const stock = await this.stock.findOne({ divisionId, productId: String(productId), stage: classification, yardId: String(bin.yardId), binId: String(bin._id) }).lean().exec();
      const stockKey = [String(productId), classification, String(bin.yardId), String(bin._id)].join(':');
      const requestedKg = (requestedByStockKey.get(stockKey) || 0) + quantityKg;
      if (!stock || Number(stock.currentTonnageKg) < requestedKg) throw new ConflictException(`Line ${index + 1} exceeds available stock when combined with other sale lines.`);
      requestedByStockKey.set(stockKey, requestedKg);
      const referenceRatePaise = Math.max(0, Math.round(Number(stock.marketWholesaleRatePerKgRupees || 0) * 100));
      const rate = raw.sellingRatePaisePerKg === undefined ? referenceRatePaise : Number(raw.sellingRatePaisePerKg);
      const overrideReason = this.optionalText(raw.rateOverrideReason, 500);
      if (!Number.isSafeInteger(rate) || rate <= 0) throw new BadRequestException(`Line ${index + 1} needs a positive whole-paise selling rate.`);
      if (rate !== referenceRatePaise || referenceRatePaise <= 0) {
        if (!this.canOverrideRate(actor) || !overrideReason) throw new ForbiddenException(`Line ${index + 1} rate differs from the yard market rate. An authorized rate override and reason are required.`);
      }
      const grams = Math.round(quantityKg * 1000);
      const subtotalPaise = Math.round((grams * rate) / 1000);
      lines.push({ productId, categoryId: product.categoryId, productNameSnapshot: product.name, categoryNameSnapshot: category.name, yardId: yard._id, binId: bin._id, yardCodeSnapshot: yard.code, binCodeSnapshot: bin.code, classification, quantityUnit: 'KG', quantityKg, sellingRatePaisePerKg: rate, referenceMarketRatePaisePerKg: referenceRatePaise, lineSubtotalPaise: subtotalPaise, taxPaise: 0, costBasisPaisePerKg: 0, costOfGoodsSoldPaise: 0, rateOverrideReason: overrideReason, rateOverrideById: overrideReason ? actor.userId : null });
    }
    const subtotalPaise = lines.reduce((sum, line) => sum + Number(line.lineSubtotalPaise), 0);
    const notes = this.optionalText(data.notes, 1000);
    const hash = this.hash({ divisionId, buyerId: String(buyerId), lines: lines.map((line) => ({ productId: String(line.productId), binId: String(line.binId), classification: line.classification, quantityKg: line.quantityKg, sellingRatePaisePerKg: line.sellingRatePaisePerKg, rateOverrideReason: line.rateOverrideReason })), notes });
    const existing = await this.sales.findOne({ draftRequestId }).lean().exec();
    if (existing) return this.sameRequest(existing, hash, actor, 'draft');
    const saleCode = `YS-${Date.now().toString(36).toUpperCase()}-${randomUUID().slice(0, 6).toUpperCase()}`;
    try {
      return await this.atomic(async (session) => {
        await this.requireLocation(divisionId, session);
        const activeBuyer = await this.buyers.findOne({ _id: buyerId, divisionId, status: 'ACTIVE' }).session(session).lean().exec();
        if (!activeBuyer) throw new ConflictException('Buyer is no longer active in this Service Location.');
        const [saved] = await this.sales.create([{
          divisionId, draftRequestId, draftPayloadHash: hash, saleCode, buyerId: String(buyerId), buyerNameSnapshot: activeBuyer.name,
          buyerTypeSnapshot: activeBuyer.buyerType, buyerGstinSnapshot: activeBuyer.gstin ?? null, status: 'DRAFT', lines, subtotalPaise, taxPaise: 0, totalPaise: subtotalPaise,
          paidAmountPaise: 0, pendingPaymentPaise: 0, outstandingReceivablePaise: 0, costOfGoodsSoldPaise: 0, grossMarginPaise: 0,
          notes, createdById: actor.userId, createdByRole: actor.staffRole || null,
        }], { session, ordered: true });
        await this.audit(session, actor, 'YARD_SALE_DRAFT_CREATED', 'YardSale', String(saved._id), { divisionId, buyerId: String(buyerId), lineCount: lines.length, totalPaise: subtotalPaise });
        return saved;
      });
    } catch (error) {
      if ((error as { code?: number })?.code === 11000) { const saved = await this.sales.findOne({ draftRequestId }).lean().exec(); if (saved) return this.sameRequest(saved, hash, actor, 'draft'); throw new ConflictException('Sale code or request identifier has already been used.'); }
      throw error;
    }
  }

  async confirmSale(id: string, data: Record<string, unknown>, actor: SalesActor, scope: Record<string, unknown>) {
    const saleId = this.oid(id, 'sale'); const requestId = this.uuid(data.requestId, 'Confirmation request ID');
    const notes = this.optionalText(data.notes, 500);
    return this.atomic(async (session) => {
      const sale = await this.sales.findOne({ _id: saleId, ...scope }).session(session).exec();
      if (!sale) throw new NotFoundException('Sale not found in this Service Location.');
      if (sale.status === 'CONFIRMED') {
        if (sale.confirmationRequestId === requestId && sale.confirmationPayloadHash === this.hash({ saleId: String(sale._id), notes }) && String(sale.confirmedById) === actor.userId) return sale;
        throw new ConflictException('Sale is already confirmed.');
      }
      if (sale.status !== 'DRAFT') throw new ConflictException('Only a draft sale can be confirmed.');
      if (!this.canConfirm(actor)) throw new ForbiddenException('Your role is not authorized to confirm yard sales.');
      await this.requireLocation(String(sale.divisionId), session);
      const lines = sale.lines as unknown as Array<Record<string, unknown>>;
      let cogsTotal = 0;
      for (const [index, line] of lines.entries()) {
        const bin = await this.bins.findOne({ _id: String(line.binId), divisionId: String(sale.divisionId), isActive: true }).session(session).lean().exec();
        if (!bin) throw new NotFoundException('Sale stock bin is no longer active at this Service Location.');
        const yard = await this.yards.findOne({ _id: String(bin.yardId), divisionId: String(sale.divisionId), isActive: true }).session(session).lean().exec();
        if (!yard) throw new NotFoundException('Sale stock yard is no longer active.');
        this.assertBinAccess(actor, bin, yard);
        const product = await this.activeKgProduct(String(line.productId), session);
        if (String(product.categoryId) !== String(line.categoryId)) throw new ConflictException('Catalog product category changed after the draft was created.');
        if (!this.binAllows(bin, String(product.categoryId), String(line.productId))) throw new ForbiddenException('Product is no longer permitted in the selected storage bin.');
        const stockFilter = { divisionId: String(sale.divisionId), productId: String(line.productId), stage: String(line.classification), yardId: String(bin.yardId), binId: String(bin._id) };
        const stock = await this.stock.findOne(stockFilter).session(session).lean().exec();
        if (!stock || Number(stock.currentTonnageKg) < Number(line.quantityKg)) throw new ConflictException(`Insufficient available stock for ${String(line.productNameSnapshot)}.`);
        const costBasisPaisePerKg = Math.max(0, Math.round(Number(stock.averageInwardCostPerKgRupees || 0) * 100));
        const grams = Math.round(Number(line.quantityKg) * 1000);
        const cogs = Math.round((grams * costBasisPaisePerKg) / 1000);
        let ageAllocation: { remaining: StockAgeCohort[]; allocated: StockAgeCohort[] };
        try { ageAllocation = takeOldestAgeCohorts(stock.ageCohorts as unknown as StockAgeCohort[] | undefined, Number(stock.currentTonnageKg), Number(line.quantityKg)); }
        catch { throw new ConflictException('Stock age cohorts do not reconcile with sale inventory.'); }
        const debit = await this.stock.updateOne({ ...stockFilter, currentTonnageKg: { $gte: Number(line.quantityKg) } }, { $inc: { currentTonnageKg: -Number(line.quantityKg) }, $set: { ageCohorts: ageAllocation.remaining, lastUpdated: new Date().toISOString() } }, { session });
        if (!debit.matchedCount) throw new ConflictException('Stock changed while confirming this sale.');
        const binDebit = await this.bins.updateOne({ _id: String(bin._id), isActive: true, currentKg: { $gte: Number(line.quantityKg) } }, { $inc: { currentKg: -Number(line.quantityKg), inventoryVersion: 1 } }, { session });
        if (!binDebit.matchedCount) throw new ConflictException('Bin balance changed while confirming this sale.');
        const yardDebit = await this.yards.updateOne({ _id: String(yard._id), isActive: true, currentKg: { $gte: Number(line.quantityKg) } }, { $inc: { currentKg: -Number(line.quantityKg) } }, { session });
        if (!yardDebit.matchedCount) throw new ConflictException('Yard balance changed while confirming this sale.');
        line.costBasisPaisePerKg = costBasisPaisePerKg; line.costOfGoodsSoldPaise = cogs; cogsTotal += cogs;
        await this.movements.create([{
          divisionId: String(sale.divisionId), fromDivisionId: String(sale.divisionId), toDivisionId: null,
          requestId: `${requestId}:sale:${index + 1}`, payloadHash: this.hash({ requestId, saleId: String(sale._id), lineNumber: index + 1 }),
          movementType: 'SALE_OUTWARD', purchaseVoucherId: null, processingBatchId: null, yardSaleId: String(sale._id), yardSaleLineNumber: index + 1, lineNumber: index + 1,
          fromYardId: String(yard._id), fromBinId: String(bin._id), toYardId: null, toBinId: null,
          productId: String(line.productId), categoryId: String(line.categoryId), categoryNameSnapshot: String(line.categoryNameSnapshot), productNameSnapshot: String(line.productNameSnapshot),
          quantityUnit: 'KG', quantity: Number(line.quantityKg), unitRatePaise: costBasisPaisePerKg, acquisitionValuePaise: cogs, rateRevisionId: null, sourceType: null,
          actorId: actor.userId, actorRole: actor.staffRole || 'YARD_MANAGER', stage: String(line.classification), fromStage: String(line.classification), ageAllocations: ageAllocation.allocated,
          reason: `Confirmed sale ${sale.saleCode}`, yardLocation: `${yard.code}/${bin.code}`, direction: 'OUT',
        }], { session, ordered: true });
      }
      const confirmationPayloadHash = this.hash({ saleId: String(sale._id), notes });
      sale.lines = lines as never;
      sale.costOfGoodsSoldPaise = cogsTotal;
      sale.grossMarginPaise = Number(sale.subtotalPaise) - cogsTotal;
      sale.outstandingReceivablePaise = Number(sale.totalPaise) - Number(sale.paidAmountPaise || 0);
      sale.status = 'CONFIRMED'; sale.confirmationRequestId = requestId; sale.confirmationPayloadHash = confirmationPayloadHash;
      sale.confirmedById = actor.userId; sale.confirmedByRole = actor.staffRole || null; sale.confirmedAt = new Date(); if (notes) sale.notes = notes;
      await sale.save({ session });
      const divisionId = String(sale.divisionId);
      const receivable = await this.financialPosting.accountId('ACCOUNTS_RECEIVABLE', divisionId, session);
      const revenue = await this.financialPosting.accountId('SCRAP_SALES_REVENUE', divisionId, session);
      const saleJournalLines = [
        { accountId: receivable, debitPaise: Number(sale.totalPaise), creditPaise: 0, serviceLocationId: divisionId, memo: `Receivable ${sale.saleCode}` },
        { accountId: revenue, debitPaise: 0, creditPaise: Number(sale.totalPaise), serviceLocationId: divisionId, memo: `Revenue ${sale.saleCode}` },
      ];
      if (cogsTotal > 0) {
        const cogs = await this.financialPosting.accountId('COST_OF_GOODS_SOLD', divisionId, session);
        const inventory = await this.financialPosting.accountId('INVENTORY_ASSET', divisionId, session);
        saleJournalLines.push(
          { accountId: cogs, debitPaise: cogsTotal, creditPaise: 0, serviceLocationId: divisionId, memo: `COGS ${sale.saleCode}` },
          { accountId: inventory, debitPaise: 0, creditPaise: cogsTotal, serviceLocationId: divisionId, memo: `Inventory relief ${sale.saleCode}` },
        );
      }
      await this.financialPosting.post({
        currency: 'INR', sourceType: 'YARD_SALE', sourceId: String(sale._id), postingType: 'SALE_CONFIRMATION',
        idempotencyKey: `yard-sale:${String(sale._id)}:confirmation`, divisionId, actorId: actor.userId,
        actorRole: actor.staffRole || 'YARD_MANAGER', effectiveAt: sale.confirmedAt ?? new Date(),
        lines: saleJournalLines,
      }, session);
      await this.audit(session, actor, 'YARD_SALE_CONFIRMED', 'YardSale', String(sale._id), { divisionId: String(sale.divisionId), saleCode: sale.saleCode, totalPaise: sale.totalPaise, cogsPaise: cogsTotal, grossMarginPaise: sale.grossMarginPaise, lineCount: lines.length });
      return sale;
    });
  }

  async cancelDraft(id: string, data: Record<string, unknown>, actor: SalesActor, scope: Record<string, unknown>) {
    const reason = this.text(data.reason, 'Cancellation reason', 500);
    return this.atomic(async (session) => {
      const sale = await this.sales.findOne({ _id: this.oid(id, 'sale'), ...scope }).session(session).exec();
      if (!sale) throw new NotFoundException('Sale not found in this Service Location.');
      if (sale.status !== 'DRAFT') throw new ConflictException('Only unconfirmed draft sales can be cancelled; confirmed sales require a controlled stock-return reversal.');
      sale.status = 'CANCELLED'; sale.cancelledById = actor.userId; sale.cancellationReason = reason; sale.cancelledAt = new Date(); await sale.save({ session });
      await this.audit(session, actor, 'YARD_SALE_DRAFT_CANCELLED', 'YardSale', String(sale._id), { divisionId: String(sale.divisionId), reason });
      return sale;
    });
  }

  async reverseSale(id: string, data: Record<string, unknown>, actor: SalesActor, scope: Record<string, unknown>) {
    const requestId = this.uuid(data.requestId, 'Sale reversal request ID'); const reason = this.text(data.reason, 'Sale reversal reason', 500);
    const hash = this.hash({ saleId: id, requestId, reason });
    return this.atomic(async (session) => {
      const sale = await this.sales.findOne({ _id: this.oid(id, 'sale'), ...scope }).session(session).exec();
      if (!sale) throw new NotFoundException('Sale not found in this Service Location.');
      if (sale.status === 'REVERSED') {
        if (sale.reversalRequestId === requestId && sale.reversalPayloadHash === hash) return sale;
        throw new ConflictException('Sale has already been reversed.');
      }
      if (sale.status !== 'CONFIRMED') throw new ConflictException('Only a confirmed sale can be reversed.');
      if (!this.canConfirm(actor)) throw new ForbiddenException('Your role is not authorized to reverse yard sales.');
      const nonReversedPayments = await this.payments.countDocuments({ saleId: String(sale._id), status: { $in: ['PENDING_RECONCILIATION', 'COMPLETED'] } }).session(session).exec();
      if (nonReversedPayments) throw new ConflictException('Reverse or refund every completed sale payment and resolve pending collections before reversing the sale.');
      await this.requireLocation(String(sale.divisionId), session);
      const lines = sale.lines as unknown as Array<Record<string, unknown>>;
      for (const [index, line] of lines.entries()) {
        const bin = await this.bins.findOne({ _id: String(line.binId), divisionId: String(sale.divisionId), isActive: true }).session(session).lean().exec();
        if (!bin) throw new NotFoundException('Original sale bin is unavailable for returned stock.');
        const yard = await this.yards.findOne({ _id: String(bin.yardId), divisionId: String(sale.divisionId), isActive: true }).session(session).lean().exec();
        if (!yard) throw new NotFoundException('Original sale yard is unavailable for returned stock.');
        this.assertBinAccess(actor, bin, yard);
        const quantity = Number(line.quantityKg); const cogs = Number(line.costOfGoodsSoldPaise);
        const binCredit = await this.bins.updateOne({ _id: bin._id, isActive: true, $expr: { $lte: ['$currentKg', { $subtract: ['$capacityKg', quantity] }] } }, { $inc: { currentKg: quantity, inventoryVersion: 1 } }, { session });
        if (!binCredit.matchedCount) throw new ConflictException('Returned stock exceeds the original bin capacity.');
        const yardCredit = await this.yards.updateOne({ _id: yard._id, isActive: true, $expr: { $lte: ['$currentKg', { $subtract: ['$capacityKg', quantity] }] } }, { $inc: { currentKg: quantity } }, { session });
        if (!yardCredit.matchedCount) throw new ConflictException('Returned stock exceeds the original yard capacity.');
        const product = await this.products.findById(line.productId).session(session).lean().exec();
        const category = await this.categories.findById(line.categoryId).session(session).lean().exec();
        if (!product || !category) throw new NotFoundException('Catalog snapshots cannot be restored because the referenced product is missing.');
        const stockKey = { divisionId: String(sale.divisionId), categoryName: String(line.categoryNameSnapshot), productName: String(line.productNameSnapshot), stage: String(line.classification), yardLocation: `${yard.code}/${bin.code}` };
        const existingStock = await this.stock.findOne(stockKey).session(session).lean().exec();
        const originalOutward = await this.movements.findOne({ yardSaleId: String(sale._id), yardSaleLineNumber: index + 1, movementType: 'SALE_OUTWARD' }).session(session).lean().exec();
        let returnedAgeCohorts = (originalOutward?.ageAllocations as unknown as StockAgeCohort[] | undefined) ?? [];
        const returnedGrams = Math.round(quantity * 1000);
        if (returnedAgeCohorts.reduce((total, cohort) => total + Number(cohort.remainingGrams || 0), 0) !== returnedGrams) {
          returnedAgeCohorts = [makeAgeCohort({ cohortId: `${requestId}:return:${index + 1}:unknown`, quantityKg: quantity, receivedAt: null, ageKnown: false, sourceType: 'LEGACY_UNKNOWN', sourceMovementId: null, sourceReference: `Legacy sale return ${sale.saleCode}`, parentCohortId: null })];
        } else {
          returnedAgeCohorts = returnedAgeCohorts.map((cohort, cohortIndex) => ({ ...cohort, cohortId: `${requestId}:return:${index + 1}:${cohortIndex + 1}:${cohort.cohortId}`, sourceType: 'SALE_RETURN', sourceReference: String(sale.saleCode), sourceMovementId: `${requestId}:return:${index + 1}`, parentCohortId: cohort.cohortId }));
        }
        const destinationAge = { divisionId: String(sale.divisionId), yardId: String(yard._id), binId: String(bin._id), classification: String(line.classification) };
        const combinedAgeCohorts = [
          ...normalizeAgeCohorts(existingStock?.ageCohorts as unknown as StockAgeCohort[] | undefined, Number(existingStock?.currentTonnageKg || 0)).map((cohort) => ({ ...cohort, ...destinationAge })),
          ...returnedAgeCohorts.map((cohort) => ({ ...cohort, ...destinationAge })),
        ];
        await this.stock.findOneAndUpdate(stockKey, [{ $set: {
          divisionId: new Types.ObjectId(String(sale.divisionId)), categoryId: new Types.ObjectId(String(line.categoryId)), productId: new Types.ObjectId(String(line.productId)),
          yardId: yard._id, binId: bin._id, quantityUnit: 'KG', categoryName: String(line.categoryNameSnapshot), productName: String(line.productNameSnapshot), stage: String(line.classification), yardLocation: `${yard.code}/${bin.code}`,
          currentTonnageKg: { $add: [{ $ifNull: ['$currentTonnageKg', 0] }, quantity] },
          ageCohorts: combinedAgeCohorts,
          averageInwardCostPerKgRupees: { $divide: [{ $add: [{ $multiply: [{ $ifNull: ['$currentTonnageKg', 0] }, { $ifNull: ['$averageInwardCostPerKgRupees', 0] }] }, { $divide: [cogs, 100] }] }, { $add: [{ $ifNull: ['$currentTonnageKg', 0] }, quantity] }] },
          marketWholesaleRatePerKgRupees: { $ifNull: ['$marketWholesaleRatePerKgRupees', 0] }, unrealizedGrossMarginRupees: { $ifNull: ['$unrealizedGrossMarginRupees', 0] }, lastUpdated: new Date().toISOString(), createdAt: { $ifNull: ['$createdAt', new Date()] }, updatedAt: new Date(),
        } }], { upsert: true, session });
        await this.movements.create([{
          divisionId: String(sale.divisionId), fromDivisionId: null, toDivisionId: String(sale.divisionId), requestId: `${requestId}:return:${index + 1}`, payloadHash: this.hash({ hash, line: index + 1 }),
          movementType: 'SALE_RETURN_INWARD', purchaseVoucherId: null, processingBatchId: null, yardSaleId: String(sale._id), yardSaleLineNumber: index + 1, lineNumber: index + 1, fromYardId: null, fromBinId: null, toYardId: String(yard._id), toBinId: String(bin._id),
          productId: String(line.productId), categoryId: String(line.categoryId), categoryNameSnapshot: String(line.categoryNameSnapshot), productNameSnapshot: String(line.productNameSnapshot), quantityUnit: 'KG', quantity,
          unitRatePaise: Number(line.costBasisPaisePerKg), acquisitionValuePaise: cogs, rateRevisionId: null, sourceType: null, actorId: actor.userId, actorRole: actor.staffRole || 'YARD_MANAGER', stage: String(line.classification), fromStage: null, ageAllocations: returnedAgeCohorts,
          reason: `Returned from reversed sale ${sale.saleCode}`, yardLocation: `${yard.code}/${bin.code}`, direction: 'IN',
        }], { session, ordered: true });
      }
      sale.status = 'REVERSED'; sale.reversedById = actor.userId; sale.reversalReason = reason; sale.reversedAt = new Date(); sale.pendingPaymentPaise = 0; sale.outstandingReceivablePaise = 0;
      await this.financialPosting.reverseSourceJournal({ sourceType: 'YARD_SALE', sourceId: String(sale._id), postingType: 'SALE_CONFIRMATION', divisionId: String(sale.divisionId), actorId: actor.userId, actorRole: actor.staffRole || 'YARD_MANAGER', reason }, scope, session);
      sale.reversalRequestId = requestId;
      sale.reversalPayloadHash = hash;
      await sale.save({ session });
      await this.audit(session, actor, 'YARD_SALE_REVERSED', 'YardSale', String(sale._id), { divisionId: String(sale.divisionId), saleCode: sale.saleCode, reason, requestId });
      return sale;
    });
  }

  async listPayments(scope: Record<string, unknown>, query: { saleId?: string; status?: string; page?: number; limit?: number } = {}) {
    const page = Math.max(1, Math.floor(query.page || 1)); const limit = Math.min(100, Math.max(1, Math.floor(query.limit || 25)));
    const filter: Record<string, unknown> = { ...scope }; if (query.saleId) filter.saleId = this.oid(query.saleId, 'sale'); if (query.status) filter.status = query.status;
    const [items, total] = await Promise.all([this.payments.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean().exec(), this.payments.countDocuments(filter).exec()]);
    return { items, total, page, limit, totalPages: Math.ceil(total / limit) };
  }

  async getPayment(id: string, scope: Record<string, unknown>) {
    const payment = await this.payments.findOne({ _id: this.oid(id, 'payment'), ...scope }).lean().exec();
    if (!payment) throw new NotFoundException('Buyer collection not found in this Service Location.');
    const events = await this.audits.find({ resource: 'YardSalePayment', resourceId: String(payment._id), 'metadata.divisionId': String(payment.divisionId) }).sort({ createdAt: 1 }).lean().exec();
    return { payment, events };
  }

  async recordPayment(data: Record<string, unknown>, actor: SalesActor, scope: Record<string, unknown>) {
    const requestId = this.uuid(data.paymentRequestId, 'Payment request ID'); const saleId = this.oid(String(data.saleId || ''), 'sale');
    const method = String(data.paymentMethod || ''); if (!['CASH', 'UPI', 'BANK_TRANSFER'].includes(method)) throw new BadRequestException('Choose cash, UPI or bank transfer.');
    const amount = Number(data.amountPaise); if (!Number.isSafeInteger(amount) || amount <= 0) throw new BadRequestException('Payment amount must be a positive integer number of paise.');
    const paymentReference = this.optionalText(data.paymentReference, 120);
    if (method !== 'CASH' && !paymentReference) throw new BadRequestException('Electronic collections require a bank or provider reference and remain pending until Accountant reconciliation.');
    const referenceHash = paymentReference ? this.paymentReferenceHash(paymentReference) : null;
    const hash = this.hash({ saleId: String(saleId), method, amount, paymentReference });
    const existing = await this.payments.findOne({ paymentRequestId: requestId }).lean().exec(); if (existing) return this.samePayment(existing, hash, actor);
    try { return await this.atomic(async (session) => {
      const sale = await this.sales.findOne({ _id: saleId, ...scope }).session(session).exec();
      if (!sale || sale.status !== 'CONFIRMED') throw new ConflictException('Payments can only be recorded against confirmed sales in this Service Location.');
      if (paymentReference) await this.assertPaymentReferenceAvailable(paymentReference, session);
      const activeAmounts = sale.paidAmountPaise + sale.pendingPaymentPaise;
      if (amount > sale.totalPaise - activeAmounts) throw new ConflictException('Collection exceeds the remaining sale balance.');
      const pending = method === 'CASH' ? 0 : amount;
      const paid = method === 'CASH' ? amount : 0;
      sale.paidAmountPaise += paid; sale.pendingPaymentPaise += pending; sale.outstandingReceivablePaise -= paid;
      const update = await this.sales.updateOne({ _id: sale._id, status: 'CONFIRMED', paidAmountPaise: sale.paidAmountPaise - paid, pendingPaymentPaise: sale.pendingPaymentPaise - pending, outstandingReceivablePaise: sale.outstandingReceivablePaise + paid }, { $inc: { paidAmountPaise: paid, pendingPaymentPaise: pending, outstandingReceivablePaise: -paid } }, { session });
      if (!update.matchedCount) throw new ConflictException('Sale receivable changed during payment recording.');
      const [payment] = await this.payments.create([{
        paymentRequestId: requestId, payloadHash: hash, divisionId: String(sale.divisionId), saleId: String(sale._id), buyerId: String(sale.buyerId), paymentMethod: method,
        amountPaise: amount, paymentReference, referenceHashes: referenceHash ? [referenceHash] : undefined,
        status: method === 'CASH' ? 'COMPLETED' : 'PENDING_RECONCILIATION', recordedById: actor.userId,
      }], { session, ordered: true });
      if (payment.status === 'COMPLETED') await this.postBuyerCollectionJournal(payment, actor, session);
      await this.audit(session, actor, method === 'CASH' ? 'YARD_SALE_CASH_PAYMENT_RECORDED' : 'YARD_SALE_PAYMENT_PENDING_RECONCILIATION', 'YardSalePayment', String(payment._id), { divisionId: String(sale.divisionId), saleId: String(sale._id), amountPaise: amount, paymentMethod: method });
      return payment;
    }); } catch (error) {
      if ((error as { code?: number })?.code === 11000) {
        const saved = await this.payments.findOne({ paymentRequestId: requestId }).lean().exec();
        if (saved) return this.samePayment(saved, hash, actor);
        if (paymentReference) throw new ConflictException('This payment reference is already attached to another buyer collection.');
      }
      throw error;
    }
  }

  async reconcilePayment(id: string, data: Record<string, unknown>, actor: SalesActor, scope: Record<string, unknown>) {
    const reference = this.text(data.reconciliationReference, 'Verified reconciliation reference', 120);
    return this.atomic(async (session) => {
      const payment = await this.payments.findOne({ _id: this.oid(id, 'payment'), ...scope }).session(session).exec();
      if (!payment || payment.status !== 'PENDING_RECONCILIATION') throw new ConflictException('Only pending electronic sale payments can be reconciled.');
      await this.assertPaymentReferenceAvailable(reference, session, String(payment._id));
      const sale = await this.sales.findOne({ _id: payment.saleId, ...scope, status: 'CONFIRMED' }).session(session).exec();
      if (!sale || sale.pendingPaymentPaise < payment.amountPaise || sale.outstandingReceivablePaise < payment.amountPaise) throw new ConflictException('Sale receivable no longer matches this pending payment.');
      sale.pendingPaymentPaise -= payment.amountPaise; sale.paidAmountPaise += payment.amountPaise; sale.outstandingReceivablePaise -= payment.amountPaise; await sale.save({ session });
      const verifiedHash = this.paymentReferenceHash(reference);
      payment.referenceHashes = [...new Set([...(payment.referenceHashes || []), verifiedHash])];
      payment.status = 'COMPLETED'; payment.reconciliationReference = reference; payment.reconciledById = actor.userId; payment.reconciledAt = new Date(); await payment.save({ session });
      await this.postBuyerCollectionJournal(payment, actor, session);
      await this.audit(session, actor, 'YARD_SALE_PAYMENT_RECONCILED', 'YardSalePayment', String(payment._id), { divisionId: String(payment.divisionId), saleId: String(sale._id), amountPaise: payment.amountPaise, reference });
      return payment;
    });
  }

  private async postBuyerCollectionJournal(payment: YardSalePaymentDocument, actor: SalesActor, session: ClientSession) {
    const divisionId = String(payment.divisionId);
    const debitCode = payment.paymentMethod === 'CASH' ? 'CASH' : payment.paymentMethod === 'UPI' ? 'UPI_CLEARING' : 'BANK';
    const debit = await this.financialPosting.accountId(debitCode, divisionId, session);
    const receivable = await this.financialPosting.accountId('ACCOUNTS_RECEIVABLE', divisionId, session);
    await this.financialPosting.post({ currency: 'INR', sourceType: 'BUYER_COLLECTION', sourceId: String(payment._id), postingType: 'COLLECTION_SETTLEMENT', idempotencyKey: `buyer-collection:${String(payment._id)}:settlement`, divisionId, actorId: actor.userId, actorRole: actor.staffRole || 'ACCOUNTANT', effectiveAt: payment.reconciledAt ?? new Date(), lines: [
      { accountId: debit, debitPaise: payment.amountPaise, creditPaise: 0, serviceLocationId: divisionId, memo: payment.reconciliationReference || payment.paymentReference || payment.paymentMethod },
      { accountId: receivable, debitPaise: 0, creditPaise: payment.amountPaise, serviceLocationId: divisionId, memo: `Sale ${String(payment.saleId)}` },
    ] }, session);
  }

  async reversePayment(id: string, data: Record<string, unknown>, actor: SalesActor, scope: Record<string, unknown>) {
    const reason = this.text(data.reason, 'Refund or reversal reason', 500); const reference = this.text(data.reference, 'Verified refund or reversal reference', 120);
    const outcome = String(data.outcome || 'REFUNDED'); if (!['REFUNDED', 'REVERSED'].includes(outcome)) throw new BadRequestException('Unsupported payment reversal outcome.');
    return this.atomic(async (session) => {
      const payment = await this.payments.findOne({ _id: this.oid(id, 'payment'), ...scope }).session(session).exec();
      if (!payment || !['COMPLETED', 'PENDING_RECONCILIATION'].includes(payment.status)) throw new ConflictException('Only completed or pending sale payments can be refunded or reversed.');
      const sale = await this.sales.findOne({ _id: payment.saleId, ...scope, status: 'CONFIRMED' }).session(session).exec();
      if (!sale) throw new ConflictException('Sale is no longer open for payment reversal.');
      if (payment.status === 'COMPLETED') await this.financialPosting.reverseSourceJournal({ sourceType: 'BUYER_COLLECTION', sourceId: String(payment._id), postingType: 'COLLECTION_SETTLEMENT', divisionId: String(payment.divisionId), actorId: actor.userId, actorRole: actor.staffRole || 'ACCOUNTANT', reason }, scope, session);
      if (payment.status === 'COMPLETED') {
        if (sale.paidAmountPaise < payment.amountPaise) throw new ConflictException('Sale paid balance does not match this payment.');
        sale.paidAmountPaise -= payment.amountPaise; sale.outstandingReceivablePaise += payment.amountPaise;
      } else {
        if (sale.pendingPaymentPaise < payment.amountPaise) throw new ConflictException('Sale pending balance does not match this payment.');
        sale.pendingPaymentPaise -= payment.amountPaise;
      }
      await sale.save({ session });
      payment.status = outcome; payment.reversedById = actor.userId; payment.reversedAt = new Date(); payment.reversalReason = reason; payment.reversalReference = reference; await payment.save({ session });
      await this.audit(session, actor, `YARD_SALE_PAYMENT_${outcome}`, 'YardSalePayment', String(payment._id), { divisionId: String(payment.divisionId), saleId: String(sale._id), amountPaise: payment.amountPaise, reference, reason });
      return payment;
    });
  }

  private async activeKgProduct(id: string, session?: ClientSession) {
    const query = this.products.findOne({ _id: id, isActive: true, archivedAt: null }); if (session) query.session(session);
    const product = await query.lean().exec(); if (!product) throw new NotFoundException('Active catalog product not found.');
    if ((product.pricingModel || 'FIXED_PER_KG') !== 'FIXED_PER_KG') throw new BadRequestException('PCS-priced products cannot be sold from yard stock.');
    return product;
  }

  private async requireLocation(id: string, session?: ClientSession) {
    const query: Record<string, unknown> = { _id: this.oid(id, 'Service Location'), isActive: true };
    const location = await this.connection.db!.collection('divisions').findOne(query, { session });
    if (!location) throw new NotFoundException('Active Service Location not found.'); return location;
  }
  private assertScope(scope: Record<string, unknown>, id: string) { const scoped = scope.divisionId; if (scoped instanceof Types.ObjectId && String(scoped) !== id) throw new ForbiddenException('This Service Location is outside your access scope.'); if (typeof scoped === 'string' && Types.ObjectId.isValid(scoped) && scoped !== id) throw new ForbiddenException('This Service Location is outside your access scope.'); }
  private binAllows(bin: { allowedCategoryIds?: unknown[]; allowedProductIds?: unknown[] }, categoryId: string, productId: string) { const categories = (bin.allowedCategoryIds ?? []).map(String); const products = (bin.allowedProductIds ?? []).map(String); return (!categories.length || categories.includes(categoryId)) && (!products.length || products.includes(productId)); }
  private assertBinAccess(actor: SalesActor, bin: { authorizedStaffUserIds?: unknown[] }, yard: { authorizedStaffUserIds?: unknown[] }) { for (const ids of [yard.authorizedStaffUserIds, bin.authorizedStaffUserIds]) if (ids?.length && actor.staffRole !== 'SUPER_ADMIN' && !ids.some((id) => String(id) === actor.userId)) throw new ForbiddenException('You are not authorized for this yard or bin.'); }
  private canConfirm(actor: SalesActor) { return ['SUPER_ADMIN', 'YARD_MANAGER', 'ACCOUNTANT'].includes(String(actor.staffRole)); }
  private canOverrideRate(actor: SalesActor) { return ['SUPER_ADMIN', 'ACCOUNTANT'].includes(String(actor.staffRole)); }
  private async audit(session: ClientSession, actor: SalesActor, action: string, resource: string, resourceId: string, metadata: Record<string, unknown>) { await this.audits.create([{ actorId: actor.userId, actorRole: actor.staffRole || 'YARD_MANAGER', action, resource, resourceId, metadata }], { session, ordered: true }); }
  private sameRequest(existing: { draftPayloadHash?: string; createdById?: unknown }, hash: string, actor: SalesActor, kind: string) { if (existing.draftPayloadHash !== hash || String(existing.createdById) !== actor.userId) throw new ConflictException(`The ${kind} request ID is already used for different details or another operator.`); return existing; }
  private samePayment(existing: { payloadHash?: string; recordedById?: unknown }, hash: string, actor: SalesActor) { if (existing.payloadHash !== hash || String(existing.recordedById) !== actor.userId) throw new ConflictException('Payment request ID is already used for different details or another operator.'); return existing; }
  private paymentReferenceHash(reference: string) { return createHash('sha256').update(reference.trim().toUpperCase()).digest('hex'); }
  private async assertPaymentReferenceAvailable(reference: string, session: ClientSession, excludeId?: string) {
    const escaped = reference.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const query = this.payments.findOne({
      ...(excludeId ? { _id: { $ne: this.oid(excludeId, 'payment') } } : {}),
      $or: [
        { referenceHashes: this.paymentReferenceHash(reference) },
        { paymentReference: { $regex: `^${escaped}$`, $options: 'i' } },
        { reconciliationReference: { $regex: `^${escaped}$`, $options: 'i' } },
      ],
    }).session(session).lean();
    if (await query.exec()) throw new ConflictException('This payment reference is already attached to another buyer collection.');
  }
  private hash(value: unknown) { return createHash('sha256').update(JSON.stringify(value)).digest('hex'); }
  private oid(value: unknown, label: string) { if (!Types.ObjectId.isValid(String(value ?? ''))) throw new BadRequestException(`Invalid ${label} ID.`); return new Types.ObjectId(String(value)); }
  private locationId(value: unknown) { if (!Types.ObjectId.isValid(String(value ?? ''))) throw new BadRequestException('A valid Service Location is required.'); return String(value); }
  private uuid(value: unknown, label: string) { const text = String(value ?? ''); if (!/^[a-f\d-]{36}$/i.test(text)) throw new BadRequestException(`${label} must be a UUID for safe retries.`); return text; }
  private text(value: unknown, label: string, max: number) { const text = String(value ?? '').trim(); if (!text || text.length > max) throw new BadRequestException(`${label} is required and must be at most ${max} characters.`); return text; }
  private optionalText(value: unknown, max: number) { if (value == null || String(value).trim() === '') return null; const text = String(value).trim(); if (text.length > max) throw new BadRequestException(`Text must be at most ${max} characters.`); return text; }
  private phone(value: unknown) { const text = String(value).trim(); if (!/^\+?[\d ()-]{7,20}$/.test(text)) throw new BadRequestException('Enter a valid buyer phone number.'); return text; }
  private email(value: unknown) { const text = String(value).trim().toLowerCase(); if (text.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text)) throw new BadRequestException('Enter a valid buyer email.'); return text; }
  private kg(value: unknown, label: string) { const n = Number(value); const grams = Math.round(n * 1000); if (!Number.isFinite(n) || !Number.isSafeInteger(grams) || Math.abs(n * 1000 - grams) > 1e-7) throw new BadRequestException(`${label} must be in kilograms with at most three decimal places.`); return grams / 1000; }
}
