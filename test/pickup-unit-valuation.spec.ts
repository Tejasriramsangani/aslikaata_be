import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PickupStatus } from '../src/modules/pickups/schemas/pickup-status.enum.js';
import { PickupsService } from '../src/modules/pickups/pickups.service.js';

const prior = { NODE_ENV: process.env.NODE_ENV, E2E_BROWSER_TESTS: process.env.E2E_BROWSER_TESTS,
  E2E_ISOLATION_CONFIRMED: process.env.E2E_ISOLATION_CONFIRMED, ENABLE_UNIT_AWARE_PICKUP_SETTLEMENT: process.env.ENABLE_UNIT_AWARE_PICKUP_SETTLEMENT,
  CLOUDINARY_CLOUD_NAME: process.env.CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY: process.env.CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET: process.env.CLOUDINARY_API_SECRET };
afterEach(() => { for (const [key, value] of Object.entries(prior)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; } });
const id = (n: number) => n.toString().padStart(24, '0');
const draftLine = (line: number, productId = id(10 + line), pieceIds: string[] = []) => ({ lineItemId: `server-line-${line}`, productId, pieceIds,
  createdByEmployeeUserId: id(9), idempotencyKey: `line-${line}`, customerRequested: true, createdAt: new Date(), removedAt: null });
function harness() {
  const service: any = Object.create(PickupsService.prototype);
  const pickup: any = { _id: { toString: () => id(1) }, pickupCode: 'QA-UNIT', customerId: id(2),
    assignment: { employeeProfileId: id(3) }, status: PickupStatus.IN_PROGRESS, items: [], totals: {}, timestamps: {} };
  const products = [
    { _id: { toString: () => id(11) }, categoryId: { toString: () => id(4) }, name: 'Iron', pricingModel: 'FIXED_PER_KG' },
    { _id: { toString: () => id(12) }, categoryId: { toString: () => id(4) }, name: 'Battery', pricingModel: 'FIXED_PER_PIECE' },
    { _id: { toString: () => id(13) }, categoryId: { toString: () => id(4) }, name: 'Appliance', pricingModel: 'RANGE_PER_PIECE' },
  ];
  pickup.purchaseDraftLines = [draftLine(1)];
  const rates = [
    { _id: { toString: () => id(21) }, pricingModel: 'FIXED_PER_KG', ratePerKg: 3000 },
    { _id: { toString: () => id(22) }, pricingModel: 'FIXED_PER_PIECE', ratePerPiece: 25000 },
    { _id: { toString: () => id(23) }, pricingModel: 'RANGE_PER_PIECE', minimumPerPiece: 10000, maximumPerPiece: 40000 },
  ];
  service.employeeProfileModel = { findOne: async () => ({ _id: { toString: () => id(3) }, fullName: 'QA Employee' }) };
  service.pickupModel = { findById: () => Object.assign(Promise.resolve(pickup), { session: async () => pickup }) };
  service.catalogService = { listProducts: async () => products, getActiveRateForProduct: async (productId: string) => rates[Number(productId) - 11] };
  const evidenceForLine = ({ lineItemId, evidenceIds }: { lineItemId: string; evidenceIds: string[] }) => {
    const ids = pickup.purchaseDraftLines.find((line: any) => line.lineItemId === lineItemId)?.pieceIds || [];
    return evidenceIds.map((evidenceId, index) => ({ evidenceId, pieceId: ids[index],
    uploadedBy: id(9), uploadedAt: new Date('2026-11-28T00:00:00Z'), verifiedAt: new Date('2026-11-28T00:01:00Z'),
    verificationStatus: 'VERIFIED',
  }));
  };
  service.scrapPhotoEvidence = { getVerifiedEvidenceForMeasurement: evidenceForLine, finalizeEvidenceForMeasurement: vi.fn(async ({ lineItemId, evidenceIds }: { lineItemId: string; evidenceIds: string[] }) => evidenceForLine({ lineItemId, evidenceIds }).map((entry) => ({
    ...entry,
    finalizedAt: new Date('2026-11-28T00:02:00Z'), verificationStatus: 'FINALIZED',
  }))) };
  service.stateMachine = { transition: vi.fn(async ({ toStatus }: { toStatus: PickupStatus }) => { pickup.status = toStatus; return pickup; }) };
  service.transactionRunner = { runInTransaction: async (work: (session: object) => Promise<unknown>) => work({}) };
  return { service, pickup, products, rates };
}

