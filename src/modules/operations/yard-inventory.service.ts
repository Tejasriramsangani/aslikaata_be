import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { createHash, randomUUID } from 'node:crypto';
import { Model, Types } from 'mongoose';
import type { ClientSession, Connection } from 'mongoose';
import { TransactionRunner } from '../../common/database/transaction-runner.js';
import { AuditLog, AuditLogDocument } from '../../common/audit/audit-log.schema.js';
import { ScrapCategory, ScrapCategoryDocument } from '../catalog/schemas/scrap-category.schema.js';
import { ScrapProduct, ScrapProductDocument } from '../catalog/schemas/scrap-product.schema.js';
import { YardBin, YardBinDocument } from './schemas/yard-bin.schema.js';
import { YardLocation, YardLocationDocument } from './schemas/yard-location.schema.js';
import { YardStock, YardStockDocument } from './schemas/yard-stock.schema.js';
import { YardStockMovement, YardStockMovementDocument } from './schemas/yard-stock-movement.schema.js';
import { YardProcessingBatch, YardProcessingBatchDocument } from './schemas/yard-processing-batch.schema.js';
import { YardCountSession, YardCountSessionDocument } from './schemas/yard-count-session.schema.js';
import { InwardVoucher, InwardVoucherDocument } from './schemas/inward-voucher.schema.js';
import { YardPurchasePayment, YardPurchasePaymentDocument } from './schemas/yard-purchase-payment.schema.js';
import { YardSale, YardSaleDocument } from './schemas/yard-sale.schema.js';
import { YardSalePayment, YardSalePaymentDocument } from './schemas/yard-sale-payment.schema.js';
import { YardOpeningBalanceBaseline, YardOpeningBalanceBaselineDocument } from './schemas/yard-opening-balance-baseline.schema.js';
import { EmployeeProfile, EmployeeProfileDocument, EmployeeStatus } from '../employees/schemas/employee-profile.schema.js';
import { allocateProcessingAge, makeAgeCohort, normalizeAgeCohorts, takeOldestAgeCohorts, type StockAgeCohort } from './yard-stock-aging.js';

type YardActor = { userId: string; staffRole?: string; name?: string; email?: string };
type MovementType = 'BIN_ALLOCATION' | 'BIN_TRANSFER' | 'YARD_TRANSFER' | 'CLASSIFICATION_CHANGE' | 'ADJUSTMENT' | 'COUNT_RECONCILIATION';
type StockStage = 'RAW_UNSORTED' | 'SEGREGATED' | 'PROCESSED_GRADED' | 'REJECTED_DAMAGED' | 'REUSABLE_RESALE_READY' | 'SORTING_IN_PROGRESS' | 'BALED_READY_FOR_SALE';

const STAGES: StockStage[] = ['RAW_UNSORTED', 'SEGREGATED', 'PROCESSED_GRADED', 'REJECTED_DAMAGED', 'REUSABLE_RESALE_READY', 'SORTING_IN_PROGRESS', 'BALED_READY_FOR_SALE'];

@Injectable()
export class YardInventoryService {
  constructor(
    @InjectModel(YardLocation.name) private readonly yards: Model<YardLocationDocument>,
    @InjectModel(YardBin.name) private readonly bins: Model<YardBinDocument>,
    @InjectModel(YardStock.name) private readonly stock: Model<YardStockDocument>,
    @InjectModel(YardStockMovement.name) private readonly movements: Model<YardStockMovementDocument>,
    @InjectModel(YardProcessingBatch.name) private readonly processingBatches: Model<YardProcessingBatchDocument>,
    @InjectModel(YardCountSession.name) private readonly countSessions: Model<YardCountSessionDocument>,
    @InjectModel(InwardVoucher.name) private readonly inwardVouchers: Model<InwardVoucherDocument>,
    @InjectModel(YardPurchasePayment.name) private readonly purchasePayments: Model<YardPurchasePaymentDocument>,
    @InjectModel(YardSale.name) private readonly yardSales: Model<YardSaleDocument>,
    @InjectModel(YardSalePayment.name) private readonly salePayments: Model<YardSalePaymentDocument>,
    @InjectModel(YardOpeningBalanceBaseline.name) private readonly openingBaselines: Model<YardOpeningBalanceBaselineDocument>,
    @InjectModel(EmployeeProfile.name) private readonly employees: Model<EmployeeProfileDocument>,
    @InjectModel(ScrapProduct.name) private readonly products: Model<ScrapProductDocument>,
    @InjectModel(ScrapCategory.name) private readonly categories: Model<ScrapCategoryDocument>,
    @InjectModel(AuditLog.name) private readonly audits: Model<AuditLogDocument>,
    @InjectConnection() private readonly connection: Connection,
    private readonly transactions: TransactionRunner,
  ) {}

  private runAtomic<T>(work: (session: ClientSession) => Promise<T>, transactionSession?: ClientSession): Promise<T> {
    if (transactionSession) return work(transactionSession);
    return this.transactions.runInTransaction((session) => {
      if (!session) throw new ServiceUnavailableException('Yard inventory changes require a transaction-capable database.');
      return work(session);
    });
  }

  async listYards(scope: object) { return this.yards.find(scope).sort({ name: 1 }).lean(); }
  async listBins(scope: object, yardId?: string) {
    const filter = { ...scope, ...(yardId ? { yardId } : {}) };
    return this.bins.find(filter).sort({ zoneName: 1, code: 1 }).lean();
  }

  async listMovements(scope: object, options: { page?: number; limit?: number; q?: string; movementType?: string }) {
    const page = Math.max(1, Math.floor(options.page ?? 1));
    const limit = Math.min(100, Math.max(1, Math.floor(options.limit ?? 25)));
    const filter: Record<string, unknown> = this.movementScope(scope);
    if (options.movementType) filter.movementType = options.movementType;
    if (options.q?.trim()) {
      const q = options.q.trim().slice(0, 100);
      const conditions = Array.isArray(filter.$and) ? filter.$and : [];
      filter.$and = [...conditions, { $or: [{ productNameSnapshot: { $regex: q, $options: 'i' } }, { categoryNameSnapshot: { $regex: q, $options: 'i' } }, { reason: { $regex: q, $options: 'i' } }, { yardLocation: { $regex: q, $options: 'i' } }] }];
    }
    const [items, total] = await Promise.all([
      this.movements.find(filter).sort({ createdAt: -1, _id: -1 }).skip((page - 1) * limit).limit(limit).lean(),
      this.movements.countDocuments(filter),
    ]);
    return { items, total, page, limit, totalPages: Math.ceil(total / limit) };
  }

  async listCountSessions(scope: object, options: { page?: number; limit?: number; status?: string } = {}) {
    const page = Math.max(1, Math.floor(options.page ?? 1));
    const limit = Math.min(100, Math.max(1, Math.floor(options.limit ?? 25)));
    const filter: Record<string, unknown> = { ...scope };
    if (options.status) filter.status = options.status;
    const [items, total] = await Promise.all([
      this.countSessions.find(filter).sort({ createdAt: -1, _id: -1 }).skip((page - 1) * limit).limit(limit).lean(),
      this.countSessions.countDocuments(filter),
    ]);
    return { items, total, page, limit, totalPages: Math.ceil(total / limit) };
  }

  async listAssignedCountSessions(userId: string) {
    const employeeId = this.objectId(userId, 'employee');
    return this.countSessions.find({ assignedEmployeeUserId: String(employeeId), status: { $in: ['DRAFT', 'REJECTED'] } }).sort({ createdAt: 1 }).lean().exec();
  }

  async listCountAssignees(divisionId: string, scope: Record<string, unknown>) {
    const division = await this.activeDivision(divisionId);
    if (!this.locationInScope(scope, String(division._id))) throw new ForbiddenException('This Service Location is outside your access scope.');
    const employees = await this.employees.find({ divisionId: String(division._id), status: EmployeeStatus.APPROVED }).sort({ fullName: 1 }).lean().exec();
    return employees.map((employee) => ({ userId: String(employee.userId), employeeCode: employee.employeeCode, name: employee.fullName, divisionId: String(employee.divisionId) }));
  }

  async getOpeningBaseline(divisionId: string, scope: Record<string, unknown>) {
    const division = await this.activeDivision(divisionId);
    if (!this.locationInScope(scope, String(division._id))) throw new ForbiddenException('This Service Location is outside your access scope.');
    return this.openingBaselines.findOne({ divisionId: String(division._id) }).lean().exec();
  }

  async createOpeningBaseline(input: { divisionId: string; requestId: string; reason: string }, actor: YardActor, scope: Record<string, unknown>) {
    if (!['ACCOUNTANT', 'SUPER_ADMIN'].includes(String(actor.staffRole))) throw new ForbiddenException('Only an Accountant or Super Admin can certify a legacy opening-stock baseline.');
    const division = await this.activeDivision(input.divisionId);
    if (!this.locationInScope(scope, String(division._id))) throw new ForbiddenException('This Service Location is outside your access scope.');
    const requestId = this.requiredText(input.requestId, 'Baseline request ID', 80);
    if (!/^[a-f\d-]{36}$/i.test(requestId)) throw new BadRequestException('A valid baseline request UUID is required.');
    const reason = this.requiredText(input.reason, 'Baseline certification reason', 500);
    const payloadHash = this.hash({ divisionId: String(division._id), reason });
    const existing = await this.openingBaselines.findOne({ requestId }).lean().exec();
    if (existing) {
      if (existing.payloadHash !== payloadHash || String(existing.createdById) !== actor.userId) throw new ConflictException('Baseline request ID is already used for different details or another operator.');
      return existing;
    }
    try {
      return await this.runAtomic(async (session) => {
        const previous = await this.openingBaselines.findOne({ divisionId: String(division._id) }).session(session).lean().exec();
        if (previous) throw new ConflictException('An opening-stock baseline already exists for this Service Location. It cannot be replaced or reapplied.');

        // Touch every bin in the location so concurrent ledger movements conflict with this snapshot transaction.
        await this.bins.updateMany({ divisionId: String(division._id) }, { $inc: { inventoryVersion: 1 } }, { session });
        const stockRows = await this.stock.find({ divisionId: String(division._id), currentTonnageKg: { $gt: 0 } }).session(session).lean().exec();
        const unassignedStock = stockRows.find((row) => !row.yardId || !row.binId);
        if (unassignedStock) throw new ConflictException('Positive legacy stock exists outside a configured yard/bin. Allocate it through the authorized stock movement workflow before certifying a baseline.');
        const binIds = [...new Set(stockRows.map((row) => String(row.binId)))];
        const yardIds = [...new Set(stockRows.map((row) => String(row.yardId)))];
        const [bins, yards] = await Promise.all([
          this.bins.find({ _id: { $in: binIds }, divisionId: String(division._id) }).session(session).lean().exec(),
          this.yards.find({ _id: { $in: yardIds }, divisionId: String(division._id) }).session(session).lean().exec(),
        ]);
        const binById = new Map(bins.map((bin) => [String(bin._id), bin]));
        const yardById = new Map(yards.map((yard) => [String(yard._id), yard]));
        const lines = stockRows.map((row) => {
          const bin = binById.get(String(row.binId));
          const yard = yardById.get(String(row.yardId));
          if (!bin || !yard || !row.productId || !row.categoryId) throw new ConflictException('Legacy stock contains an incomplete yard, bin, product or category relationship. Resolve it before baseline certification.');
          const quantityKg = this.kg(row.currentTonnageKg, 'Legacy stock quantity');
          const averageCostPaisePerKg = Math.max(0, Math.round(Number(row.averageInwardCostPerKgRupees || 0) * 100));
          return { productId: String(row.productId), categoryId: String(row.categoryId), productNameSnapshot: row.productName, categoryNameSnapshot: row.categoryName, yardId: String(row.yardId), binId: String(row.binId), yardCodeSnapshot: yard.code, binCodeSnapshot: bin.code, classification: row.stage, quantityKg, averageCostPaisePerKg, acquisitionValuePaise: Math.round(Math.round(quantityKg * 1000) * averageCostPaisePerKg / 1000), ageStatus: 'UNKNOWN_LEGACY_AGE' as const };
        });
        const effectiveAt = new Date();
        const baselineCode = `BASE-${String(division._id).slice(-6).toUpperCase()}-${effectiveAt.getTime().toString(36).toUpperCase()}`;
        const [saved] = await this.openingBaselines.create([{
          divisionId: String(division._id), requestId, payloadHash, baselineCode, reason, effectiveAt, lines,
          totalQuantityKg: lines.reduce((sum, line) => sum + line.quantityKg, 0),
          totalAcquisitionValuePaise: lines.reduce((sum, line) => sum + line.acquisitionValuePaise, 0),
          lineCount: lines.length, createdById: actor.userId, createdByRole: actor.staffRole || 'ACCOUNTANT',
        }], { session, ordered: true });
        await this.audit(session, actor, 'YARD_OPENING_BASELINE_CERTIFIED', 'YardOpeningBalanceBaseline', String(saved._id), { divisionId: String(division._id), baselineCode, effectiveAt, reason, lineCount: lines.length, totalQuantityKg: saved.totalQuantityKg, totalAcquisitionValuePaise: saved.totalAcquisitionValuePaise, stockWasModified: false });
        return saved;
      });
    } catch (error) {
      if ((error as { code?: number })?.code === 11000) {
        const [byRequest, byLocation] = await Promise.all([
          this.openingBaselines.findOne({ requestId }).lean().exec(),
          this.openingBaselines.findOne({ divisionId: String(division._id) }).lean().exec(),
        ]);
        if (byRequest && byRequest.payloadHash === payloadHash && String(byRequest.createdById) === actor.userId) return byRequest;
        if (byLocation) throw new ConflictException('An opening-stock baseline was certified concurrently for this Service Location. No second baseline was applied.');
      }
      throw error;
    }
  }

