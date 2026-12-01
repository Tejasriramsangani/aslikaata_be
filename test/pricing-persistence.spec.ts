import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createConnection, type Connection, Types } from 'mongoose';
import { CatalogService } from '../src/modules/catalog/catalog.service.js';
import { TransactionRunner } from '../src/common/database/transaction-runner.js';
import { ScrapCategory, ScrapCategorySchema } from '../src/modules/catalog/schemas/scrap-category.schema.js';
import { ScrapProduct, ScrapProductSchema } from '../src/modules/catalog/schemas/scrap-product.schema.js';
import { ScrapRate, ScrapRateSchema } from '../src/modules/catalog/schemas/scrap-rate.schema.js';
import { Pickup, PickupSchema } from '../src/modules/pickups/schemas/pickup.schema.js';
import { Settlement, SettlementSchema } from '../src/modules/settlements/schemas/settlement.schema.js';
import { Invoice, InvoiceSchema } from '../src/modules/invoices/schemas/invoice.schema.js';
import { AuditLog, AuditLogSchema } from '../src/common/audit/audit-log.schema.js';
import { CustomerProfile, CustomerProfileSchema } from '../src/modules/customers/schemas/customer-profile.schema.js';
import { EmployeeProfile, EmployeeProfileSchema } from '../src/modules/employees/schemas/employee-profile.schema.js';
import { PickupInventoryReceipt, PickupInventoryReceiptSchema } from '../src/modules/settlements/schemas/pickup-inventory-receipt.schema.js';

