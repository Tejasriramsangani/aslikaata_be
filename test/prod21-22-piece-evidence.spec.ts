import { BadRequestException, ConflictException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { PickupsService } from '../src/modules/pickups/pickups.service.js';

function makePickupsService(pickupDoc: any) {
  const pickupModel = {
    findOne: vi.fn().mockResolvedValue(pickupDoc),
    findById: vi.fn().mockResolvedValue(pickupDoc),
    findOneAndUpdate: vi.fn().mockImplementation(async (_filter: any, update: any) => {
      pickupDoc.status = update.$set.status;
      pickupDoc.__v = (pickupDoc.__v || 0) + 1;
      pickupDoc.collectionSession = update.$set.collectionSession;
      pickupDoc.confirmation = { ...(pickupDoc.confirmation || {}), summaryHash: null };
      pickupDoc.reviewSnapshots = [...(pickupDoc.reviewSnapshots || []), ...(update.$push?.reviewSnapshots ? [update.$push.reviewSnapshots] : [])];
      return pickupDoc;
    }),
  };
  const catalogService = {
    listProducts: vi.fn().mockResolvedValue([
      {
        _id: { toString: () => 'prod-piece-1' },
        categoryId: { toString: () => 'cat-1' },
        name: 'Double Door Refrigerator',
        pricingModel: 'FIXED_PER_PIECE',
        ratePerPiecePaise: 120000,
      },
    ]),
    getActiveRateForProduct: vi.fn().mockResolvedValue({
      _id: { toString: () => 'rate-1' },
      pricingModel: 'FIXED_PER_PIECE',
      ratePerPiece: 120000,
    }),
  };
  const scrapPhotoEvidence = {
    finalizeLineEvidence: vi.fn().mockResolvedValue(undefined),
    getVerifiedEvidenceForMeasurement: vi.fn().mockImplementation(async ({ lineItemId, evidenceIds }: { lineItemId: string; evidenceIds: string[] }) => {
      const pieceIds = pickupDoc.purchaseDraftLines.find((line: any) => line.lineItemId === lineItemId)?.pieceIds || [];
      return evidenceIds.map((evidenceId, index) => ({ evidenceId, pieceId: pieceIds[index], status: 'VERIFIED' }));
    },
    ),
  };
  const employeeProfileModel = {
    findOne: vi.fn().mockResolvedValue({ _id: 'emp-1', userId: 'emp-1' }),
  };
  const service = new PickupsService(
    pickupModel as any,
    {} as any,
    employeeProfileModel as any,
    {} as any,
    catalogService as any,
    {} as any,
    {} as any,
    {} as any,
    {} as any,
    {} as any,
    scrapPhotoEvidence as any,
  );
  (service as any).employeeProfileModel = employeeProfileModel;
  (service as any).pickupModel = pickupModel;
  (service as any).catalogService = catalogService;
  (service as any).scrapPhotoEvidence = scrapPhotoEvidence;
  (service as any).outboxService = { createEvent: vi.fn().mockResolvedValue(undefined) };
  return service;
}

describe('PROD-21 & PROD-22 Piece Evidence & Snapshot Idempotency', () => {
  it('rejects 2 pieces with only 1 verified photo', async () => {
    const pickup = {
      _id: 'pickup-1',
      assignment: { employeeProfileId: 'emp-1' },
      status: 'IN_PROGRESS',
      items: [],
      purchaseDraftLines: [
        { lineItemId: 'line-1', productId: 'prod-piece-1', removedAt: null, createdByEmployeeUserId: 'emp-1' },
      ],
    };
    const service = makePickupsService(pickup);

    await expect(
      service.recordItems('pickup-1', 'emp-1', {
        items: [
          {
            productId: 'prod-piece-1',
            lineItemId: 'line-1',
            pieceCount: 2,
            evidenceIds: ['ev-1'],
          },
        ],
      } as any),
    ).rejects.toThrow(
      new BadRequestException('Individual photo evidence is required for each piece (exactly 2 photo(s) required).'),
    );
  });

  it('rejects 2 pieces with excess (3) verified photos', async () => {
    const pickup = {
      _id: 'pickup-1',
      assignment: { employeeProfileId: 'emp-1' },
      status: 'IN_PROGRESS',
      items: [],
      purchaseDraftLines: [
        { lineItemId: 'line-1', productId: 'prod-piece-1', removedAt: null, createdByEmployeeUserId: 'emp-1' },
      ],
    };
    const service = makePickupsService(pickup);

    await expect(
      service.recordItems('pickup-1', 'emp-1', {
        items: [
          {
            productId: 'prod-piece-1',
            lineItemId: 'line-1',
            pieceCount: 2,
            evidenceIds: ['ev-1', 'ev-2', 'ev-3'],
          },
        ],
      } as any),
    ).rejects.toThrow(
      new BadRequestException('Individual photo evidence is required for each piece (exactly 2 photo(s) required).'),
    );
  });

  it('rejects duplicate evidence reused across purchase lines', async () => {
    const pickup = {
      _id: 'pickup-1',
      assignment: { employeeProfileId: 'emp-1' },
      status: 'IN_PROGRESS',
      items: [],
      purchaseDraftLines: [
        { lineItemId: 'line-1', productId: 'prod-piece-1', pieceIds: ['piece-1'], removedAt: null, createdByEmployeeUserId: 'emp-1' },
        { lineItemId: 'line-2', productId: 'prod-piece-1', pieceIds: ['piece-2'], removedAt: null, createdByEmployeeUserId: 'emp-1' },
      ],
    };
    const service = makePickupsService(pickup);

    await expect(
      service.recordItems('pickup-1', 'emp-1', {
        items: [
          { productId: 'prod-piece-1', lineItemId: 'line-1', pieceCount: 1, evidenceIds: ['ev-shared'] },
          { productId: 'prod-piece-1', lineItemId: 'line-2', pieceCount: 1, evidenceIds: ['ev-shared'] },
        ],
      } as any),
    ).rejects.toThrow(
      new BadRequestException('A server evidence record may be associated with only one purchase line.'),
    );
  });

  it('rejects count-only evidence without persisted server piece slots', async () => {
    const pickup = { _id: 'pickup-1', assignment: { employeeProfileId: 'emp-1' }, status: 'IN_PROGRESS', items: [],
      purchaseDraftLines: [{ lineItemId: 'line-1', productId: 'prod-piece-1', pieceIds: [], removedAt: null, createdByEmployeeUserId: 'emp-1' }] };
    const service = makePickupsService(pickup);
    await expect(service.recordItems('pickup-1', 'emp-1', { items: [{ productId: 'prod-piece-1', lineItemId: 'line-1',
      pieceCount: 1, evidenceIds: ['ev-1'] }] } as any)).rejects.toThrow('Each active server-owned piece must have its own verified photo.');
  });

  it('returns existing finalized pickup idempotently when identical snapshot is retried', async () => {
    const finalizedPickup = {
      _id: 'pickup-1',
      assignment: { employeeProfileId: 'emp-1' },
      status: 'MEASURED',
      items: [
        {
          lineItemId: 'line-1',
          productId: 'prod-piece-1',
          pricingModel: 'FIXED_PER_PIECE',
          grossWeightGrams: 0,
          wastageGrams: 0,
          pieceCount: 2,
          appliedUnitRatePaise: 120000,
          valuationReason: '',
          purchaseEvidence: [{ evidenceId: 'ev-1' }, { evidenceId: 'ev-2' }],
        },
      ],
    };
    const service = makePickupsService(finalizedPickup);

    const res = await service.recordItems('pickup-1', 'emp-1', {
      items: [
        {
          productId: 'prod-piece-1',
          lineItemId: 'line-1',
          pieceCount: 2,
          evidenceIds: ['ev-1', 'ev-2'],
        },
      ],
    } as any);

    expect(res).toBe(finalizedPickup);
  });

  it('reopens a reviewable pickup into a new revision and retains its previous summary', async () => {
    const finalizedPickup = {
      _id: 'pickup-1',
      assignment: { employeeProfileId: 'emp-1' },
      status: 'SUMMARY_READY',
      confirmation: { summaryHash: 'previous-summary', confirmedAt: null },
      collectionSession: { revisionVersion: 1 },
      totals: { totalAmount: 240000 },
      items: [
        {
          lineItemId: 'line-1',
          productId: 'prod-piece-1',
          pricingModel: 'FIXED_PER_PIECE',
          grossWeightGrams: 0,
          wastageGrams: 0,
          pieceCount: 2,
          appliedUnitRatePaise: 120000,
          valuationReason: '',
          purchaseEvidence: [{ evidenceId: 'ev-1' }, { evidenceId: 'ev-2' }],
        },
      ],
    };
    const service = makePickupsService(finalizedPickup);

    const reopened = await service.reopenForEditing('emp-1', 'pickup-1');
    expect(reopened.status).toBe('IN_PROGRESS');
    expect(reopened.collectionSession.revisionVersion).toBe(2);
    expect(reopened.confirmation.summaryHash).toBeNull();
    expect(reopened.reviewSnapshots[0]).toMatchObject({ summaryHash: 'previous-summary', summaryVersion: 0 });
  });

  it('rejects unauthorized employee attempting to record measurements', async () => {
    const pickup = {
      _id: 'pickup-1',
      assignment: { employeeProfileId: 'emp-1' },
      status: 'IN_PROGRESS',
      items: [],
      purchaseDraftLines: [
        { lineItemId: 'line-1', productId: 'prod-piece-1', removedAt: null, createdByEmployeeUserId: 'emp-1' },
      ],
    };
    const service = makePickupsService(pickup);

    await expect(
      service.recordItems('pickup-1', 'emp-other', {
        items: [
          {
            productId: 'prod-piece-1',
            lineItemId: 'line-1',
            pieceCount: 1,
            evidenceIds: ['ev-1'],
          },
        ],
      } as any),
    ).rejects.toThrow('Purchase line belongs to a different assigned employee.');
  });
});