  async movementReport(scope: object, options: { from?: string; to?: string; productId?: string; categoryId?: string; yardId?: string; binId?: string; stage?: string }) {
    const selectedDivisionId = this.singleDivisionId(scope);
    const baseline = selectedDivisionId ? await this.openingBaselines.findOne({ divisionId: selectedDivisionId }).lean().exec() : null;
    const start = options.from ? new Date(`${options.from}T00:00:00.000Z`) : baseline?.effectiveAt ?? new Date(0);
    const endExclusive = options.to ? new Date(new Date(`${options.to}T00:00:00.000Z`).getTime() + 86400000) : new Date(Date.now() + 86400000);
    if (Number.isNaN(start.getTime()) || Number.isNaN(endExclusive.getTime()) || endExclusive <= start) throw new BadRequestException('Choose a valid report date range.');
    const filter: Record<string, unknown> = { ...this.movementScope(scope), createdAt: { $gte: start, $lt: endExclusive } };
    const stockFilter: Record<string, unknown> = { ...scope };
    if (options.productId) { const id = this.objectId(options.productId, 'product'); filter.productId = id; stockFilter.productId = id; }
    if (options.categoryId) { const id = this.objectId(options.categoryId, 'category'); filter.categoryId = id; stockFilter.categoryId = id; }
    if (options.yardId) { const id = this.objectId(options.yardId, 'yard'); stockFilter.yardId = id; }
    if (options.binId) { const id = this.objectId(options.binId, 'bin'); stockFilter.binId = id; }
    if (options.stage) { if (!STAGES.includes(options.stage as StockStage)) throw new BadRequestException('Invalid inventory classification filter.'); filter.stage = options.stage; stockFilter.stage = options.stage; }
    const financeDate = { $gte: start, $lt: endExclusive };
    const [movementGroups, stockTotals, processingGroups, movementCount, purchaseGroups, saleGroups, purchasePaymentGroups, salePaymentGroups] = await Promise.all([
      this.movements.aggregate([{ $match: filter }, { $group: { _id: { type: '$movementType', direction: '$direction' }, quantityKg: { $sum: '$quantity' }, count: { $sum: 1 }, acquisitionValuePaise: { $sum: '$acquisitionValuePaise' } } }]).exec(),
      this.stock.aggregate([{ $match: stockFilter }, { $group: { _id: null, quantityKg: { $sum: '$currentTonnageKg' }, valuePaise: { $sum: { $multiply: ['$currentTonnageKg', { $multiply: ['$averageInwardCostPerKgRupees', 100] }] } } } }]).exec(),
      this.processingBatches.aggregate([{ $match: { ...scope, createdAt: { $gte: start, $lt: endExclusive } } }, { $group: { _id: null, inputKg: { $sum: '$inputKg' }, outputKg: { $sum: '$outputKg' }, lossKg: { $sum: '$processingLossKg' }, expensePaise: { $sum: '$processingExpensePaise' } } }]).exec(),
      this.movements.countDocuments(filter).exec(),
      this.inwardVouchers.aggregate([
        { $match: { ...scope, createdAt: financeDate, channel: { $in: ['YARD_WALK_IN', 'B2B_COMMERCIAL'] }, status: 'RECEIVED_VERIFIED' } },
        { $group: { _id: null, purchaseCount: { $sum: 1 }, purchasedKg: { $sum: '$totalNetKg' }, purchaseValuePaise: { $sum: { $cond: [{ $gt: ['$grandTotalPaise', 0] }, '$grandTotalPaise', { $multiply: ['$grandTotalRupees', 100] }] } }, paidPaise: { $sum: '$paidAmountPaise' }, outstandingPayablePaise: { $sum: '$outstandingPayablePaise' }, pendingReconciliationPaise: { $sum: { $cond: [{ $eq: ['$paymentStatus', 'PENDING_RECONCILIATION'] }, { $ifNull: ['$pendingPaymentPaise', 0] }, 0] } } } },
      ]).exec(),
      this.yardSales.aggregate([
        { $match: { ...scope, createdAt: financeDate, status: 'CONFIRMED' } },
        { $group: { _id: null, confirmedSales: { $sum: 1 }, salesValuePaise: { $sum: '$totalPaise' }, outstandingReceivablePaise: { $sum: '$outstandingReceivablePaise' }, costOfGoodsSoldPaise: { $sum: '$costOfGoodsSoldPaise' }, grossMarginPaise: { $sum: '$grossMarginPaise' } } },
      ]).exec(),
      this.purchasePayments.aggregate([
        { $match: { ...scope, createdAt: financeDate } },
        { $group: { _id: '$status', amountPaise: { $sum: '$amountPaise' }, count: { $sum: 1 } } },
      ]).exec(),
      this.salePayments.aggregate([
        { $match: { ...scope, createdAt: financeDate } },
        { $group: { _id: '$status', amountPaise: { $sum: '$amountPaise' }, count: { $sum: 1 } } },
      ]).exec(),
    ]);
    const sum = (types: string[], direction?: string) => movementGroups.filter((row) => types.includes(String(row._id.type)) && (!direction || row._id.direction === direction)).reduce((total, row) => total + Number(row.quantityKg || 0), 0);
    const movementTotals = movementGroups.map((row) => ({ movementType: row._id.type, direction: row._id.direction, quantityKg: Number(row.quantityKg || 0), count: Number(row.count || 0), acquisitionValuePaise: Number(row.acquisitionValuePaise || 0) }));
    const paymentTotals = (groups: Array<{ _id: string; amountPaise: number; count: number }>) => Object.fromEntries(groups.map((row) => [row._id, { amountPaise: Number(row.amountPaise || 0), count: Number(row.count || 0) }]));
    const baselineLineFilter = (line: Record<string, unknown>) => (!options.productId || String(line.productId) === options.productId)
      && (!options.categoryId || String(line.categoryId) === options.categoryId)
      && (!options.yardId || String(line.yardId) === options.yardId)
      && (!options.binId || String(line.binId) === options.binId)
      && (!options.stage || String(line.classification) === options.stage);
    let opening: { stockKg: number | null; acquisitionValuePaise: number | null; status: string; reason: string } = {
      stockKg: null, acquisitionValuePaise: null, status: 'UNVERIFIED_LEGACY_BASELINE',
      reason: selectedDivisionId ? 'No certified opening-stock baseline exists for this Service Location.' : 'Select one Service Location; baselines are location-specific.',
    };
    let periodClosing: { stockKg: number | null; acquisitionValuePaise: number | null; effectiveAt: string | null } = { stockKg: null, acquisitionValuePaise: null, effectiveAt: null };
    if (baseline && start >= new Date(baseline.effectiveAt)) {
      const openingLines = (baseline.lines as unknown as Array<Record<string, unknown>>).filter(baselineLineFilter);
      const baseKg = openingLines.reduce((sum, line) => sum + Number(line.quantityKg || 0), 0);
      const baseValue = openingLines.reduce((sum, line) => sum + Number(line.acquisitionValuePaise || 0), 0);
      const openingMovement = await this.movementBalanceDelta(scope, new Date(baseline.effectiveAt), start, options);
      opening = { stockKg: Math.round((baseKg + openingMovement.quantityKg) * 1000) / 1000, acquisitionValuePaise: Math.round(baseValue + openingMovement.valuePaise), status: 'CERTIFIED_BASELINE', reason: `Opening amount is derived from ${baseline.baselineCode} plus persisted ledger movements after ${new Date(baseline.effectiveAt).toISOString()}.` };
      const closingMovement = await this.movementBalanceDelta(scope, start, endExclusive, options);
      periodClosing = { stockKg: Math.round((Number(opening.stockKg) + closingMovement.quantityKg) * 1000) / 1000, acquisitionValuePaise: Math.round(Number(opening.acquisitionValuePaise) + closingMovement.valuePaise), effectiveAt: endExclusive.toISOString() };
    } else if (baseline) {
      opening = { stockKg: null, acquisitionValuePaise: null, status: 'BASELINE_AFTER_PERIOD_START', reason: `The certified baseline (${baseline.baselineCode}) is later than the requested period start; earlier balances are not inferred.` };
    }
    return {
      period: { from: options.from || null, to: options.to || null },
      current: { closingStockKg: Number(stockTotals[0]?.quantityKg || 0), acquisitionValuePaise: Math.round(Number(stockTotals[0]?.valuePaise || 0)), asOf: new Date().toISOString() },
      opening,
      periodClosing,
      certifiedBaseline: baseline ? { id: String(baseline._id), code: baseline.baselineCode, effectiveAt: baseline.effectiveAt, lineCount: baseline.lineCount, totalQuantityKg: baseline.totalQuantityKg, totalAcquisitionValuePaise: baseline.totalAcquisitionValuePaise, ageStatus: 'UNKNOWN_LEGACY_AGE' } : null,
      flows: {
        purchasedInwardKg: sum(['PURCHASE_INWARD']), saleOutwardKg: sum(['SALE_OUTWARD']), saleReturnsKg: sum(['SALE_RETURN_INWARD']),
        adjustmentInKg: sum(['ADJUSTMENT'], 'IN'), adjustmentOutKg: sum(['ADJUSTMENT'], 'OUT'), countVarianceInKg: sum(['COUNT_RECONCILIATION'], 'IN'), countVarianceOutKg: sum(['COUNT_RECONCILIATION'], 'OUT'),
        internalTransferKg: sum(['BIN_ALLOCATION', 'BIN_TRANSFER', 'YARD_TRANSFER', 'CLASSIFICATION_CHANGE']),
        processingInputKg: Number(processingGroups[0]?.inputKg || 0), processingOutputKg: Number(processingGroups[0]?.outputKg || 0), processingLossKg: Number(processingGroups[0]?.lossKg || 0), processingExpensePaise: Number(processingGroups[0]?.expensePaise || 0),
      },
      movementTotals, movementCount,
      finance: {
        purchases: purchaseGroups[0] ?? { purchaseCount: 0, purchasedKg: 0, purchaseValuePaise: 0, paidPaise: 0, outstandingPayablePaise: 0, pendingReconciliationPaise: 0 },
        sales: saleGroups[0] ?? { confirmedSales: 0, salesValuePaise: 0, outstandingReceivablePaise: 0, costOfGoodsSoldPaise: 0, grossMarginPaise: 0 },
        purchasePayments: paymentTotals(purchasePaymentGroups),
        salePayments: paymentTotals(salePaymentGroups),
        source: 'YARD_WALK_IN_AND_B2B_VOUCHERS_AND_CONFIRMED_YARD_SALES',
      },
      dataQuality: 'Opening balances are intentionally omitted for unverified legacy baselines; internal transfers are reported separately and are not added to purchases or sales.',
    };
  }