const enabled = process.env.PRICING_QA_PERSISTENCE === 'true';
const dbName = 'aslikaata_pricing_qa_20261122';
const uri = `mongodb://127.0.0.1:27228/${dbName}?replicaSet=pricingQA`;
describe.runIf(enabled)('isolated pricing MongoDB persistence', () => {
  let connection: Connection;
  let service: any;
  let category: any, kg: any, piece: any, range: any;
  let initialRates: any[];
  let completedPickup: any;
  const actorId = new Types.ObjectId();
  const customerId = new Types.ObjectId();
  const employeeUserId = new Types.ObjectId();
  const locationId = new Types.ObjectId();
  const suffix = new Types.ObjectId().toString().slice(-8).toUpperCase();
  beforeAll(async () => {
    connection = await createConnection(uri, { serverSelectionTimeoutMS: 5000 }).asPromise();
    const hello = await connection.db!.admin().command({ hello: 1 });
    const marker = await connection.db!.collection('qa_ownership').findOne({ purpose: 'isolated pricing persistence' });
    if (connection.host !== '127.0.0.1' || connection.name !== dbName || hello.setName !== 'pricingQA' ||
      !hello.isWritablePrimary || hello.hosts?.some((host: string) => host !== '127.0.0.1:27228') || !marker) {
      throw new Error('Isolated pricing database attestation failed; no fixtures were written.');
    }
    const categories = connection.model(ScrapCategory.name, ScrapCategorySchema);
    const products = connection.model(ScrapProduct.name, ScrapProductSchema);
    const rates = connection.model(ScrapRate.name, ScrapRateSchema);
    const pickups = connection.model(Pickup.name, PickupSchema);
    const audits = connection.model(AuditLog.name, AuditLogSchema);
    connection.model(Settlement.name, SettlementSchema);
    connection.model(Invoice.name, InvoiceSchema);
    connection.model(CustomerProfile.name, CustomerProfileSchema);
    connection.model(EmployeeProfile.name, EmployeeProfileSchema);
    connection.model(PickupInventoryReceipt.name, PickupInventoryReceiptSchema);
    await Promise.all([products.init(), rates.init(), pickups.init()]);
    service = Object.create(CatalogService.prototype);
    service.productModel = products;
    service.rateModel = rates;
    service.pickupModel = pickups;
    service.auditLogModel = audits;
    service.transactionRunner = new TransactionRunner(connection);
    category = await categories.create({ name: `Pricing QA ${suffix}`, code: `PQA${suffix}`, isActive: true });
    [kg, piece, range] = await products.create([
      { categoryId: category._id, name: `QA Iron ${suffix}`, code: `QAKG${suffix}`, pricingModel: 'FIXED_PER_KG', isActive: true },
      { categoryId: category._id, name: `QA Battery ${suffix}`, code: `QAPC${suffix}`, pricingModel: 'FIXED_PER_PIECE', isActive: true },
      { categoryId: category._id, name: `QA Appliance ${suffix}`, code: `QARG${suffix}`, pricingModel: 'RANGE_PER_PIECE', isActive: true },
    ]);
  }, 30_000);
  afterAll(async () => { await connection?.close(); });

  it('publishes all three models and a transactional immutable revision', async () => {
    initialRates = await Promise.all([
      service.publishProductRate({ productId: kg.id, pricingModel: 'FIXED_PER_KG', ratePerKg: 3000, reason: 'QA initial KG' }, actorId.toString(), 'SUPER_ADMIN'),
      service.publishProductRate({ productId: piece.id, pricingModel: 'FIXED_PER_PIECE', ratePerPiece: 25000, reason: 'QA initial piece' }, actorId.toString(), 'SUPER_ADMIN'),
      service.publishProductRate({ productId: range.id, pricingModel: 'RANGE_PER_PIECE', minimumPerPiece: 10000, maximumPerPiece: 40000, reason: 'QA initial range' }, actorId.toString(), 'SUPER_ADMIN'),
    ]);
    const revised = await service.publishProductRate({ productId: piece.id, expectedRateId: initialRates[1].id,
      pricingModel: 'FIXED_PER_PIECE', ratePerPiece: 30000, reason: 'QA revision' }, actorId.toString(), 'SUPER_ADMIN');
    const rates = connection.model(ScrapRate.name);
    const prior = await rates.findById(initialRates[1].id).lean() as any;
    const latest = await rates.findById(revised.id).lean() as any;
    expect(prior.effectiveTo).toBeInstanceOf(Date);
    expect(latest.previousRateId.toString()).toBe(initialRates[1].id);
    expect(latest.previousRateSnapshot.ratePerPiece).toBe(25000);
    expect(latest.measurementUnit).toBe('PIECE');
    expect(await rates.countDocuments({ productId: piece._id, effectiveTo: null })).toBe(1);
    expect(await connection.model(AuditLog.name).countDocuments({ resourceId: revised.id, action: 'SCRAP_RATE_CHANGED' })).toBe(1);
  }, 30_000);

  it('reads saved historical product values and linked payment from a completed mixed-unit pickup', async () => {
    const pickups = connection.model(Pickup.name);
    const settlements = connection.model(Settlement.name);
    const invoices = connection.model(Invoice.name);
    const employee = await connection.model(EmployeeProfile.name).create({ userId: employeeUserId, employeeCode: `EMP${suffix}`, fullName: 'QA Employee' });
    await connection.model(CustomerProfile.name).create({ userId: customerId, fullName: 'QA Customer' });
    const now = new Date();
    const pickup = await pickups.create({ pickupCode: `AK-PQA${suffix}`, customerId,
      addressSnapshot: { line1: 'QA Street', city: 'Vijayawada', state: 'Andhra Pradesh', pincode: '520001', location: { type: 'Point', coordinates: [80.62, 16.51] } },
      scheduledDate: '2026-11-22', timeSlotId: new Types.ObjectId(), timeSlotSnapshot: { startTime: '09:00', endTime: '11:00', displayLabel: '9 AM - 11 AM' },
      estimatedWeightRangeId: new Types.ObjectId(), estimatedWeightSnapshot: { name: 'QA', displayLabel: 'QA', minGrams: 0, maxGrams: 100000 },
      categories: [category._id], status: 'COMPLETED', settlementPreference: 'CASH', divisionId: locationId,
      assignment: { employeeProfileId: employee._id, employeeCode: employee.employeeCode, employeeName: employee.fullName, vehicleType: 'AUTO', vehicleNumber: 'QA-LOCAL', assignedBy: actorId },
      timestamps: { requestedAt: now, completedAt: now },
      items: [
        { productId: kg._id, productName: kg.name, categoryId: category._id, netWeightGrams: 12500, grossWeightGrams: 12500, wastageGrams: 0, pricingModel: 'FIXED_PER_KG', unit: 'KG', rateId: initialRates[0]._id, ratePerKgSnapshot: 3000, appliedUnitRatePaise: 3000, amount: 37500 },
        { productId: piece._id, productName: piece.name, categoryId: category._id, netWeightGrams: 0, grossWeightGrams: 0, wastageGrams: 0, pricingModel: 'FIXED_PER_PIECE', unit: 'PIECE', pieceCount: 3, rateId: initialRates[1]._id, ratePerKgSnapshot: 0, appliedUnitRatePaise: 25000, amount: 75000 },
        { productId: range._id, productName: range.name, categoryId: category._id, netWeightGrams: 0, grossWeightGrams: 0, wastageGrams: 0, pricingModel: 'RANGE_PER_PIECE', unit: 'PIECE', pieceCount: 2, rateId: initialRates[2]._id, ratePerKgSnapshot: 0, appliedUnitRatePaise: 25000, amount: 50000, valuationReason: 'QA evaluation' },
      ],
      totals: { grossWeightGrams: 12500, wastageGrams: 0, netWeightGrams: 12500, totalAmount: 162500 },
    });
    completedPickup = pickup;
    await settlements.create({ pickupId: pickup._id, type: 'CASH', amount: 162500, status: 'COMPLETED', idempotencyKey: `qa-${suffix}` });
    await invoices.create({ pickupId: pickup._id, invoiceNumber: `INV-PQA${suffix}`, type: 'CUSTOMER_TAX_INVOICE',
      lineItems: pickup.items.map((item: any) => ({ productId: String(item.productId), productName: item.productName,
        grossWeightGrams: item.grossWeightGrams, wastageGrams: item.wastageGrams, netWeightGrams: item.netWeightGrams,
        ratePerKgSnapshot: item.ratePerKgSnapshot, unit: item.unit, pieceCount: item.pieceCount, appliedUnitRatePaise: item.appliedUnitRatePaise, amount: item.amount })),
      grossWeightGrams: 12500, wastageGrams: 0, netWeightGrams: 12500, totalAmount: 162500 });
    const report = await service.getCompletedProductTransactions(piece.id, { serviceLocationId: locationId.toString() });
    expect(report.summary.totalPieces).toBe(3);
    expect(report.summary.totalWeightGrams).toBe(0);
    expect(report.summary.totalPaidPaise).toBe(75000);
    expect(report.items[0]).toMatchObject({ pickupCode: pickup.pickupCode, customerName: 'QA Customer',
      employeeName: 'QA Employee', unit: 'PIECE', pieceCount: 3, appliedUnitRatePaise: 25000, paidPaise: 75000,
      settlementStatus: 'COMPLETED', invoiceNumber: `INV-PQA${suffix}` });
    expect((await connection.model(ScrapRate.name).findOne({ productId: piece._id, effectiveTo: null }))?.get('ratePerPiece')).toBe(30000);
    expect((await pickups.findById(pickup.id))?.items[1].amount).toBe(75000);
  }, 30_000);

  it('persists KG and piece acquisition separately and rejects a duplicate receipt', async () => {
    const receipts = connection.model(PickupInventoryReceipt.name);
    await receipts.init();
    const invoice = await connection.model(Invoice.name).findOne({ pickupId: completedPickup._id });
    const settlement = await connection.model(Settlement.name).findOne({ pickupId: completedPickup._id });
    const document = { pickupId: completedPickup._id, pickupCode: completedPickup.pickupCode,
      idempotencyKey: `pickup-completion:${completedPickup._id}`, recordedBy: employeeUserId, divisionId: locationId,
      invoiceId: invoice!._id, settlementId: settlement!._id, status: 'AWAITING_YARD_RECEIPT',
      totalAcquisitionValuePaise: 162500,
      lines: completedPickup.items.map((item: any) => ({ productId: item.productId,
        productNameSnapshot: item.productName, categoryId: item.categoryId, rateId: item.rateId,
        pricingModel: item.pricingModel, unit: item.unit === 'PIECE' ? 'PCS' : 'KG',
        quantityGrams: item.unit === 'PIECE' ? 0 : item.netWeightGrams,
        pieceCount: item.unit === 'PIECE' ? item.pieceCount : 0,
        appliedUnitRatePaise: item.appliedUnitRatePaise, acquisitionValuePaise: item.amount })) };
    await receipts.create(document);
    const saved = await receipts.findOne({ pickupId: completedPickup._id }).lean() as any;
    expect(saved.lines.map((line: any) => [line.unit, line.quantityGrams, line.pieceCount])).toEqual([
      ['KG', 12500, 0], ['PCS', 0, 3], ['PCS', 0, 2],
    ]);
    expect(saved.totalAcquisitionValuePaise).toBe(162500);
    await expect(receipts.create(document)).rejects.toMatchObject({ code: 11000 });
  }, 30_000);

  it('allows only one concurrent publication against the same expected revision', async () => {
    const rates = connection.model(ScrapRate.name);
    const current = await rates.findOne({ productId: piece._id, effectiveTo: null });
    const publish = (ratePerPiece: number) => service.publishProductRate({
      productId: piece.id, expectedRateId: current!.id, pricingModel: 'FIXED_PER_PIECE',
      ratePerPiece, reason: 'QA concurrent update',
    }, actorId.toString(), 'SUPER_ADMIN');
    const results = await Promise.allSettled([publish(32000), publish(33000)]);
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((result) => result.status === 'rejected')).toHaveLength(1);
    expect(await rates.countDocuments({ productId: piece._id, effectiveTo: null })).toBe(1);
    const latest = await rates.findOne({ productId: piece._id, effectiveTo: null });
    expect([32000, 33000]).toContain(latest?.get('ratePerPiece'));
    expect((await connection.model(Pickup.name).findById(completedPickup.id))?.items[1].amount).toBe(75000);
  }, 30_000);
});