describe('pickup unit valuation', () => {
  const evidenceByLine: Record<string, string> = {
    'server-line-1': '123e4567-e89b-42d3-a456-426614174001',
    'server-line-2': '123e4567-e89b-42d3-a456-426614174002',
    'server-line-3': '123e4567-e89b-42d3-a456-426614174003',
  };
  const withEvidence = (item: Record<string, unknown>) => ({ ...item, evidenceIds: [evidenceByLine[String(item.lineItemId)]] });
  beforeEach(() => { process.env.CLOUDINARY_CLOUD_NAME = 'se1test'; process.env.CLOUDINARY_API_KEY = 'test'; process.env.CLOUDINARY_API_SECRET = 'test'; });
  it('keeps mixed KG and piece quantities separate while summing paise', async () => {
    process.env.NODE_ENV = 'test'; process.env.E2E_BROWSER_TESTS = 'true'; process.env.E2E_ISOLATION_CONFIRMED = 'true'; process.env.ENABLE_UNIT_AWARE_PICKUP_SETTLEMENT = 'true';
    const { service, pickup } = harness();
    pickup.purchaseDraftLines = [draftLine(1), draftLine(2, id(12), ['piece-2-a', 'piece-2-b', 'piece-2-c']), draftLine(3, id(13), ['piece-3-a', 'piece-3-b'])];
    await service.recordItems(id(1), id(9), { items: [
      withEvidence({ lineItemId: 'server-line-1', productId: id(11), grossWeightGrams: 12500, wastageGrams: 0 }),
      { lineItemId: 'server-line-2', productId: id(12), pieceCount: 3, evidenceIds: ['ev-line-2-a', 'ev-line-2-b', 'ev-line-2-c'] },
      { lineItemId: 'server-line-3', productId: id(13), pieceCount: 2, evaluatedRatePaise: 25000, valuationReason: 'Inspected and working', evidenceIds: ['ev-line-3-a', 'ev-line-3-b'] },
    ] });
    expect(pickup.items.map((item: any) => [item.unit, item.amount])).toEqual([['KG', 37500], ['PIECE', 75000], ['PIECE', 50000]]);
    expect(pickup.totals).toMatchObject({ netWeightGrams: 12500, totalPieceCount: 5, totalAmount: 162500 });
    expect(pickup.items[2]).toMatchObject({ appliedUnitRatePaise: 25000, pieceCount: 2, evaluatedBy: id(9) });
    expect(pickup.items[0].purchaseEvidence[0]).toMatchObject({ evidenceId: evidenceByLine['server-line-1'], verificationStatus: 'FINALIZED',
      uploadedAt: new Date('2026-11-28T00:00:00Z'), verifiedAt: new Date('2026-11-28T00:01:00Z'), finalizedAt: new Date('2026-11-28T00:02:00Z') });
  });

  it('finalizes two separate purchase lines for the same product with independent evidence', async () => {
    const { service, pickup } = harness();
    pickup.purchaseDraftLines = [draftLine(1), draftLine(2, id(11))];
    await service.recordItems(id(1), id(9), { items: [
      withEvidence({ lineItemId: 'server-line-1', productId: id(11), grossWeightGrams: 2000 }),
      withEvidence({ lineItemId: 'server-line-2', productId: id(11), grossWeightGrams: 3000 }),
    ] });
    expect(pickup.items).toHaveLength(2);
    expect(pickup.items.map((item: any) => item.lineItemId)).toEqual(['server-line-1', 'server-line-2']);
    expect(pickup.items.map((item: any) => item.purchaseEvidence[0].evidenceId)).toEqual([
      evidenceByLine['server-line-1'], evidenceByLine['server-line-2'],
    ]);
    expect(pickup.totals).toMatchObject({ netWeightGrams: 5000, totalPieceCount: 0, totalAmount: 15000 });
  });

  it('rejects piece valuations outside the published range while allowing operational piece valuation', async () => {
    const { service, pickup } = harness();
    pickup.purchaseDraftLines = [draftLine(2, id(12), ['piece-2-a'])];
    await service.recordItems(id(1), id(9), { items: [withEvidence({ lineItemId: 'server-line-2', productId: id(12), pieceCount: 1 })] });
    expect(pickup.items[0]).toMatchObject({ unit: 'PIECE', pieceCount: 1, amount: 25000 });
    pickup.items = [];
    pickup.purchaseDraftLines = [draftLine(3, id(13), ['piece-3-a', 'piece-3-b'])];
    await expect(service.recordItems(id(1), id(9), { items: [withEvidence({ lineItemId: 'server-line-3', productId: id(13), pieceCount: 2, evaluatedRatePaise: 41000, valuationReason: 'Inspected' })] })).rejects.toThrow('published range');
  });

  it('rejects measurements expressed in the wrong unit and rates supplied for fixed products', async () => {
    process.env.NODE_ENV = 'test'; process.env.E2E_BROWSER_TESTS = 'true'; process.env.E2E_ISOLATION_CONFIRMED = 'true'; process.env.ENABLE_UNIT_AWARE_PICKUP_SETTLEMENT = 'true';
    const { service, pickup } = harness();
    await expect(service.recordItems(id(1), id(9), { items: [withEvidence({ lineItemId: 'server-line-1', productId: id(11), pieceCount: 2 })] }))
      .rejects.toThrow('weight for KG items');
    pickup.purchaseDraftLines = [draftLine(2)];
    await expect(service.recordItems(id(1), id(9), { items: [withEvidence({ lineItemId: 'server-line-2', productId: id(12), pieceCount: 2, grossWeightGrams: 1000 })] }))
      .rejects.toThrow('weight for KG items');
    await expect(service.recordItems(id(1), id(9), { items: [withEvidence({ lineItemId: 'server-line-2', productId: id(12), pieceCount: 2, evaluatedRatePaise: 25000 })] }))
      .rejects.toThrow('fixed piece rate');
  });

  it('rejects non-positive or fractional piece counts and requires server-owned photo evidence', async () => {
    const { service, pickup } = harness();
    pickup.purchaseDraftLines = [draftLine(2)];
    await expect(service.recordItems(id(1), id(9), { items: [withEvidence({ lineItemId: 'server-line-2', productId: id(12), pieceCount: 1.5 })] }))
      .rejects.toThrow('positive piece count');
    await expect(service.recordItems(id(1), id(9), { items: [withEvidence({ lineItemId: 'server-line-2', productId: id(12), pieceCount: 0 })] }))
      .rejects.toThrow('positive piece count');
    await expect(service.recordItems(id(1), id(9), { items: [withEvidence({ lineItemId: 'server-line-2', productId: id(12), pieceCount: 100001 })] }))
      .rejects.toThrow('positive piece count');
    await expect(service.recordItems(id(1), id(9), { items: [{ lineItemId: 'server-line-2', productId: id(12), pieceCount: 2 }] }))
      .rejects.toThrow('photo evidence');
    expect(pickup.items).toHaveLength(0);
  });

  it('rejects an employee who is not assigned to the pickup', async () => {
    const { service } = harness();
    service.employeeProfileModel.findOne = async () => ({ _id: { toString: () => id(4) }, fullName: 'Other Employee' });
    await expect(service.recordItems(id(1), id(8), { items: [withEvidence({ lineItemId: 'server-line-1', productId: id(11), grossWeightGrams: 1000 })] }))
      .rejects.toThrow('Access denied');
  });

  it('uses the published rate at measurement time and locks its revision and amount', async () => {
    const { service, pickup, rates } = harness();
    rates[0].ratePerKg = 3250;
    rates[0]._id = { toString: () => id(24) };
    await service.recordItems(id(1), id(9), { items: [withEvidence({ lineItemId: 'server-line-1', productId: id(11), grossWeightGrams: 2000 })] });
    expect(pickup.items[0]).toMatchObject({ rateId: id(24), ratePerKgSnapshot: 3250, appliedUnitRatePaise: 3250, amount: 6500 });
    rates[0].ratePerKg = 5000;
    expect(pickup.items[0]).toMatchObject({ rateId: id(24), ratePerKgSnapshot: 3250, amount: 6500 });
  });

  it('rejects a measurement that omits any active server purchase line', async () => {
    process.env.NODE_ENV = 'test'; process.env.E2E_BROWSER_TESTS = 'true'; process.env.E2E_ISOLATION_CONFIRMED = 'true'; process.env.ENABLE_UNIT_AWARE_PICKUP_SETTLEMENT = 'true';
    const { service, pickup } = harness();
    pickup.purchaseDraftLines = [draftLine(1), draftLine(2)];
    await expect(service.recordItems(id(1), id(9), { items: [withEvidence({ lineItemId: 'server-line-1', productId: id(11), grossWeightGrams: 2000 })] }))
      .rejects.toThrow(/exactly every active purchase line/i);
    expect(pickup.items).toHaveLength(0);
    expect(service.scrapPhotoEvidence.finalizeEvidenceForMeasurement).not.toHaveBeenCalled();
  });

  it('allows removed draft lines to be excluded from the required measurement set', async () => {
    const { service, pickup } = harness();
    pickup.purchaseDraftLines = [draftLine(1), { ...draftLine(2), removedAt: new Date() }];
    await service.recordItems(id(1), id(9), { items: [withEvidence({ lineItemId: 'server-line-1', productId: id(11), grossWeightGrams: 2000 })] });
    expect(pickup.items).toHaveLength(1);
    expect(pickup.items[0].lineItemId).toBe('server-line-1');
  });

  it('allows a new editable revision to change weight while rejecting cross-product associations', async () => {
    const { service, pickup } = harness();
    const input = () => ({ items: [withEvidence({ lineItemId: 'server-line-1', productId: id(11), grossWeightGrams: 2000 })] });
    await service.recordItems(id(1), id(9), input());
    const firstLineId = pickup.items[0].lineItemId;
    pickup.status = PickupStatus.IN_PROGRESS;
    const version = pickup.summaryVersion;
    await service.recordItems(id(1), id(9), input());
    expect(pickup.items[0]).toMatchObject({ lineItemId: firstLineId, grossWeightGrams: 2000 });
    expect(pickup.summaryVersion).toBe(version + 1);
    pickup.status = PickupStatus.IN_PROGRESS;
    await service.recordItems(id(1), id(9), { items: [withEvidence({ lineItemId: firstLineId, productId: id(11), grossWeightGrams: 2500 })] });
    expect(pickup.items[0]).toMatchObject({ grossWeightGrams: 2500, ratePerKgSnapshot: 3000, amount: 7500 });
    await expect(service.recordItems(id(1), id(9), { items: [withEvidence({ lineItemId: firstLineId, productId: id(12), pieceCount: 1 })] }))
      .rejects.toThrow(/every active purchase line/i);
  });

  it('rejects final measurement against a removed draft line', async () => {
    const { service, pickup } = harness();
    pickup.purchaseDraftLines[0].removedAt = new Date();
    await expect(service.recordItems(id(1), id(9), { items: [withEvidence({
      lineItemId: 'server-line-1', productId: id(11), grossWeightGrams: 2000,
    })] })).rejects.toThrow(/every active purchase line/i);
  });

  it('rejects a trusted-looking generic Cloudinary URL without server evidence references', async () => {
    const { service } = harness();
    await expect(service.recordItems(id(1), id(9), { items: [{ lineItemId: 'server-line-1', productId: id(11),
      grossWeightGrams: 2000, evidenceUrls: ['https://res.cloudinary.com/se1test/image/upload/arbitrary.jpg'] }] }))
      .rejects.toThrow(/client-supplied image URLs are not accepted/i);
  });

  it('rejects a product deactivated after booking before measurement', async () => {
    const { service } = harness();
    service.catalogService.listProducts = async () => [];
    await expect(service.recordItems(id(1), id(9), { items: [withEvidence({ lineItemId: 'server-line-1', productId: id(11), grossWeightGrams: 1000 })] }))
      .rejects.toThrow('no longer active');
  });

  it('rejects a product with no currently published rate', async () => {
    const { service } = harness();
    service.catalogService.getActiveRateForProduct = async () => { throw new Error('No active rate'); };
    await expect(service.recordItems(id(1), id(9), { items: [withEvidence({ lineItemId: 'server-line-1', productId: id(11), grossWeightGrams: 1000 })] }))
      .rejects.toThrow('No active rate');
  });

  it('does not finalize piece quantities without a published piece rate', async () => {
    const { service, pickup } = harness();
    pickup.purchaseDraftLines = [draftLine(2)];
    service.catalogService.getActiveRateForProduct = async () => { throw new Error('No active rate'); };
    await expect(service.recordItems(id(1), id(9), { items: [withEvidence({ lineItemId: 'server-line-2', productId: id(12), pieceCount: 2 })] }))
      .rejects.toThrow('No active rate');
    expect(pickup.items).toHaveLength(0);
  });
});