  async detailedInventoryReport(scope: object, options: { from?: string; to?: string; groupBy?: string; productId?: string; categoryId?: string; yardId?: string; binId?: string; stage?: string; page?: number; limit?: number }) {
    const groupBy = options.groupBy || 'product';
    const group = this.reportDimension(groupBy);
    const page = Math.max(1, Math.floor(options.page ?? 1));
    const limit = Math.min(5000, Math.max(1, Math.floor(options.limit ?? 25)));
    const filter = this.reportFilters(scope, options);
    const stockFilter: Record<string, unknown> = { ...scope };
    const idFilters: Array<[ 'productId' | 'categoryId' | 'yardId' | 'binId', string | undefined ]> = [['productId', options.productId], ['categoryId', options.categoryId], ['yardId', options.yardId], ['binId', options.binId]];
    for (const [key, value] of idFilters) if (value) stockFilter[key] = this.objectId(value, key);
    if (options.stage) { if (!STAGES.includes(options.stage as StockStage)) throw new BadRequestException('Invalid inventory classification filter.'); stockFilter.stage = options.stage; }
    const from = options.from ? new Date(`${options.from}T00:00:00.000Z`) : new Date(0);
    const to = options.to ? new Date(new Date(`${options.to}T00:00:00.000Z`).getTime() + 86400000) : new Date(Date.now() + 86400000);
    if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || to <= from) throw new BadRequestException('Choose a valid report date range.');
    const movementFilter = { ...filter, createdAt: { $gte: from, $lt: to } };
    const saleFilter = { ...filter, status: 'CONFIRMED', confirmedAt: { $gte: from, $lt: to } };
    const [stockResult, movementResult, saleResult] = await Promise.all([
      this.stock.aggregate([
        { $match: stockFilter },
        { $group: { _id: group.id, dimensionName: { $first: group.stockName }, quantityKg: { $sum: '$currentTonnageKg' }, acquisitionValuePaise: { $sum: { $round: [{ $multiply: [{ $multiply: ['$currentTonnageKg', 1000] }, { $multiply: ['$averageInwardCostPerKgRupees', 100] }] }, 0] } }, balanceCount: { $sum: 1 } } },
        { $sort: { dimensionName: 1, _id: 1 } }, { $facet: { rows: [{ $skip: (page - 1) * limit }, { $limit: limit }, { $project: { _id: 0, dimensionId: { $toString: '$_id' }, dimensionName: 1, quantityKg: 1, acquisitionValuePaise: 1, balanceCount: 1 } }], count: [{ $count: 'total' }], totals: [{ $group: { _id: null, quantityKg: { $sum: '$quantityKg' }, acquisitionValuePaise: { $sum: '$acquisitionValuePaise' }, balanceCount: { $sum: '$balanceCount' } } }] } },
      ]).exec(),
      this.movements.aggregate([
        { $match: movementFilter },
        { $group: { _id: { dimension: group.movementId, movementType: '$movementType', direction: '$direction' }, dimensionName: { $first: group.movementName }, quantityKg: { $sum: '$quantity' }, valuePaise: { $sum: '$acquisitionValuePaise' }, count: { $sum: 1 } } },
        { $sort: { dimensionName: 1, '_id.movementType': 1 } }, { $facet: { rows: [{ $skip: (page - 1) * limit }, { $limit: limit }, { $project: { _id: 0, dimensionId: { $toString: '$_id.dimension' }, dimensionName: 1, movementType: '$_id.movementType', direction: '$_id.direction', quantityKg: 1, valuePaise: 1, count: 1 } }], count: [{ $count: 'total' }], totals: [{ $group: { _id: null, quantityKg: { $sum: '$quantityKg' }, valuePaise: { $sum: '$valuePaise' }, count: { $sum: '$count' } } }] } },
      ]).exec(),
      this.yardSales.aggregate([
        { $match: saleFilter }, { $unwind: '$lines' },
        ...this.saleLineFilterStages(options),
        { $group: { _id: group.saleId, dimensionName: { $first: group.saleName }, quantityKg: { $sum: '$lines.quantityKg' }, salesPaise: { $sum: { $add: ['$lines.lineSubtotalPaise', '$lines.taxPaise'] } }, cogsPaise: { $sum: '$lines.costOfGoodsSoldPaise' }, marginPaise: { $sum: { $subtract: [{ $add: ['$lines.lineSubtotalPaise', '$lines.taxPaise'] }, '$lines.costOfGoodsSoldPaise'] } }, lineCount: { $sum: 1 } } },
        { $sort: { dimensionName: 1, _id: 1 } }, { $facet: { rows: [{ $skip: (page - 1) * limit }, { $limit: limit }, { $project: { _id: 0, dimensionId: { $toString: '$_id' }, dimensionName: 1, quantityKg: 1, salesPaise: 1, cogsPaise: 1, marginPaise: 1, lineCount: 1 } }], count: [{ $count: 'total' }], totals: [{ $group: { _id: null, quantityKg: { $sum: '$quantityKg' }, salesPaise: { $sum: '$salesPaise' }, cogsPaise: { $sum: '$cogsPaise' }, marginPaise: { $sum: '$marginPaise' }, lineCount: { $sum: '$lineCount' } } }] } },
      ]).exec(),
    ]);
    const ageReport = await this.stock.aggregate([
      { $match: stockFilter },
      { $set: { __ageKnownGrams: { $sum: { $map: { input: { $ifNull: ['$ageCohorts', []] }, as: 'cohort', in: '$$cohort.remainingGrams' } } } } },
      { $set: { __ageRows: { $concatArrays: [
        { $ifNull: ['$ageCohorts', []] },
        { $cond: [
          { $gt: [{ $subtract: [{ $multiply: ['$currentTonnageKg', 1000] }, '$__ageKnownGrams'] }, 0] },
          [{ ageKnown: false, receivedAt: null, remainingGrams: { $subtract: [{ $multiply: ['$currentTonnageKg', 1000] }, '$__ageKnownGrams'] } }],
          [],
        ] },
      ] } } },
      { $unwind: '$__ageRows' },
      { $match: { '__ageRows.remainingGrams': { $gt: 0 } } },
      { $set: { __ageDays: { $max: [0, { $dateDiff: { startDate: { $dateTrunc: { date: { $ifNull: ['$__ageRows.receivedAt', '$$NOW'] }, unit: 'day', timezone: 'UTC' } }, endDate: { $dateTrunc: { date: '$$NOW', unit: 'day', timezone: 'UTC' } }, unit: 'day' } }] } } },
      { $set: { ageBucket: { $switch: { branches: [
        { case: { $ne: ['$__ageRows.ageKnown', true] }, then: 'UNKNOWN' },
        { case: { $lte: ['$__ageDays', 30] }, then: '0-30' },
        { case: { $lte: ['$__ageDays', 60] }, then: '31-60' },
        { case: { $lte: ['$__ageDays', 90] }, then: '61-90' },
      ], default: '91+' } } } },
      { $group: { _id: { dimension: group.id, bucket: '$ageBucket' }, dimensionName: { $first: group.stockName }, quantityKg: { $sum: { $divide: ['$__ageRows.remainingGrams', 1000] } }, estimatedAcquisitionValuePaise: { $sum: { $round: [{ $multiply: [{ $divide: ['$__ageRows.remainingGrams', 1000] }, { $multiply: ['$averageInwardCostPerKgRupees', 100] }] }, 0] } } } },
      { $sort: { dimensionName: 1, '_id.bucket': 1 } },
      { $facet: {
        rows: [{ $skip: (page - 1) * limit }, { $limit: limit }, { $project: { _id: 0, dimensionId: { $toString: '$_id.dimension' }, dimensionName: 1, ageBucket: '$_id.bucket', quantityKg: 1, estimatedAcquisitionValuePaise: 1 } }],
        count: [{ $count: 'total' }],
        totals: [{ $group: { _id: null, quantityKg: { $sum: '$quantityKg' }, estimatedAcquisitionValuePaise: { $sum: '$estimatedAcquisitionValuePaise' } } }],
      } },
    ]).exec();
    const unpack = (result: Array<{ rows?: unknown[]; count?: Array<{ total: number }>; totals?: Array<Record<string, number>> }>) => ({ rows: result[0]?.rows ?? [], total: Number(result[0]?.count?.[0]?.total || 0), totals: result[0]?.totals?.[0] ?? {}, page, limit });
    return { groupBy, currentStock: unpack(stockResult), movements: unpack(movementResult), confirmedSales: unpack(saleResult), stockAging: unpack(ageReport), period: { from: options.from || null, to: options.to || null }, moneyUnit: 'PAISE', quantityUnit: 'KG', agingValuationBasis: 'Current weighted-average cost; age allocation is physical traceability only.' };
  }

  async inventoryReportCsv(scope: object, options: Parameters<YardInventoryService['detailedInventoryReport']>[1] & { dataset?: string }) {
    if (!['stock', 'movements', 'sales', 'aging'].includes(String(options.dataset))) throw new BadRequestException('Choose a stock, movements, sales or aging export.');
    const result = await this.detailedInventoryReport(scope, { ...options, page: 1, limit: 5000 });
    const selected = options.dataset === 'stock' ? result.currentStock : options.dataset === 'movements' ? result.movements : options.dataset === 'aging' ? result.stockAging : result.confirmedSales;
    if (selected.total > 5000) throw new BadRequestException('This export exceeds 5,000 grouped rows. Add filters before exporting.');
    const rows = selected.rows as Array<Record<string, unknown>>;
    const headers = rows.length ? Object.keys(rows[0]) : options.dataset === 'stock' ? ['dimensionId', 'dimensionName', 'quantityKg', 'acquisitionValuePaise', 'balanceCount'] : options.dataset === 'sales' ? ['dimensionId', 'dimensionName', 'quantityKg', 'salesPaise', 'cogsPaise', 'marginPaise', 'lineCount'] : options.dataset === 'aging' ? ['dimensionId', 'dimensionName', 'ageBucket', 'quantityKg', 'estimatedAcquisitionValuePaise'] : ['dimensionId', 'dimensionName', 'movementType', 'direction', 'quantityKg', 'valuePaise', 'count'];
    const quote = (value: unknown) => `"${String(value ?? '').replace(/"/g, '""')}"`;
    const totals = selected.totals as Record<string, unknown>;
    const totalRow = Object.fromEntries(headers.map((key) => [key, key === 'dimensionName' ? 'TOTAL' : totals[key] ?? '']));
    return [headers.map(quote).join(','), ...rows.map((row) => headers.map((key) => quote(row[key])).join(',')), headers.map((key) => quote(totalRow[key])).join(',')].join('\r\n');
  }

  async createCountSession(input: { requestId: string; divisionId: string; binId: string; assignedEmployeeUserId: string; includeProductIds?: string[] }, actor: YardActor, scope: Record<string, unknown>) {
    const division = await this.activeDivision(input.divisionId);
    if (!this.locationInScope(scope, String(division._id))) throw new ForbiddenException('This Service Location is outside your access scope.');
    const requestId = this.requiredText(input.requestId, 'Count request ID', 80);
    if (!/^[a-f\d-]{36}$/i.test(requestId)) throw new BadRequestException('A valid count request UUID is required.');
    const binId = this.objectId(input.binId, 'bin');
    const bin = await this.bins.findOne({ _id: String(binId), divisionId: String(division._id), isActive: true }).lean().exec();
    if (!bin) throw new NotFoundException('Active count bin was not found in the selected Service Location.');
    const yard = await this.yards.findOne({ _id: String(bin.yardId), divisionId: String(division._id), isActive: true }).lean().exec();
    if (!yard) throw new NotFoundException('Active parent yard was not found.');
    this.assertStaffAccess(actor, yard.authorizedStaffUserIds ?? []);
    this.assertStaffAccess(actor, bin.authorizedStaffUserIds ?? []);
    const employeeUserId = this.objectId(input.assignedEmployeeUserId, 'assigned employee');
    const employee = await this.employees.findOne({ userId: String(employeeUserId), divisionId: String(division._id), status: EmployeeStatus.APPROVED }).lean().exec();
    if (!employee) throw new BadRequestException('Count assignments require an approved employee assigned to this Service Location.');
    const stocks = await this.stock.find({ divisionId: String(division._id), yardId: String(yard._id), binId: String(bin._id), currentTonnageKg: { $gt: 0 } }).lean().exec();
    const requestedProducts = Array.isArray(input.includeProductIds) ? input.includeProductIds : [];
    const stockKeys = new Set(stocks.map((row) => `${String(row.productId)}:${String(row.stage)}`));
    const lines: Record<string, unknown>[] = [];
    for (const row of stocks) {
      if (!row.productId) continue;
      const product = await this.products.findById(row.productId).lean().exec();
      const category = product ? await this.categories.findById(product.categoryId).lean().exec() : null;
      if (!product || !category || (product.pricingModel ?? 'FIXED_PER_KG') !== 'FIXED_PER_KG') continue;
      const lineKey = `${String(product._id)}:${String(row.stage)}`;
      lines.push({ movementRequestId: randomUUID(), lineKey, productId: product._id, categoryId: product.categoryId, productNameSnapshot: product.name, categoryNameSnapshot: category.name, classification: row.stage, expectedKg: Number(row.currentTonnageKg), countedKg: null, costBasisPaisePerKg: Math.max(0, Math.round(Number(row.averageInwardCostPerKgRupees || 0) * 100)), varianceKg: null, varianceValuePaise: null, investigationNote: null });
    }
    for (const productIdValue of requestedProducts) {
      const productId = this.objectId(productIdValue, 'count product');
      const product = await this.products.findOne({ _id: String(productId), isActive: true, archivedAt: null }).lean().exec();
      if (!product || (product.pricingModel ?? 'FIXED_PER_KG') !== 'FIXED_PER_KG') throw new BadRequestException('Count sessions accept active KG-priced products only.');
      if (!this.binAllows(bin, String(product.categoryId), String(product._id))) throw new ForbiddenException('Product is not permitted in the selected bin.');
      const category = await this.categories.findById(product.categoryId).lean().exec();
      if (!category) throw new NotFoundException('Count product category was not found.');
      const lineKey = `${String(product._id)}:RAW_UNSORTED`;
      if (stockKeys.has(lineKey)) continue;
      lines.push({ movementRequestId: randomUUID(), lineKey, productId: product._id, categoryId: product.categoryId, productNameSnapshot: product.name, categoryNameSnapshot: category.name, classification: 'RAW_UNSORTED', expectedKg: 0, countedKg: null, costBasisPaisePerKg: 0, varianceKg: null, varianceValuePaise: null, investigationNote: null });
      stockKeys.add(lineKey);
    }
    if (!lines.length) throw new BadRequestException('The selected bin has no countable KG products. Add a product to include for zero-stock verification.');
    lines.sort((left, right) => String(left.lineKey).localeCompare(String(right.lineKey)));
    const payloadHash = this.hash({ divisionId: String(division._id), binId: String(bin._id), assignedEmployeeUserId: String(employeeUserId), lines: lines.map((line) => line.lineKey) });
    const prior = await this.countSessions.findOne({ requestId }).lean().exec();
    if (prior) return this.sameCountRequest(prior, payloadHash, actor);
    const sessionCode = `CNT-${Date.now().toString(36).toUpperCase()}-${requestId.slice(0, 6).toUpperCase()}`;
    try {
      return await this.runAtomic(async (session) => {
        const activeBin = await this.bins.findOne({ _id: String(bin._id), divisionId: String(division._id), isActive: true }).session(session).lean().exec();
        const activeEmployee = await this.employees.findOne({ userId: String(employeeUserId), divisionId: String(division._id), status: EmployeeStatus.APPROVED }).session(session).lean().exec();
        if (!activeBin || !activeEmployee) throw new ConflictException('The assigned employee or count bin changed before the count session was created.');
        const [saved] = await this.countSessions.create([{
          divisionId: String(division._id), yardId: String(yard._id), binId: String(bin._id), requestId, payloadHash, sessionCode,
          assignedEmployeeUserId: String(employeeUserId), assignedEmployeeNameSnapshot: employee.fullName, status: 'DRAFT', lines,
          expectedTotalKg: lines.reduce((total, line) => total + Number(line.expectedKg), 0), approvalRequired: false,
          createdById: actor.userId,
        }], { session, ordered: true });
        await this.audit(session, actor, 'YARD_COUNT_SESSION_CREATED', 'YardCountSession', String(saved._id), { divisionId: String(division._id), binId: String(bin._id), assignedEmployeeUserId: String(employeeUserId), lineCount: lines.length });
        return saved;
      });
    } catch (error) {
      if ((error as { code?: number })?.code === 11000) {
        const saved = await this.countSessions.findOne({ requestId }).lean().exec();
        if (saved) return this.sameCountRequest(saved, payloadHash, actor);
      }
      throw error;
    }
  }

  async submitCountSession(id: string, input: { counts: Array<{ lineKey: string; countedKg: number; note?: string }>; notes?: string }, actor: YardActor, scope: Record<string, unknown>) {
    const notes = this.optionalText(input.notes, 1000);
    return this.runAtomic(async (session) => {
      const count = await this.countSessions.findOne({ _id: this.objectId(id, 'count session'), ...scope }).session(session).exec();
      if (!count || !['DRAFT', 'REJECTED'].includes(count.status)) throw new ConflictException('Only a new or rejected count session can be submitted.');
      if (!['YARD_MANAGER', 'EMPLOYEE'].includes(String(actor.staffRole))) throw new ForbiddenException('Your role cannot submit a physical count.');
      if (actor.staffRole === 'EMPLOYEE') {
        if (String(count.assignedEmployeeUserId) !== actor.userId) throw new ForbiddenException('This count session is assigned to another employee.');
        const profile = await this.employees.findOne({ userId: actor.userId, divisionId: String(count.divisionId), status: EmployeeStatus.APPROVED }).session(session).lean().exec();
        if (!profile) throw new ForbiddenException('Only an approved employee assigned to the session Service Location can submit its count.');
      }
      if (!Array.isArray(input.counts) || input.counts.length !== count.lines.length) throw new BadRequestException('Submit one physical count for every session line.');
      const submitted = new Map(input.counts.map((line) => [line.lineKey, line]));
      if (submitted.size !== count.lines.length) throw new BadRequestException('Count lines must be unique and match the assigned session.');
      let countedTotalKg = 0; let varianceValuePaise = 0; let grossVarianceKg = 0; let grossVarianceValuePaise = 0;
      for (const line of count.lines as unknown as Array<Record<string, unknown>>) {
        const submittedLine = submitted.get(String(line.lineKey));
        if (!submittedLine) throw new BadRequestException('A submitted count line does not match the assigned session.');
        const countedKg = this.kg(submittedLine.countedKg, 'Physical count');
        const varianceKg = countedKg - Number(line.expectedKg);
        const varianceValue = Math.round((Math.round(varianceKg * 1000) * Number(line.costBasisPaisePerKg)) / 1000);
        line.countedKg = countedKg; line.varianceKg = varianceKg; line.varianceValuePaise = varianceValue; line.investigationNote = this.optionalText(submittedLine.note, 500);
        countedTotalKg += countedKg; varianceValuePaise += varianceValue; grossVarianceKg += Math.abs(varianceKg); grossVarianceValuePaise += Math.abs(varianceValue);
      }
      const varianceKg = countedTotalKg - Number(count.expectedTotalKg);
      count.countedTotalKg = countedTotalKg; count.varianceKg = varianceKg; count.varianceValuePaise = varianceValuePaise;
      count.grossVarianceKg = grossVarianceKg; count.grossVarianceValuePaise = grossVarianceValuePaise;
      count.approvalRequired = grossVarianceKg > 0 || grossVarianceValuePaise > 0;
      count.countNotes = notes; count.status = 'SUBMITTED'; count.submittedById = actor.userId; count.submittedAt = new Date();
      count.rejectedById = null; count.rejectionReason = null; count.approvedById = null; count.approvedAt = null; count.approvalReason = null;
      await count.save({ session });
      await this.audit(session, actor, 'YARD_COUNT_SESSION_SUBMITTED', 'YardCountSession', String(count._id), { divisionId: String(count.divisionId), expectedKg: count.expectedTotalKg, countedKg: countedTotalKg, varianceKg, varianceValuePaise, grossVarianceKg, grossVarianceValuePaise, approvalRequired: count.approvalRequired });
      return count;
    });
  }

  async approveCountSession(id: string, reasonInput: unknown, actor: YardActor, scope: Record<string, unknown>) {
    if (!['ACCOUNTANT', 'SUPER_ADMIN'].includes(String(actor.staffRole))) throw new ForbiddenException('Only an Accountant or Super Admin may approve a significant inventory variance.');
    const reason = this.requiredText(reasonInput, 'Approval reason', 500);
    return this.runAtomic(async (session) => {
      const count = await this.countSessions.findOne({ _id: this.objectId(id, 'count session'), ...scope }).session(session).exec();
      if (!count || count.status !== 'SUBMITTED' || !count.approvalRequired) throw new ConflictException('Only a submitted count requiring approval can be approved.');
      count.status = 'APPROVED'; count.approvedById = actor.userId; count.approvedAt = new Date(); count.approvalReason = reason; await count.save({ session });
      await this.audit(session, actor, 'YARD_COUNT_SESSION_APPROVED', 'YardCountSession', String(count._id), { divisionId: String(count.divisionId), varianceKg: count.varianceKg, varianceValuePaise: count.varianceValuePaise, reason });
      return count;
    });
  }

  async rejectCountSession(id: string, reasonInput: unknown, actor: YardActor, scope: Record<string, unknown>) {
    if (!['ACCOUNTANT', 'SUPER_ADMIN'].includes(String(actor.staffRole))) throw new ForbiddenException('Only an Accountant or Super Admin may reject a significant inventory variance.');
    const reason = this.requiredText(reasonInput, 'Rejection reason', 500);
    return this.runAtomic(async (session) => {
      const count = await this.countSessions.findOne({ _id: this.objectId(id, 'count session'), ...scope }).session(session).exec();
      if (!count || count.status !== 'SUBMITTED') throw new ConflictException('Only a submitted count can be rejected.');
      count.status = 'REJECTED'; count.rejectedById = actor.userId; count.rejectionReason = reason; await count.save({ session });
      await this.audit(session, actor, 'YARD_COUNT_SESSION_REJECTED', 'YardCountSession', String(count._id), { divisionId: String(count.divisionId), reason });
      return count;
    });
  }

  async finalizeCountSession(id: string, actor: YardActor, scope: Record<string, unknown>) {
    return this.runAtomic(async (session) => {
      const count = await this.countSessions.findOne({ _id: this.objectId(id, 'count session'), ...scope }).session(session).exec();
      if (!count || !['SUBMITTED', 'APPROVED'].includes(count.status)) throw new ConflictException('Only a submitted or approved count can be finalized.');
      if (count.approvalRequired && count.status !== 'APPROVED') throw new ForbiddenException('A significant variance must be approved before stock is adjusted.');
      const bin = await this.bins.findOne({ _id: String(count.binId), divisionId: String(count.divisionId), isActive: true }).session(session).lean().exec();
      if (!bin) throw new ConflictException('Count bin is no longer active.');
      const yard = await this.yards.findOne({ _id: String(count.yardId), divisionId: String(count.divisionId), isActive: true }).session(session).lean().exec();
      if (!yard) throw new ConflictException('Count yard is no longer active.');
      this.assertStaffAccess(actor, yard.authorizedStaffUserIds ?? []); this.assertStaffAccess(actor, bin.authorizedStaffUserIds ?? []);
      for (const line of count.lines as unknown as Array<Record<string, unknown>>) {
        if (line.countedKg == null) throw new ConflictException('Count session has unsubmitted lines.');
        const currentStock = await this.stock.findOne(this.balanceFilter(String(count.divisionId), String(line.productId), String(line.classification) as StockStage, bin)).session(session).lean().exec();
        const currentKg = Number(currentStock?.currentTonnageKg || 0);
        if (Math.round(currentKg * 1000) !== Math.round(Number(line.expectedKg) * 1000)) throw new ConflictException('Inventory changed after this physical count began. Create a fresh count session before adjusting stock.');
        if (Number(line.varianceKg) === 0) continue;
        await this.applyMovement({
          requestId: String(line.movementRequestId), movementType: 'COUNT_RECONCILIATION', divisionId: String(count.divisionId), productId: String(line.productId),
          countedQuantityKg: Number(line.countedKg), fromBinId: String(count.binId), toBinId: String(count.binId), fromStage: String(line.classification) as StockStage,
          toStage: String(line.classification) as StockStage, reason: `Physical count ${count.sessionCode}: ${count.countNotes || 'variance approved'}`,
        }, actor, session);
      }
      count.status = 'FINALIZED'; count.finalizedById = actor.userId; count.finalizedAt = new Date(); await count.save({ session });
      await this.audit(session, actor, 'YARD_COUNT_SESSION_FINALIZED', 'YardCountSession', String(count._id), { divisionId: String(count.divisionId), varianceKg: count.varianceKg, varianceValuePaise: count.varianceValuePaise, lineCount: count.lines.length });
      return count;
    });
  }

  async createYard(input: { divisionId: string; code: string; name: string; capacityKg: number; authorizedStaffUserIds?: string[] }, actor: YardActor) {
    const division = await this.activeDivision(input.divisionId);
    const code = this.requiredText(input.code, 'Yard code', 24).toUpperCase();
    const name = this.requiredText(input.name, 'Yard name', 100);
    const capacityKg = this.kg(input.capacityKg, 'Yard capacity', false);
    const staffIds = await this.validateLocationStaff(input.authorizedStaffUserIds ?? [], String(division._id));
    return this.runAtomic(async (session) => {
      const [yard] = await this.yards.create([{ divisionId: String(division._id), code, name, capacityKg, authorizedStaffUserIds: staffIds, isActive: true }], { session, ordered: true });
      await this.audit(session, actor, 'YARD_CREATED', 'YardLocation', String(yard._id), { divisionId: String(division._id), code, capacityKg });
      return yard;
    });
  }

  async updateYard(id: string, patch: { name?: string; capacityKg?: number; isActive?: boolean; authorizedStaffUserIds?: string[] }, actor: YardActor) {
    const yard = await this.yards.findById(this.objectId(id, 'yard')).lean().exec();
    if (!yard) throw new NotFoundException('Yard not found.');
    this.assertStaffAccess(actor, yard.authorizedStaffUserIds ?? []);
    const before = { name: yard.name, capacityKg: yard.capacityKg, isActive: yard.isActive, authorizedStaffUserIds: yard.authorizedStaffUserIds?.map(String) ?? [] };
    const next = { ...before };
    if (patch.name !== undefined) next.name = this.requiredText(patch.name, 'Yard name', 100);
    if (patch.capacityKg !== undefined) next.capacityKg = this.kg(patch.capacityKg, 'Yard capacity', false);
    if (patch.isActive !== undefined) next.isActive = patch.isActive;
    if (patch.authorizedStaffUserIds !== undefined) next.authorizedStaffUserIds = await this.validateLocationStaff(patch.authorizedStaffUserIds, String(yard.divisionId));
    if (next.capacityKg < yard.currentKg) throw new BadRequestException('Yard capacity cannot be lower than its current stock.');
    return this.runAtomic(async (session) => {
      const current = await this.yards.findOne({ _id: yard._id, divisionId: String(yard.divisionId) }).session(session).lean().exec();
      if (!current) throw new NotFoundException('Yard not found.');
      if (next.capacityKg < current.currentKg) throw new BadRequestException('Yard capacity cannot be lower than its current stock.');
      const configuredBinCapacity = await this.bins.aggregate([{ $match: { yardId: yard._id } }, { $group: { _id: null, capacityKg: { $sum: '$capacityKg' } } }]).session(session).exec();
      if (next.capacityKg < Number(configuredBinCapacity[0]?.capacityKg ?? 0)) throw new BadRequestException('Yard capacity cannot be lower than configured bin capacity.');
      if (!next.isActive && current.currentKg > 0) throw new ConflictException('Move all stock before deactivating this yard.');
      const versionFilter = current.configurationVersion == null ? { $or: [{ configurationVersion: { $exists: false } }, { configurationVersion: 0 }] } : { configurationVersion: current.configurationVersion };
      const saved = await this.yards.findOneAndUpdate({ _id: yard._id, divisionId: String(yard.divisionId), ...versionFilter }, { $set: next, $inc: { configurationVersion: 1 } }, { new: true, runValidators: true, session }).lean().exec();
      if (!saved) throw new NotFoundException('Yard changed while it was being updated.');
      await this.audit(session, actor, 'YARD_UPDATED', 'YardLocation', String(yard._id), { before, after: next, divisionId: String(yard.divisionId) });
      return saved;
    });
  }

  async createBin(input: { divisionId: string; yardId: string; code: string; name: string; zoneName: string; stockArea: string; capacityKg: number; allowedCategoryIds?: string[]; allowedProductIds?: string[]; authorizedStaffUserIds?: string[] }, actor: YardActor) {
    const division = await this.activeDivision(input.divisionId);
    const yard = await this.yards.findOne({ _id: this.objectId(input.yardId, 'yard'), divisionId: String(division._id), isActive: true }).lean().exec();
    if (!yard) throw new NotFoundException('Active yard not found in this Service Location.');
    this.assertStaffAccess(actor, yard.authorizedStaffUserIds);
    const capacityKg = this.kg(input.capacityKg, 'Bin capacity', false);
    const [allowedCategoryIds, allowedProductIds] = await Promise.all([
      this.validateCatalogIds(input.allowedCategoryIds ?? [], 'category'),
      this.validateCatalogIds(input.allowedProductIds ?? [], 'product'),
    ]);
    const authorizedStaffUserIds = await this.validateLocationStaff(input.authorizedStaffUserIds ?? [], String(division._id));
    return this.runAtomic(async (session) => {
      const currentYard = await this.yards.findOne({ _id: yard._id, isActive: true }).session(session).lean().exec();
      if (!currentYard) throw new ConflictException('The parent yard was deactivated while the bin was being created.');
      const used = await this.bins.aggregate([{ $match: { yardId: yard._id } }, { $group: { _id: null, capacityKg: { $sum: '$capacityKg' } } }]).session(session).exec();
      if (Number(used[0]?.capacityKg ?? 0) + capacityKg > currentYard.capacityKg) throw new BadRequestException('The bin capacity exceeds the available configured yard capacity.');
      const versionFilter = currentYard.configurationVersion == null ? { $or: [{ configurationVersion: { $exists: false } }, { configurationVersion: 0 }] } : { configurationVersion: currentYard.configurationVersion };
      const lockedYard = await this.yards.updateOne({ _id: yard._id, ...versionFilter }, { $inc: { configurationVersion: 1 } }, { session });
      if (!lockedYard.matchedCount) throw new ConflictException('Yard configuration changed; reload and retry.');
      const [bin] = await this.bins.create([{
        divisionId: String(division._id), yardId: String(yard._id), code: this.requiredText(input.code, 'Bin code', 24).toUpperCase(),
        name: this.requiredText(input.name, 'Bin name', 100), zoneName: this.requiredText(input.zoneName, 'Zone', 80),
        stockArea: this.requiredText(input.stockArea, 'Stock area', 80), capacityKg, currentKg: 0,
        allowedCategoryIds, allowedProductIds, authorizedStaffUserIds, isActive: true,
      }], { session, ordered: true });
      await this.audit(session, actor, 'YARD_BIN_CREATED', 'YardBin', String(bin._id), { divisionId: String(division._id), yardId: String(yard._id), code: bin.code, capacityKg });
      return bin;
    });
  }

  async updateBin(id: string, patch: { name?: string; zoneName?: string; stockArea?: string; capacityKg?: number; isActive?: boolean; allowedCategoryIds?: string[]; allowedProductIds?: string[]; authorizedStaffUserIds?: string[] }, actor: YardActor) {
    const bin = await this.bins.findById(this.objectId(id, 'bin')).lean().exec();
    if (!bin) throw new NotFoundException('Storage bin not found.');
    const yard = await this.yards.findOne({ _id: bin.yardId, divisionId: bin.divisionId }).lean().exec();
    if (!yard) throw new NotFoundException('Parent yard not found.');
    this.assertStaffAccess(actor, yard.authorizedStaffUserIds ?? []);
    this.assertStaffAccess(actor, bin.authorizedStaffUserIds ?? []);
    const next: Record<string, unknown> = {};
    if (patch.name !== undefined) next.name = this.requiredText(patch.name, 'Bin name', 100);
    if (patch.zoneName !== undefined) next.zoneName = this.requiredText(patch.zoneName, 'Zone', 80);
    if (patch.stockArea !== undefined) next.stockArea = this.requiredText(patch.stockArea, 'Stock area', 80);
    if (patch.capacityKg !== undefined) next.capacityKg = this.kg(patch.capacityKg, 'Bin capacity', false);
    if (patch.isActive !== undefined) next.isActive = patch.isActive;
    if (patch.allowedCategoryIds !== undefined) next.allowedCategoryIds = await this.validateCatalogIds(patch.allowedCategoryIds, 'category');
    if (patch.allowedProductIds !== undefined) next.allowedProductIds = await this.validateCatalogIds(patch.allowedProductIds, 'product');
    if (patch.authorizedStaffUserIds !== undefined) next.authorizedStaffUserIds = await this.validateLocationStaff(patch.authorizedStaffUserIds, String(bin.divisionId));
    return this.runAtomic(async (session) => {
      const currentYard = await this.yards.findOne({ _id: yard._id }).session(session).lean().exec();
      if (!currentYard) throw new NotFoundException('Parent yard not found.');
      const currentBin = await this.bins.findById(bin._id).session(session).lean().exec();
      if (!currentBin) throw new NotFoundException('Storage bin not found.');
      const capacity = Number(next.capacityKg ?? currentBin.capacityKg);
      if (capacity < currentBin.currentKg) throw new BadRequestException('Bin capacity cannot be lower than its current stock.');
      if (next.isActive === false && currentBin.currentKg > 0) throw new ConflictException('Move all stock before deactivating this bin.');
      const siblings = await this.bins.aggregate([
        { $match: { yardId: yard._id, _id: { $ne: bin._id } } },
        { $group: { _id: null, capacityKg: { $sum: '$capacityKg' } } },
      ]).session(session).exec();
      if (Number(siblings[0]?.capacityKg ?? 0) + capacity > currentYard.capacityKg) throw new BadRequestException('Bin capacity exceeds the configured parent yard capacity.');
      const versionFilter = currentYard.configurationVersion == null ? { $or: [{ configurationVersion: { $exists: false } }, { configurationVersion: 0 }] } : { configurationVersion: currentYard.configurationVersion };
      const lockedYard = await this.yards.updateOne({ _id: yard._id, ...versionFilter }, { $inc: { configurationVersion: 1 } }, { session });
      if (!lockedYard.matchedCount) throw new ConflictException('Yard configuration changed; reload and retry.');
      const saved = await this.bins.findOneAndUpdate({ _id: bin._id, divisionId: bin.divisionId, currentKg: currentBin.currentKg }, { $set: next }, { new: true, runValidators: true, session }).lean().exec();
      if (!saved) throw new NotFoundException('Bin changed while it was being updated.');
      await this.audit(session, actor, 'YARD_BIN_UPDATED', 'YardBin', String(bin._id), { divisionId: String(bin.divisionId), before: { capacityKg: bin.capacityKg, currentKg: bin.currentKg, isActive: bin.isActive }, after: next });
      return saved;
    });
  }

  async applyMovement(input: {
    requestId: string; movementType: MovementType; divisionId: string; productId: string; quantityKg?: number; countedQuantityKg?: number;
    fromBinId?: string; toBinId?: string; fromStage?: StockStage; toStage?: StockStage; direction?: 'IN' | 'OUT'; reason: string;
  }, actor: YardActor, transactionSession?: ClientSession) {
    const requestId = this.requiredText(input.requestId, 'Request ID', 80);
    if (!/^[a-f\d-]{36}$/i.test(requestId)) throw new BadRequestException('A valid movement request ID is required.');
    const division = await this.activeDivision(input.divisionId);
    const productId = this.objectId(input.productId, 'product');
    const product = await this.products.findById(productId).lean().exec();
    if (!product) throw new NotFoundException('Catalog product not found.');
    const category = await this.categories.findById(product.categoryId).lean().exec();
    if (!category) throw new NotFoundException('Product category not found.');
    const type = input.movementType;
    if (!['BIN_ALLOCATION', 'BIN_TRANSFER', 'YARD_TRANSFER', 'CLASSIFICATION_CHANGE', 'ADJUSTMENT', 'COUNT_RECONCILIATION'].includes(type)) throw new BadRequestException('Unsupported stock movement type.');
    if ((product.pricingModel ?? 'FIXED_PER_KG') !== 'FIXED_PER_KG') throw new BadRequestException('Operational PCS stock movements are disabled.');
    const reason = this.requiredText(input.reason, 'Movement reason', 500);
    const fromStage = input.fromStage ?? 'RAW_UNSORTED';
    const toStage = input.toStage ?? fromStage;
    if (!STAGES.includes(fromStage) || !STAGES.includes(toStage)) throw new BadRequestException('Unsupported stock classification.');

    const fromBin = input.fromBinId ? await this.activeBin(input.fromBinId, undefined, actor, false) : null;
    const toBin = input.toBinId ? await this.activeBin(input.toBinId, String(division._id), actor, true) : null;
    if (fromBin && String(fromBin.divisionId) !== String(division._id)) {
      if (actor.staffRole !== 'SUPER_ADMIN') throw new ForbiddenException('Cross-Service Location transfers require Super Admin authorization.');
    }
    if (toBin && String(toBin.divisionId) !== String(division._id)) throw new BadRequestException('Destination bin does not belong to the selected Service Location.');
    this.validateMovementShape(type, fromBin, toBin, fromStage, toStage, input.direction);
    if (toBin && toBin.divisionId.toString() !== String(division._id)) throw new BadRequestException('Destination Service Location mismatch.');
    if (toBin && !this.binAllows(toBin, String(product.categoryId), String(productId))) throw new BadRequestException('This bin is not configured for the selected product or category.');

    const quantity = type === 'COUNT_RECONCILIATION'
      ? this.kg(input.countedQuantityKg, 'Physical count')
      : this.kg(input.quantityKg, 'Movement quantity', false);
    const hash = this.hash({ ...input, divisionId: String(division._id), productId: String(productId), reason, fromStage, toStage, quantity });
    const existing = await this.movements.findOne({ requestId }).lean().exec();
    if (existing) return this.sameRequest(existing, hash, actor);

    try {
      return await this.runAtomic(async (session) => {
        const duplicate = await this.movements.findOne({ requestId }).session(session).lean().exec();
        if (duplicate) return this.sameRequest(duplicate, hash, actor);
        const location = await this.activeDivision(String(division._id), session);
        const sourceFilter = fromBin
          ? this.balanceFilter(String(fromBin.divisionId), String(productId), fromStage, fromBin)
          : await this.receivingBalanceFilter(String(division._id), location.name, String(productId), product, fromStage);
        const source = type === 'ADJUSTMENT' && input.direction === 'IN'
          ? null
          : await this.stock.findOne(sourceFilter).session(session).lean().exec();
        if (type !== 'ADJUSTMENT' || input.direction !== 'IN') {
          if (!source && type !== 'COUNT_RECONCILIATION') throw new NotFoundException('Available source stock was not found.');
        }

        let movedKg = quantity;
        let varianceKg: number | null = null;
        const currentSourceKg = Number(source?.currentTonnageKg ?? 0);
        if (type === 'COUNT_RECONCILIATION') {
          movedKg = Math.abs(quantity - currentSourceKg);
          varianceKg = quantity - currentSourceKg;
        }
        const outflow = type === 'ADJUSTMENT' ? input.direction === 'OUT' : type === 'COUNT_RECONCILIATION' ? varianceKg! < 0 : !!source;
        const inflow = type === 'ADJUSTMENT' ? input.direction === 'IN' : type === 'COUNT_RECONCILIATION' ? varianceKg! > 0 : !!toBin;
        let ageAllocations: StockAgeCohort[] = [];
        if (movedKg > 0 && outflow) {
          let remainingAgeCohorts: StockAgeCohort[];
          try {
            const allocation = takeOldestAgeCohorts(source?.ageCohorts as StockAgeCohort[] | undefined, currentSourceKg, movedKg);
            ageAllocations = allocation.allocated;
            remainingAgeCohorts = allocation.remaining;
          } catch { throw new ConflictException('Stock age cohorts do not reconcile with the source balance; resolve the inventory ledger before moving stock.'); }
          const result = await this.stock.updateOne({ ...sourceFilter, currentTonnageKg: { $gte: movedKg } }, { $inc: { currentTonnageKg: -movedKg }, $set: { ageCohorts: remainingAgeCohorts, lastUpdated: new Date().toISOString() } }, { session });
          if (!result.matchedCount) throw new ConflictException('Insufficient stock for this movement.');
        }

        let sourceCostPaise = Math.max(0, Math.round(Number(source?.averageInwardCostPerKgRupees ?? 0) * 100));
        if (type === 'ADJUSTMENT' && input.direction === 'IN' && toBin) {
          // Physical count corrections inherit the current bin's weighted cost; they do not create a financial purchase.
          const existingDestination = await this.stock.findOne(this.balanceFilter(String(toBin.divisionId), String(productId), toStage, toBin)).session(session).lean().exec();
          sourceCostPaise = Math.max(0, Math.round(Number(existingDestination?.averageInwardCostPerKgRupees ?? 0) * 100));
        }
        const sameBin = !!fromBin && !!toBin && String(fromBin._id) === String(toBin._id);
        const addBinKg = type === 'COUNT_RECONCILIATION' ? (varianceKg! > 0 ? movedKg : 0) : inflow && toBin && !sameBin && type !== 'CLASSIFICATION_CHANGE' ? movedKg : 0;
        const removeBinKg = type === 'COUNT_RECONCILIATION' ? (varianceKg! < 0 ? movedKg : 0) : outflow && fromBin && !sameBin && type !== 'CLASSIFICATION_CHANGE' ? movedKg : 0;
        const addBalanceKg = type === 'CLASSIFICATION_CHANGE' ? movedKg : addBinKg;
        if (addBalanceKg > 0 && toBin) {
          if (addBinKg > 0) await this.changeCapacity(session, toBin, addBinKg, 1);
          const destinationStage = type === 'CLASSIFICATION_CHANGE' ? toStage : type === 'COUNT_RECONCILIATION' ? fromStage : toStage;
          const destinationCohorts = ageAllocations.length
            ? ageAllocations.map((cohort, index) => ({ ...cohort, cohortId: `${requestId}:${index + 1}:${cohort.cohortId}`, sourceType: 'TRANSFER' as const, sourceReference: requestId, parentCohortId: cohort.cohortId }))
            : [makeAgeCohort({ cohortId: `${requestId}:unknown`, quantityKg: addBalanceKg, receivedAt: null, ageKnown: false, sourceType: type === 'COUNT_RECONCILIATION' ? 'COUNT_RECONCILIATION' : 'ADJUSTMENT', sourceMovementId: requestId, sourceReference: reason, parentCohortId: null })];
          await this.addBalance(session, String(toBin.divisionId), String(toBin.yardId), String(toBin._id), toBin.code, String(productId), product, category, destinationStage, addBalanceKg, sourceCostPaise, undefined, destinationCohorts);
        }
        if (removeBinKg > 0 && fromBin) await this.changeCapacity(session, fromBin, removeBinKg, -1);
        const yardOutKg = type === 'COUNT_RECONCILIATION' ? (varianceKg! < 0 ? movedKg : 0) : outflow && fromBin && (!toBin || String(fromBin.yardId) !== String(toBin.yardId)) ? movedKg : 0;
        const yardInKg = type === 'COUNT_RECONCILIATION' ? (varianceKg! > 0 ? movedKg : 0) : inflow && toBin && (!fromBin || String(fromBin.yardId) !== String(toBin.yardId)) ? movedKg : 0;
        if (yardOutKg > 0 && fromBin) {
          const fromYard = await this.yards.findById(fromBin.yardId).session(session).lean().exec();
          if (fromYard) await this.changeYardCapacity(session, fromYard, yardOutKg, -1);
        }
        if (yardInKg > 0 && toBin) {
          const toYard = await this.yards.findById(toBin.yardId).session(session).lean().exec();
          if (toYard) await this.changeYardCapacity(session, toYard, yardInKg, 1);
        }

        const unitRatePaise = sourceCostPaise;
        const movement = await this.movements.create([{
          divisionId: String(division._id), fromDivisionId: fromBin ? String(fromBin.divisionId) : String(division._id), toDivisionId: toBin ? String(toBin.divisionId) : null,
          requestId, payloadHash: hash, movementType: type, purchaseVoucherId: null, lineNumber: 0,
          fromYardId: fromBin ? String(fromBin.yardId) : null, fromBinId: fromBin ? String(fromBin._id) : null,
          toYardId: toBin ? String(toBin.yardId) : null, toBinId: toBin ? String(toBin._id) : null,
          productId: String(productId), categoryId: String(product.categoryId), categoryNameSnapshot: category.name, productNameSnapshot: product.name,
          quantityUnit: 'KG', quantity: movedKg, unitRatePaise, acquisitionValuePaise: Math.round((movedKg * 1000 * unitRatePaise) / 1000),
          rateRevisionId: null, sourceType: null, actorId: actor.userId, actorRole: actor.staffRole || 'YARD_MANAGER', ageAllocations,
          fromStage: type === 'CLASSIFICATION_CHANGE' || type === 'COUNT_RECONCILIATION' ? fromStage : fromBin ? fromStage : null,
          stage: type === 'CLASSIFICATION_CHANGE' ? toStage : toStage,
          reason, yardLocation: toBin?.name || fromBin?.name || `${location.name} - Receiving`,
          countedQuantityKg: type === 'COUNT_RECONCILIATION' ? quantity : null, systemQuantityBeforeKg: type === 'COUNT_RECONCILIATION' ? currentSourceKg : null, varianceKg,
          direction: type === 'ADJUSTMENT' ? input.direction : type === 'COUNT_RECONCILIATION' ? varianceKg! >= 0 ? 'IN' : 'OUT' : null,
        }], { session, ordered: true });
        await this.audit(session, actor, 'YARD_STOCK_MOVEMENT_RECORDED', 'YardStockMovement', String(movement[0]._id), { requestId, movementType: type, divisionId: String(division._id), fromBinId: fromBin ? String(fromBin._id) : null, toBinId: toBin ? String(toBin._id) : null, productId: String(productId), quantityKg: movedKg, varianceKg, reason });
        return movement[0];
      }, transactionSession);
    } catch (error) {
      if ((error as { code?: number })?.code === 11000) {
        const saved = await this.movements.findOne({ requestId }).lean().exec();
        if (saved) return this.sameRequest(saved, hash, actor);
      }
      throw error;
    }
  }

  async dashboard(scope: object, options: { page?: number; limit?: number; q?: string; yardId?: string; binId?: string; stage?: string; productId?: string }) {
    const page = Math.max(1, Math.floor(options.page ?? 1));
    const limit = Math.min(100, Math.max(1, Math.floor(options.limit ?? 25)));
    const filter: Record<string, unknown> = { ...scope };
    if (options.yardId) filter.yardId = this.objectId(options.yardId, 'yard');
    if (options.binId) filter.binId = this.objectId(options.binId, 'bin');
    if (options.productId) filter.productId = this.objectId(options.productId, 'product');
    if (options.stage) { if (!STAGES.includes(options.stage as StockStage)) throw new BadRequestException('Invalid classification filter.'); filter.stage = options.stage; }
    if (options.q?.trim()) { const q = options.q.trim().slice(0, 100); filter.$or = [{ productName: { $regex: q, $options: 'i' } }, { categoryName: { $regex: q, $options: 'i' } }, { yardLocation: { $regex: q, $options: 'i' } }]; }
    const [items, total, summary, recentMovements] = await Promise.all([
      this.stock.find(filter).sort({ lastUpdated: -1, _id: -1 }).skip((page - 1) * limit).limit(limit).lean(),
      this.stock.countDocuments(filter),
      this.stock.aggregate([{ $match: filter }, { $group: { _id: null, totalKg: { $sum: '$currentTonnageKg' }, acquisitionValuePaise: { $sum: { $multiply: ['$currentTonnageKg', { $multiply: ['$averageInwardCostPerKgRupees', 100] }] } }, products: { $addToSet: '$productId' } } }]).exec(),
      this.movements.find(this.movementScope(scope)).sort({ createdAt: -1 }).limit(10).lean(),
    ]);
    return { items, total, page, limit, totalPages: Math.ceil(total / limit), summary: { availableKg: summary[0]?.totalKg ?? 0, acquisitionValuePaise: Math.round(summary[0]?.acquisitionValuePaise ?? 0), productCount: (summary[0]?.products ?? []).filter(Boolean).length }, recentMovements };
  }

  async listProcessingBatches(scope: object, options: { page?: number; limit?: number; q?: string; divisionId?: string }) {
    const page = Math.max(1, Math.floor(options.page ?? 1));
    const limit = Math.min(100, Math.max(1, Math.floor(options.limit ?? 25)));
    const filter: Record<string, unknown> = { ...scope };
    if (options.q?.trim()) {
      const q = options.q.trim().slice(0, 80);
      filter.$or = [{ batchCode: { $regex: q, $options: 'i' } }, { processType: { $regex: q, $options: 'i' } }, { reason: { $regex: q, $options: 'i' } }, { responsibleEmployeeName: { $regex: q, $options: 'i' } }];
    }
    const [items, total] = await Promise.all([
      this.processingBatches.find(filter).sort({ createdAt: -1, _id: -1 }).skip((page - 1) * limit).limit(limit).lean(),
      this.processingBatches.countDocuments(filter),
    ]);
    return { items, total, page, limit, totalPages: Math.ceil(total / limit) };
  }

  async valuation(scope: object, options: { page?: number; limit?: number; q?: string; yardId?: string; binId?: string; productId?: string; stage?: string }) {
    const page = Math.max(1, Math.floor(options.page ?? 1));
    const limit = Math.min(100, Math.max(1, Math.floor(options.limit ?? 25)));
    const filter: Record<string, unknown> = { ...scope };
    if (options.yardId) filter.yardId = this.objectId(options.yardId, 'yard');
    if (options.binId) filter.binId = this.objectId(options.binId, 'bin');
    if (options.productId) filter.productId = this.objectId(options.productId, 'product');
    if (options.stage) { if (!STAGES.includes(options.stage as StockStage)) throw new BadRequestException('Invalid classification filter.'); filter.stage = options.stage; }
    if (options.q?.trim()) { const q = options.q.trim().slice(0, 100); filter.$or = [{ productName: { $regex: q, $options: 'i' } }, { categoryName: { $regex: q, $options: 'i' } }, { yardLocation: { $regex: q, $options: 'i' } }]; }
    const [items, count] = await Promise.all([
      this.stock.find(filter).sort({ divisionId: 1, productName: 1, stage: 1, yardLocation: 1 }).skip((page - 1) * limit).limit(limit).lean(),
      this.stock.countDocuments(filter),
    ]);
    const summarize = (key: string, collection?: string, labelField?: string) => this.stock.aggregate([
      { $match: filter },
      { $group: { _id: `$${key}`, quantityKg: { $sum: '$currentTonnageKg' }, acquisitionValuePaise: { $sum: { $multiply: ['$currentTonnageKg', { $multiply: ['$averageInwardCostPerKgRupees', 100] }] } } } },
      ...(collection && labelField ? [
        { $lookup: { from: collection, localField: '_id', foreignField: '_id', as: 'entity' } },
        { $unwind: { path: '$entity', preserveNullAndEmptyArrays: true } },
        { $project: { _id: 1, label: { $ifNull: [`$entity.${labelField}`, 'Unknown'] }, quantityKg: 1, acquisitionValuePaise: 1 } },
      ] : [{ $project: { _id: 1, label: '$_id', quantityKg: 1, acquisitionValuePaise: 1 } }]),
      { $sort: { quantityKg: -1 } },
    ]).exec();
    const [byLocation, byYard, byBin, byProduct, byClassification, total] = await Promise.all([
      summarize('divisionId', 'divisions', 'name'), summarize('yardId', 'operations_yards', 'name'), summarize('binId', 'operations_yard_bins', 'name'), summarize('productId', 'scrapproducts', 'name'), summarize('stage'),
      this.stock.aggregate([{ $match: filter }, { $group: { _id: null, quantityKg: { $sum: '$currentTonnageKg' }, acquisitionValuePaise: { $sum: { $multiply: ['$currentTonnageKg', { $multiply: ['$averageInwardCostPerKgRupees', 100] }] } } } }]).exec(),
    ]);
    const money = (rows: Array<{ acquisitionValuePaise?: number }>) => rows.map((row) => ({ ...row, acquisitionValuePaise: Math.round(row.acquisitionValuePaise ?? 0) }));
    return { items: items.map((item) => ({ ...item, acquisitionValuePaise: Math.round(Number(item.currentTonnageKg) * Number(item.averageInwardCostPerKgRupees) * 100) })), total: count, page, limit, totalPages: Math.ceil(count / limit), summary: { quantityKg: total[0]?.quantityKg ?? 0, acquisitionValuePaise: Math.round(total[0]?.acquisitionValuePaise ?? 0) }, breakdowns: { byLocation: money(byLocation), byYard: money(byYard), byBin: money(byBin), byProduct: money(byProduct), byClassification: money(byClassification) } };
  }

  async createProcessingBatch(input: {
    requestId: string; divisionId: string; batchCode: string; processType: string; reason: string; lossKg?: number; lossReason?: string;
    processingExpensePaise?: number; responsibleEmployeeId: string;
    inputs: Array<{ productId: string; binId: string; stage: string; quantityKg: number }>;
    outputs: Array<{ productId: string; binId: string; stage: string; quantityKg: number }>;
  }, actor: YardActor, scope: object) {
    const requestId = this.requiredText(input.requestId, 'Idempotency key', 80);
    if (!/^[a-f\d-]{36}$/i.test(requestId)) throw new BadRequestException('A valid processing request UUID is required.');
    const divisionId = String(input.divisionId ?? '');
    this.assertDivisionScope(scope, divisionId);
    await this.activeDivision(divisionId);
    const batchCode = this.requiredText(input.batchCode, 'Batch code', 40).toUpperCase();
    const processType = this.requiredText(input.processType, 'Processing type', 40).toUpperCase();
    if (!['SORTING', 'SEGREGATION', 'GRADING', 'RAW_TO_PROCESSED', 'PROCESSING'].includes(processType)) throw new BadRequestException('Unsupported yard processing type.');
    const reason = this.requiredText(input.reason, 'Processing reason', 500);
    if (!Array.isArray(input.inputs) || input.inputs.length < 1 || input.inputs.length > 20 || !Array.isArray(input.outputs) || input.outputs.length < 1 || input.outputs.length > 30) throw new BadRequestException('A processing batch requires 1–20 inputs and 1–30 outputs.');
    const lossKg = this.kg(input.lossKg ?? 0, 'Processing loss');
    const lossReason = lossKg > 0 ? this.requiredText(input.lossReason, 'Processing loss reason', 500) : null;
    const expense = Number(input.processingExpensePaise ?? 0);
    if (!Number.isSafeInteger(expense) || expense < 0) throw new BadRequestException('Processing expense must be a non-negative integer number of paise.');
    const inputs = input.inputs.map((line) => ({ productId: this.objectId(line.productId, 'input product'), binId: this.objectId(line.binId, 'input bin'), stage: this.processingStage(line.stage), quantityKg: this.kg(line.quantityKg, 'Input quantity', false) }));
    const outputs = input.outputs.map((line) => ({ productId: this.objectId(line.productId, 'output product'), binId: this.objectId(line.binId, 'output bin'), stage: this.processingStage(line.stage), quantityKg: this.kg(line.quantityKg, 'Output quantity', false) }));
    const inputKg = inputs.reduce((sum, line) => sum + line.quantityKg, 0);
    const outputKg = outputs.reduce((sum, line) => sum + line.quantityKg, 0);
    if (Math.round((outputKg + lossKg) * 1000) !== Math.round(inputKg * 1000)) throw new BadRequestException('Mass balance must reconcile: output kilograms plus documented processing loss must equal input kilograms.');
    const employeeId = this.objectId(input.responsibleEmployeeId, 'responsible employee');
    const employee = await this.employees.findOne({ _id: String(employeeId), divisionId, status: EmployeeStatus.APPROVED }).lean().exec();
    if (!employee) throw new BadRequestException('Responsible employee must be approved and assigned to this Service Location.');
    const canonical = { requestId, divisionId, batchCode, processType, reason, lossKg, lossReason, expense, responsibleEmployeeId: String(employeeId), inputs: inputs.map((line) => ({ ...line, productId: String(line.productId), binId: String(line.binId) })), outputs: outputs.map((line) => ({ ...line, productId: String(line.productId), binId: String(line.binId) })) };
    const hash = this.hash(canonical);
    const prior = await this.processingBatches.findOne({ divisionId, requestId }).lean().exec();
    if (prior) return this.sameProcessingRequest(prior, hash, actor);
    const usedBatchCode = await this.processingBatches.findOne({ divisionId, batchCode }).lean().exec();
    if (usedBatchCode) throw new ConflictException('Processing batch code already exists in this Service Location.');
    try {
      return await this.runAtomic(async (session) => {
        const duplicate = await this.processingBatches.findOne({ divisionId, requestId }).session(session).lean().exec();
        if (duplicate) return this.sameProcessingRequest(duplicate, hash, actor);
        await this.activeDivision(divisionId, session);
        const currentEmployee = await this.employees.findOne({ _id: String(employeeId), divisionId, status: EmployeeStatus.APPROVED }).session(session).lean().exec();
        if (!currentEmployee) throw new ConflictException('The responsible employee is no longer approved at this Service Location.');
        const inputSnapshots: Record<string, unknown>[] = [];
        const consumedAgeCohorts: StockAgeCohort[] = [];
        let inputCostPaise = 0;
        for (const [index, line] of inputs.entries()) {
          const bin = await this.bins.findOne({ _id: line.binId, divisionId, isActive: true }).session(session).lean().exec();
          if (!bin) throw new NotFoundException('Input bin is unavailable in this Service Location.');
          const yard = await this.yards.findOne({ _id: bin.yardId, divisionId, isActive: true }).session(session).lean().exec();
          if (!yard) throw new NotFoundException('Input yard is unavailable in this Service Location.');
          this.assertStaffAccess(actor, yard.authorizedStaffUserIds ?? []);
          this.assertStaffAccess(actor, bin.authorizedStaffUserIds ?? []);
          const stockFilter = this.balanceFilter(divisionId, String(line.productId), line.stage, bin as unknown as YardBinDocument);
          const stock = await this.stock.findOne(stockFilter).session(session).lean().exec();
          if (!stock || Number(stock.currentTonnageKg) < line.quantityKg) throw new ConflictException('Insufficient input stock for this processing batch.');
          const product = await this.activeKgProduct(String(line.productId), session);
          if (!this.binAllows(bin as unknown as YardBinDocument, String(product.categoryId), String(product._id))) throw new BadRequestException('Input bin is not configured for this product.');
          const category = await this.categories.findById(product.categoryId).session(session).lean().exec();
          if (!category) throw new NotFoundException('Input product category not found.');
          const unitCostPaise = Math.max(0, Math.round(Number(stock.averageInwardCostPerKgRupees ?? 0) * 100));
          const lineCostPaise = Math.round(line.quantityKg * unitCostPaise);
          inputCostPaise += lineCostPaise;
          let ageAllocation: { remaining: StockAgeCohort[]; allocated: StockAgeCohort[] };
          try { ageAllocation = takeOldestAgeCohorts(stock.ageCohorts as unknown as StockAgeCohort[] | undefined, Number(stock.currentTonnageKg), line.quantityKg); }
          catch { throw new ConflictException('Stock age cohorts do not reconcile with processing input stock.'); }
          consumedAgeCohorts.push(...ageAllocation.allocated);
          const debit = await this.stock.updateOne({ ...stockFilter, currentTonnageKg: { $gte: line.quantityKg } }, { $inc: { currentTonnageKg: -line.quantityKg }, $set: { ageCohorts: ageAllocation.remaining, lastUpdated: new Date().toISOString() } }, { session });
          if (!debit.matchedCount) throw new ConflictException('Input stock changed during processing; reload and retry.');
          await this.changeCapacity(session, bin as unknown as YardBinDocument, line.quantityKg, -1);
          await this.changeYardCapacity(session, yard as unknown as YardLocationDocument, line.quantityKg, -1);
          inputSnapshots.push({ lineNumber: index + 1, productId: String(product._id), productName: product.name, categoryId: String(product.categoryId), categoryName: category.name, binId: String(bin._id), binCode: bin.code, yardId: String(yard._id), yardCode: yard.code, stage: line.stage, quantityUnit: 'KG', quantityKg: line.quantityKg, unitCostPaisePerKg: unitCostPaise, acquisitionCostPaise: lineCostPaise, ageAllocations: ageAllocation.allocated });
        }
        const costWeights = [...outputs.map((line) => line.quantityKg), ...(lossKg > 0 ? [lossKg] : [])];
        const inputCostAllocations = this.allocatePaise(inputCostPaise, costWeights);
        const expenseAllocations = this.allocatePaise(expense, costWeights);
        let processingAge: ReturnType<typeof allocateProcessingAge>;
        try { processingAge = allocateProcessingAge(consumedAgeCohorts, outputs.map((line) => line.quantityKg), lossKg, requestId); }
        catch { throw new ConflictException('Processing age allocation does not reconcile with batch input/output mass.'); }
        const outputSnapshots: Record<string, unknown>[] = [];
        let outputAllocatedPaise = 0;
        for (const [index, line] of outputs.entries()) {
          const bin = await this.bins.findOne({ _id: line.binId, divisionId, isActive: true }).session(session).lean().exec();
          if (!bin) throw new NotFoundException('Output bin is unavailable in this Service Location.');
          const yard = await this.yards.findOne({ _id: bin.yardId, divisionId, isActive: true }).session(session).lean().exec();
          if (!yard) throw new NotFoundException('Output yard is unavailable in this Service Location.');
          this.assertStaffAccess(actor, yard.authorizedStaffUserIds ?? []);
          this.assertStaffAccess(actor, bin.authorizedStaffUserIds ?? []);
          const product = await this.activeKgProduct(String(line.productId), session);
          if (!this.binAllows(bin as unknown as YardBinDocument, String(product.categoryId), String(product._id))) throw new BadRequestException('Output bin is not configured for this product.');
          const category = await this.categories.findById(product.categoryId).session(session).lean().exec();
          if (!category) throw new NotFoundException('Output product category not found.');
          const allocatedInputCostPaise = inputCostAllocations[index];
          const allocatedProcessingExpensePaise = expenseAllocations[index];
          const allocatedCostPaise = allocatedInputCostPaise + allocatedProcessingExpensePaise;
          outputAllocatedPaise += allocatedCostPaise;
          const unitRatePaise = Math.round(allocatedCostPaise / line.quantityKg);
          await this.changeCapacity(session, bin as unknown as YardBinDocument, line.quantityKg, 1);
          await this.changeYardCapacity(session, yard as unknown as YardLocationDocument, line.quantityKg, 1);
          const outputAgeCohorts = processingAge.outputs[index].map((cohort) => ({ ...cohort, divisionId, yardId: String(yard._id), binId: String(bin._id), classification: line.stage }));
          await this.addBalance(session, divisionId, String(yard._id), String(bin._id), bin.code, String(product._id), product as ScrapProduct, category as ScrapCategory, line.stage, line.quantityKg, unitRatePaise, allocatedCostPaise, outputAgeCohorts);
          outputSnapshots.push({ lineNumber: index + 1, productId: String(product._id), productName: product.name, categoryId: String(product.categoryId), categoryName: category.name, binId: String(bin._id), binCode: bin.code, yardId: String(yard._id), yardCode: yard.code, stage: line.stage, quantityUnit: 'KG', quantityKg: line.quantityKg, allocatedInputCostPaise, allocatedProcessingExpensePaise, inventoryValuePaise: allocatedCostPaise, unitCostPaisePerKg: unitRatePaise, ageAllocations: outputAgeCohorts });
        }
        const lossValuePaise = lossKg > 0 ? inputCostAllocations[outputs.length] + expenseAllocations[outputs.length] : 0;
        const [batch] = await this.processingBatches.create([{
          divisionId, requestId, payloadHash: hash, batchCode, processType, reason, lossReason,
          responsibleEmployeeId: String(currentEmployee._id), responsibleEmployeeName: currentEmployee.fullName,
          inputs: inputSnapshots, outputs: outputSnapshots, lossAgeAllocations: processingAge.loss, inputKg, outputKg, processingLossKg: lossKg,
          inputAcquisitionCostPaise: inputCostPaise, processingExpensePaise: expense, outputInventoryValuePaise: outputAllocatedPaise, lossValuePaise,
          actorId: actor.userId, actorRole: actor.staffRole || 'YARD_MANAGER',
        }], { session, ordered: true });
        for (const [index, line] of inputSnapshots.entries()) {
          const snapshot = line as Record<string, unknown>;
          await this.createProcessingMovement(session, batch, actor, requestId, hash, 'PROCESSING_INPUT', snapshot, String((inputs[index] as { stage: string }).stage), String((inputs[index] as { stage: string }).stage), -1);
        }
        for (const [index, line] of outputSnapshots.entries()) {
          const snapshot = line as Record<string, unknown>;
          await this.createProcessingMovement(session, batch, actor, requestId, hash, 'PROCESSING_OUTPUT', snapshot, String((outputs[index] as { stage: string }).stage), String((outputs[index] as { stage: string }).stage), 1);
        }
        await this.audit(session, actor, 'YARD_PROCESSING_BATCH_COMPLETED', 'YardProcessingBatch', String(batch._id), { divisionId, requestId, inputKg, outputKg, lossKg, inputAcquisitionCostPaise: inputCostPaise, processingExpensePaise: expense, outputInventoryValuePaise: outputAllocatedPaise, lossValuePaise });
        return batch;
      });
    } catch (error) {
      if ((error as { code?: number })?.code === 11000) {
        const saved = await this.processingBatches.findOne({ divisionId, requestId }).lean().exec();
        if (saved) return this.sameProcessingRequest(saved, hash, actor);
        throw new ConflictException('Processing batch code or movement request has already been recorded.');
      }
      throw error;
    }
  }

  private validateMovementShape(type: MovementType, from: YardBinDocument | null, to: YardBinDocument | null, fromStage: StockStage, toStage: StockStage, direction?: 'IN' | 'OUT') {
    if (type === 'BIN_ALLOCATION' && (from || !to)) throw new BadRequestException('Allocation requires a receiving balance and destination bin.');
    if (type === 'BIN_TRANSFER' && (!from || !to || String(from._id) === String(to._id) || String(from.yardId) !== String(to.yardId))) throw new BadRequestException('Bin transfer requires two different bins in the same yard.');
    if (type === 'YARD_TRANSFER' && (!from || !to || String(from.yardId) === String(to.yardId))) throw new BadRequestException('Yard transfer requires source and destination bins in different yards.');
    if (type === 'CLASSIFICATION_CHANGE' && (!from || !to || String(from._id) !== String(to._id) || fromStage === toStage)) throw new BadRequestException('Classification change requires the same bin and different source/destination classifications.');
    if (type === 'ADJUSTMENT' && ((direction !== 'IN' && direction !== 'OUT') || (direction === 'IN' && (!to || from)) || (direction === 'OUT' && (!from || to)))) throw new BadRequestException('Adjustment requires a bin and an explicit IN or OUT direction.');
    if (type === 'COUNT_RECONCILIATION' && (!from || !to || String(from._id) !== String(to._id))) throw new BadRequestException('Stock count reconciliation requires the counted bin as both source and destination.');
  }

  private assertDivisionScope(scope: object, divisionId: string) {
    const scoped = (scope as Record<string, unknown>).divisionId;
    if (!Types.ObjectId.isValid(divisionId)) throw new BadRequestException('A valid Service Location is required.');
    if (scoped instanceof Types.ObjectId && String(scoped) !== divisionId) throw new ForbiddenException('This Service Location is outside your access scope.');
    if (typeof scoped === 'string' && Types.ObjectId.isValid(scoped) && scoped !== divisionId) throw new ForbiddenException('This Service Location is outside your access scope.');
  }

  private processingStage(value: unknown): StockStage {
    if (!STAGES.includes(value as StockStage)) throw new BadRequestException('Unsupported processing stock classification.');
    return value as StockStage;
  }

  private async activeKgProduct(id: string, session: ClientSession) {
    const product = await this.products.findOne({ _id: this.objectId(id, 'product'), isActive: true, archivedAt: null }).session(session).lean().exec();
    if (!product) throw new NotFoundException('Active catalog product not found.');
    if ((product.pricingModel ?? 'FIXED_PER_KG') !== 'FIXED_PER_KG') throw new BadRequestException('Yard processing accepts KG products only; PCS operational processing remains disabled.');
    return product;
  }

  private sameProcessingRequest(existing: { payloadHash?: string; actorId?: unknown }, hash: string, actor: YardActor) {
    if (existing.payloadHash !== hash || String(existing.actorId) !== actor.userId) throw new ConflictException('Processing request ID is already used for different details or by another operator.');
    return existing;
  }

  private allocatePaise(total: number, weightsKg: number[]) {
    const totalGrams = weightsKg.reduce((sum, kg) => sum + Math.round(kg * 1000), 0);
    let allocated = 0;
    return weightsKg.map((kg, index) => {
      const amount = index === weightsKg.length - 1 ? total - allocated : Math.floor(total * Math.round(kg * 1000) / totalGrams);
      allocated += amount;
      return amount;
    });
  }

  private async createProcessingMovement(session: ClientSession, batch: YardProcessingBatchDocument, actor: YardActor, requestId: string, hash: string, movementType: 'PROCESSING_INPUT' | 'PROCESSING_OUTPUT', snapshot: Record<string, unknown>, fromStage: string, stage: string, direction: -1 | 1) {
    const binId = String(snapshot.binId);
    const yardId = String(snapshot.yardId);
    const quantity = Number(snapshot.quantityKg);
    const value = Number(snapshot.acquisitionCostPaise ?? snapshot.inventoryValuePaise ?? 0);
    const movementRequestId = `${requestId}:${movementType.toLowerCase()}:${String(snapshot.lineNumber)}`;
    await this.movements.create([{
      divisionId: String(batch.divisionId), fromDivisionId: String(batch.divisionId), toDivisionId: String(batch.divisionId),
      requestId: movementRequestId, payloadHash: hash, movementType, processingBatchId: String(batch._id), purchaseVoucherId: null, lineNumber: Number(snapshot.lineNumber),
      fromYardId: direction < 0 ? yardId : null, fromBinId: direction < 0 ? binId : null,
      toYardId: direction > 0 ? yardId : null, toBinId: direction > 0 ? binId : null,
      productId: String(snapshot.productId), categoryId: String(snapshot.categoryId), categoryNameSnapshot: String(snapshot.categoryName), productNameSnapshot: String(snapshot.productName),
      quantityUnit: 'KG', quantity, unitRatePaise: Number(snapshot.unitCostPaisePerKg ?? 0), acquisitionValuePaise: value,
      ageAllocations: (snapshot.ageAllocations as Record<string, unknown>[] | undefined) ?? [],
      rateRevisionId: null, sourceType: null, actorId: actor.userId, actorRole: actor.staffRole || 'YARD_MANAGER',
      fromStage: direction < 0 ? fromStage : null, stage, reason: `Processing batch ${batch.batchCode}`,
      yardLocation: `${String(snapshot.yardCode)}/${String(snapshot.binCode)}`, direction: direction < 0 ? 'OUT' : 'IN',
    }], { session, ordered: true });
  }

  private movementScope(scope: object): Record<string, unknown> {
    const source = scope as Record<string, unknown>;
    const divisionId = source.divisionId;
    const filter = { ...source };
    delete filter.divisionId;
    if (divisionId instanceof Types.ObjectId) {
      filter.$and = [{ $or: [{ divisionId }, { fromDivisionId: divisionId }, { toDivisionId: divisionId }] }];
    } else if (divisionId !== undefined) {
      filter.divisionId = divisionId;
    }
    return filter;
  }

  private singleDivisionId(scope: object): string | null {
    const value = (scope as Record<string, unknown>).divisionId;
    if (value instanceof Types.ObjectId) return String(value);
    if (typeof value === 'string' && Types.ObjectId.isValid(value)) return value;
    return null;
  }

  private reportFilters(scope: object, options: { productId?: string; categoryId?: string; yardId?: string; binId?: string; stage?: string }) {
    const clauses: Record<string, unknown>[] = [this.movementScope(scope)];
    if (options.productId) clauses.push({ productId: this.objectId(options.productId, 'product') });
    if (options.categoryId) clauses.push({ categoryId: this.objectId(options.categoryId, 'category') });
    if (options.yardId) clauses.push({ $or: [{ fromYardId: this.objectId(options.yardId, 'yard') }, { toYardId: this.objectId(options.yardId, 'yard') }] });
    if (options.binId) clauses.push({ $or: [{ fromBinId: this.objectId(options.binId, 'bin') }, { toBinId: this.objectId(options.binId, 'bin') }] });
    if (options.stage) {
      if (!STAGES.includes(options.stage as StockStage)) throw new BadRequestException('Invalid inventory classification filter.');
      clauses.push({ $or: [{ stage: options.stage }, { fromStage: options.stage }] });
    }
    return { $and: clauses };
  }

  private reportDimension(dimension: string) {
    switch (dimension) {
      case 'product': return { id: '$productId', stockName: '$productName', movementId: '$productId', movementName: '$productNameSnapshot', saleId: '$lines.productId', saleName: '$lines.productNameSnapshot' };
      case 'category': return { id: '$categoryId', stockName: '$categoryName', movementId: '$categoryId', movementName: '$categoryNameSnapshot', saleId: '$lines.categoryId', saleName: '$lines.categoryNameSnapshot' };
      case 'yard': return { id: '$yardId', stockName: '$yardLocation', movementId: { $ifNull: ['$toYardId', '$fromYardId'] }, movementName: '$yardLocation', saleId: '$lines.yardId', saleName: '$lines.yardCodeSnapshot' };
      case 'bin': return { id: '$binId', stockName: '$binId', movementId: { $ifNull: ['$toBinId', '$fromBinId'] }, movementName: '$yardLocation', saleId: '$lines.binId', saleName: '$lines.binCodeSnapshot' };
      case 'classification': return { id: '$stage', stockName: '$stage', movementId: '$stage', movementName: '$stage', saleId: '$lines.classification', saleName: '$lines.classification' };
      default: throw new BadRequestException('Group inventory reports by product, category, yard, bin or classification.');
    }
  }

  private saleLineFilterStages(options: { productId?: string; categoryId?: string; yardId?: string; binId?: string; stage?: string }) {
    const match: Record<string, unknown> = {};
    if (options.productId) match['lines.productId'] = this.objectId(options.productId, 'product');
    if (options.categoryId) match['lines.categoryId'] = this.objectId(options.categoryId, 'category');
    if (options.yardId) match['lines.yardId'] = this.objectId(options.yardId, 'yard');
    if (options.binId) match['lines.binId'] = this.objectId(options.binId, 'bin');
    if (options.stage) {
      if (!STAGES.includes(options.stage as StockStage)) throw new BadRequestException('Invalid inventory classification filter.');
      match['lines.classification'] = options.stage;
    }
    return Object.keys(match).length ? [{ $match: match }] : [];
  }

  private async movementBalanceDelta(scope: object, from: Date, to: Date, options: { productId?: string; categoryId?: string; yardId?: string; binId?: string; stage?: string }) {
    if (to <= from) return { quantityKg: 0, valuePaise: 0 };
    const divisionId = this.singleDivisionId(scope);
    if (!divisionId) return { quantityKg: 0, valuePaise: 0 };
    const sourceDivisionMatch = { $eq: [{ $ifNull: ['$fromDivisionId', '$divisionId'] }, new Types.ObjectId(divisionId)] };
    const destinationDivisionMatch = { $eq: [{ $ifNull: ['$toDivisionId', '$divisionId'] }, new Types.ObjectId(divisionId)] };
    const sourceBinMatch = options.binId ? { $eq: ['$fromBinId', this.objectId(options.binId, 'bin')] } : true;
    const destinationBinMatch = options.binId ? { $eq: ['$toBinId', this.objectId(options.binId, 'bin')] } : true;
    const sourceYardMatch = options.yardId ? { $eq: ['$fromYardId', this.objectId(options.yardId, 'yard')] } : true;
    const destinationYardMatch = options.yardId ? { $eq: ['$toYardId', this.objectId(options.yardId, 'yard')] } : true;
    const sourceStageMatch = options.stage ? { $eq: [{ $ifNull: ['$fromStage', '$stage'] }, options.stage] } : true;
    const destinationStageMatch = options.stage ? { $eq: ['$stage', options.stage] } : true;
    const fromMatches = { $and: [sourceDivisionMatch, sourceBinMatch, sourceYardMatch, sourceStageMatch] };
    const toMatches = { $and: [destinationDivisionMatch, destinationBinMatch, destinationYardMatch, destinationStageMatch] };
    const internal = ['BIN_ALLOCATION', 'BIN_TRANSFER', 'YARD_TRANSFER', 'CLASSIFICATION_CHANGE'];
    const pipeline = [
      { $match: { ...this.reportFilters(scope, options), createdAt: { $gte: from, $lt: to } } },
      { $addFields: { fromMatches, toMatches } },
      { $project: {
        movementType: 1, direction: 1, quantity: 1, acquisitionValuePaise: 1, fromMatches: 1, toMatches: 1,
        quantityDelta: { $cond: [{ $in: ['$movementType', internal] }, { $subtract: [{ $cond: ['$toMatches', '$quantity', 0] }, { $cond: ['$fromMatches', '$quantity', 0] }] }, { $cond: [{ $eq: ['$direction', 'IN'] }, { $cond: ['$toMatches', '$quantity', 0] }, { $cond: ['$fromMatches', { $multiply: ['$quantity', -1] }, 0] }] }] },
        valueDelta: { $cond: [{ $in: ['$movementType', internal] }, { $subtract: [{ $cond: ['$toMatches', '$acquisitionValuePaise', 0] }, { $cond: ['$fromMatches', '$acquisitionValuePaise', 0] }] }, { $cond: [{ $eq: ['$direction', 'IN'] }, { $cond: ['$toMatches', '$acquisitionValuePaise', 0] }, { $cond: ['$fromMatches', { $multiply: ['$acquisitionValuePaise', -1] }, 0] }] }] },
      } },
      { $group: { _id: null, quantityKg: { $sum: '$quantityDelta' }, valuePaise: { $sum: '$valueDelta' } } },
    ];
    const [result] = await this.movements.aggregate(pipeline).exec();
    return { quantityKg: Number(result?.quantityKg || 0), valuePaise: Number(result?.valuePaise || 0) };
  }

  private async activeBin(id: string, divisionId: string | undefined, actor: YardActor, target: boolean) {
    const bin = await this.bins.findOne({ _id: this.objectId(id, 'bin'), ...(divisionId ? { divisionId } : {}), ...(target ? { isActive: true } : {}) }).lean().exec();
    if (!bin) throw new NotFoundException('Storage bin was not found in the selected Service Location.');
    const yard = await this.yards.findById(bin.yardId).lean().exec();
    if (!yard) throw new NotFoundException('Parent yard not found.');
    if (!yard.isActive) throw new ConflictException('The parent yard is inactive.');
    this.assertStaffAccess(actor, yard.authorizedStaffUserIds ?? []);
    this.assertStaffAccess(actor, bin.authorizedStaffUserIds ?? []);
    return bin as unknown as YardBinDocument;
  }

  private binAllows(bin: YardBinDocument, categoryId: string, productId: string) {
    const categories = (bin.allowedCategoryIds ?? []).map(String);
    const products = (bin.allowedProductIds ?? []).map(String);
    return (!categories.length || categories.includes(categoryId)) && (!products.length || products.includes(productId));
  }

  private balanceFilter(divisionId: string, productId: string, stage: StockStage, bin: YardBinDocument) {
    return { divisionId, productId, stage, yardId: String(bin.yardId), binId: String(bin._id) };
  }

  private async receivingBalanceFilter(divisionId: string, divisionName: string, productId: string, product: ScrapProduct, stage: StockStage) {
    return {
      divisionId, stage, yardId: null, binId: null,
      $or: [
        { productId },
        { productId: null, productName: product.name, categoryName: await this.categoryName(product.categoryId), yardLocation: `${divisionName} - Receiving` },
      ],
    };
  }

  private async categoryName(categoryId: string) {
    const category = await this.categories.findById(categoryId).lean().exec();
    if (!category) throw new NotFoundException('Product category not found.');
    return category.name;
  }

  private async addBalance(session: ClientSession, divisionId: string, yardId: string, binId: string, binName: string, productId: string, product: ScrapProduct, category: ScrapCategory, stage: StockStage, quantityKg: number, unitRatePaise: number, acquisitionValuePaise?: number, incomingAgeCohorts?: StockAgeCohort[]) {
    const yard = await this.yards.findById(yardId).session(session).lean().exec();
    if (!yard) throw new NotFoundException('Destination yard not found.');
    const yardLocation = `${yard.code}/${binName}`;
    const key = { divisionId, categoryName: category.name, productName: product.name, stage, yardLocation };
    const existing = await this.stock.findOne(key).session(session).lean().exec();
    const destinationAge = { divisionId, yardId, binId, classification: stage };
    const incoming = incomingAgeCohorts?.length ? incomingAgeCohorts : [makeAgeCohort({ cohortId: `${randomUUID()}:unknown`, quantityKg, receivedAt: null, ageKnown: false, sourceType: 'ADJUSTMENT', sourceMovementId: null, sourceReference: 'Untraced stock addition', parentCohortId: null })];
    const ageCohorts = [...normalizeAgeCohorts(existing?.ageCohorts as StockAgeCohort[] | undefined, Number(existing?.currentTonnageKg || 0)).map((cohort) => ({ ...cohort, ...destinationAge })), ...incoming.map((cohort) => ({ ...cohort, ...destinationAge }))];
    await this.stock.findOneAndUpdate(key, [{ $set: {
      divisionId: new Types.ObjectId(divisionId), categoryId: new Types.ObjectId(String(product.categoryId)), productId: new Types.ObjectId(productId),
      yardId: this.objectId(yardId, 'yard'), binId: this.objectId(binId, 'bin'), quantityUnit: 'KG', categoryName: category.name, productName: product.name, stage, yardLocation,
      currentTonnageKg: { $add: [{ $ifNull: ['$currentTonnageKg', 0] }, quantityKg] },
      ageCohorts,
      averageInwardCostPerKgRupees: { $cond: [{ $gt: [{ $add: [{ $ifNull: ['$currentTonnageKg', 0] }, quantityKg] }, 0] }, { $divide: [{ $add: [{ $multiply: [{ $ifNull: ['$currentTonnageKg', 0] }, { $ifNull: ['$averageInwardCostPerKgRupees', 0] }] }, { $divide: [acquisitionValuePaise ?? (quantityKg * unitRatePaise), 100] }] }, { $add: [{ $ifNull: ['$currentTonnageKg', 0] }, quantityKg] }] }, 0] },
      marketWholesaleRatePerKgRupees: { $ifNull: ['$marketWholesaleRatePerKgRupees', 0] }, unrealizedGrossMarginRupees: { $ifNull: ['$unrealizedGrossMarginRupees', 0] },
      lastUpdated: new Date().toISOString(), createdAt: { $ifNull: ['$createdAt', new Date()] }, updatedAt: new Date(),
    } }], { upsert: true, session });
  }

  private async changeCapacity(session: ClientSession, bin: YardBinDocument, quantity: number, direction: 1 | -1) {
    const filter = direction > 0
      ? { _id: bin._id, isActive: true, $expr: { $lte: ['$currentKg', { $subtract: ['$capacityKg', quantity] }] } }
      : { _id: bin._id, currentKg: { $gte: quantity } };
    const result = await this.bins.updateOne(filter, { $inc: { currentKg: direction * quantity, inventoryVersion: 1 } }, { session });
    if (!result.matchedCount) throw new ConflictException(direction > 0 ? 'Destination bin capacity would be exceeded.' : 'Bin stock is lower than the requested movement.');
  }

  private async changeYardCapacity(session: ClientSession, yard: YardLocationDocument, quantity: number, direction: 1 | -1) {
    const filter = direction > 0
      ? { _id: yard._id, isActive: true, $expr: { $lte: ['$currentKg', { $subtract: ['$capacityKg', quantity] }] } }
      : { _id: yard._id, currentKg: { $gte: quantity } };
    const result = await this.yards.updateOne(filter, { $inc: { currentKg: direction * quantity } }, { session });
    if (!result.matchedCount) throw new ConflictException(direction > 0 ? 'Destination yard capacity would be exceeded.' : 'Yard capacity counter is inconsistent with its stock.');
  }

  private async activeDivision(id: string, session?: import('mongoose').ClientSession) {
    if (!Types.ObjectId.isValid(id)) throw new BadRequestException('A valid Service Location is required.');
    const location = await this.connection.db!.collection('divisions').findOne({ _id: new Types.ObjectId(id), isActive: true }, { session });
    if (!location) throw new NotFoundException('Active Service Location not found.');
    return location;
  }

  private async validateLocationStaff(ids: string[], divisionId: string) {
    if (!Array.isArray(ids)) throw new BadRequestException('Yard staff access must be a list of user IDs.');
    const parsed = ids.map((id) => this.objectId(id, 'staff user'));
    if (!parsed.length) return [];
    const eligible = await this.connection.db!.collection('admincredentials').find({ userId: { $in: parsed }, divisionId: this.objectId(divisionId, 'Service Location'), role: 'YARD_MANAGER', isActive: { $ne: false } }, { projection: { userId: 1 } }).toArray();
    if (eligible.length !== parsed.length) throw new BadRequestException('Yard access can only be assigned to active Yard Managers in this Service Location.');
    return parsed.map(String);
  }

  private assertStaffAccess(actor: YardActor, allowed: unknown[]) {
    if (actor.staffRole === 'SUPER_ADMIN' || !allowed?.length) return;
    if (!allowed.some((id) => String(id) === actor.userId)) throw new ForbiddenException('This user is not assigned access to the selected yard or bin.');
  }

  private locationInScope(scope: Record<string, unknown>, divisionId: string) {
    const allowed = scope.divisionId;
    if (allowed instanceof Types.ObjectId) return String(allowed) === divisionId;
    if (allowed && typeof allowed === 'object') {
      const filter = allowed as Record<string, unknown>;
      if (filter.$type === 'objectId') return true;
      if (Array.isArray(filter.$in)) return filter.$in.some((id) => String(id) === divisionId);
    }
    return typeof allowed === 'string' ? allowed === divisionId : false;
  }

  private sameCountRequest(existing: { payloadHash?: string; createdById?: unknown }, hash: string, actor: YardActor) {
    if (existing.payloadHash !== hash || String(existing.createdById) !== actor.userId) throw new ConflictException('Count request ID is already used for different details or another operator.');
    return existing;
  }

  private async validateCatalogIds(ids: string[], kind: 'category' | 'product') {
    if (!Array.isArray(ids)) throw new BadRequestException(`${kind} storage assignments must be a list of IDs.`);
    const parsed = ids.map((id) => this.objectId(id, kind));
    if (!parsed.length) return [];
    const count = kind === 'category'
      ? await this.categories.countDocuments({ _id: { $in: parsed } })
      : await this.products.countDocuments({ _id: { $in: parsed } });
    if (count !== parsed.length) throw new BadRequestException(`One or more ${kind} assignments do not exist.`);
    return parsed.map(String);
  }

  private async audit(session: ClientSession, actor: YardActor, action: string, resource: string, resourceId: string, metadata: Record<string, unknown>) {
    await this.audits.create([{ actorId: actor.userId, actorRole: actor.staffRole || 'YARD_MANAGER', action, resource, resourceId, metadata }], { session, ordered: true });
  }

  private sameRequest(existing: { payloadHash?: string | null; actorId?: unknown }, hash: string, actor: YardActor) {
    if (existing.payloadHash !== hash || String(existing.actorId) !== actor.userId) throw new ConflictException('Movement request ID is already used for different details or by another operator.');
    return existing;
  }

  private hash(value: unknown) { return createHash('sha256').update(JSON.stringify(value)).digest('hex'); }
  private objectId(value: string, label: string) { if (!Types.ObjectId.isValid(value)) throw new BadRequestException(`Invalid ${label} ID.`); return new Types.ObjectId(value); }
  private requiredText(value: unknown, label: string, max: number) { const text = String(value ?? '').trim(); if (!text || text.length > max) throw new BadRequestException(`${label} is required and must be at most ${max} characters.`); return text; }
  private optionalText(value: unknown, max: number) { if (value == null || String(value).trim() === '') return null; const text = String(value).trim(); if (text.length > max) throw new BadRequestException(`Text must be at most ${max} characters.`); return text; }
  private kg(value: unknown, label: string, allowZero = true) { const n = Number(value); const grams = Math.round(n * 1000); if (!Number.isFinite(n) || (allowZero ? n < 0 : n <= 0) || !Number.isSafeInteger(grams) || Math.abs(n * 1000 - grams) > 1e-7) throw new BadRequestException(`${label} must use non-negative kilogram values with at most three decimal places.`); return grams / 1000; }
}
