import { BadRequestException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { Types } from 'mongoose';
import { PickupsService } from '../src/modules/pickups/pickups.service';

const queryById = <T>(record: T) => ({
  session: async () => record,
  then: (resolve: (value: T) => unknown, reject: (error: unknown) => unknown) => Promise.resolve(record).then(resolve, reject),
});

function createServiceHarness(scrapTypesService?: any) {
  const createdDocs: any[] = [];
  const addressId = new Types.ObjectId().toString();
  const slotId = new Types.ObjectId().toString();
  const weightRangeId = new Types.ObjectId().toString();
  const customerId = new Types.ObjectId().toString();

  const pickupModel: any = {
    create: vi.fn(async (docs: any[]) => {
      const saved = {
        ...docs[0],
        _id: new Types.ObjectId(),
        save: vi.fn(),
      };
      createdDocs.push(saved);
      return [saved];
    }),
    findOne: vi.fn(() => ({ session: () => null })),
    exists: vi.fn(async () => null),
    countDocuments: vi.fn(() => ({ session: () => 0 })),
  };

  const addressModel: any = {
    findOne: vi.fn(async () => ({
        _id: addressId,
        customerId,
        label: 'HOME',
        line1: '123 Green Street',
        city: 'Vijayawada',
        state: 'Andhra Pradesh',
        pincode: '520001',
        location: { type: 'Point', coordinates: [80.62, 16.50] },
    })),
  };

  const slotModel: any = {
    findById: vi.fn(() => queryById({
      _id: slotId,
      isActive: true,
      startTime: '10:00',
      endTime: '12:00',
      displayLabel: '10:00 AM - 12:00 PM',
    })),
  };

  const weightRangeModel: any = {
    findById: vi.fn(() => queryById({
      _id: weightRangeId,
      isActive: true,
      revision: 1,
      name: 'XS',
      displayLabel: '0 - 10 kg',
      minGrams: 0,
      maxGrams: 10000,
    })),
    db: { collection: () => ({ findOneAndUpdate: vi.fn(async () => ({})) }) },
  };

  const catalogService: any = {
    listCategories: vi.fn(async () => []),
    listProducts: vi.fn(async () => []),
    getActiveRates: vi.fn(async () => []),
  };

  const sequenceService: any = {
    generatePickupCode: vi.fn(async () => 'AK-TEST-001'),
    nextPickupCode: vi.fn(async () => 'AK-TEST-001'),
    generateNextCode: vi.fn(async () => 'AK-TEST-001'),
    getNextSequence: vi.fn(async () => 1),
  };

  const classificationService: any = {
    classify: vi.fn(async () => ({
      orderType: 'WEEKLY',
      pickupSize: 'SMALL',
      customerMonthlyKg: 0,
      customerMonthlyLimitKg: 50,
    })),
    classifyOrder: vi.fn(async () => ({
      orderType: 'WEEKLY',
      pickupSize: 'SMALL',
      customerMonthlyKg: 0,
      customerMonthlyLimitKg: 50,
    })),
  };

  const divisionService: any = {
    resolveDivisionForLocation: vi.fn(async () => null),
    findDivisionForPoint: vi.fn(async () => null),
  };

  const settingsService: any = {
    getSettings: vi.fn(async () => ({ maxPickupsPerSlot: 20, advanceBookingDays: 14 })),
    getWorkingDays: vi.fn(async () => [1, 2, 3, 4, 5, 6, 7]),
    getMaxAdvanceBookingDays: vi.fn(async () => 14),
    getSlotCapacity: vi.fn(async () => 20),
  };

  const holidayService: any = {
    isHoliday: vi.fn(async () => false),
  };

  const transactionRunner: any = {
    runInTransaction: vi.fn(async (fn: any) => fn({})),
  };

  const pickupEventModel: any = {
    create: vi.fn(async () => []),
  };

  const service = new PickupsService(
    pickupModel,
    { findOne: vi.fn(), create: vi.fn() } as any, // qrTokenModel
    addressModel,
    slotModel,
    weightRangeModel,
    { findOne: vi.fn() } as any, // employeeProfileModel
    { findOne: vi.fn() } as any, // employeeDocModel
    catalogService,
    { assertCanTransition: vi.fn(), transition: vi.fn(async ({ pickup }: any) => pickup) } as any, // stateMachine
    sequenceService,
    undefined, // outboxService
    undefined, // dailyStatsService
    undefined, // classificationService
    undefined, // bulkAutoAssignService
    undefined, // routeRunsService
    undefined, // divisionService
    undefined, // customerProfileModel
    undefined, // userModel
    settingsService,
    holidayService,
    transactionRunner,
    pickupEventModel,
    undefined, // dispatchPermission
    undefined, // vehicleModel
    { pickupCompletionAccountReadiness: vi.fn(async () => ({ ready: true })) } as any, // financialPosting
    undefined, // fundAuthorization
    undefined, // paymentInstructionModel
    undefined, // physicalCash
    undefined, // scrapPhotoEvidence
    undefined, // otpChallengeModel
    undefined, // donationRecipientModel
    undefined, // settlementModel
    scrapTypesService,
    { getCanonicalDivision: vi.fn(async () => ({ _id: 'vja-id' })) } as any,
    { reverse: vi.fn(async () => ({ resolved: true, city: 'Vijayawada', state: 'Andhra Pradesh', country: 'India' })) } as any,
  );

  return {
    service,
    createdDocs,
    baseDto: {
      addressId,
      pickupSize: 'SMALL',
      scheduledDate: new Date(Date.now() + 3 * 24 * 60 * 60 * 1000 + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 10),
      timeSlotId: slotId,
      estimatedWeightRangeId: weightRangeId,
      estimatedWeightRangeRevision: 1,
      settlementPreference: 'CASH',
      deviceLocation: { lat: 16.5, lng: 80.62, accuracyMeters: 20, capturedAt: new Date().toISOString() },
    } as any,
    customerId,
  };
}

describe('Independent Quick Scrap-Type Booking Validation', () => {
  it('rejects new donation pickups before creating a record', async () => {
    const { service, createdDocs, baseDto, customerId } = createServiceHarness();
    await expect(service.requestPickup(customerId, { ...baseDto, settlementPreference: 'DONATE' })).rejects.toThrow('Choose Cash or UPI for a new pickup.');
    expect(createdDocs).toHaveLength(0);
  });
  it('accepts a single quick scrap type without official categoryIds or productIds', async () => {
    const { service, createdDocs, baseDto, customerId } = createServiceHarness();
    await service.requestPickup(customerId, { ...baseDto, selectedScrapTypes: ['paper_cardboard_plastic'] });
    expect(createdDocs).toHaveLength(1);
    expect(createdDocs[0].selectedScrapTypes).toEqual(['paper_cardboard_plastic']);
    expect(createdDocs[0].categories).toEqual([]);
    expect(createdDocs[0].requestedProducts).toEqual([]);
    expect(createdDocs[0].estimatedWeightSnapshot).toMatchObject({
      name: 'XS',
      displayLabel: '0 - 10 kg',
      minGrams: 0,
      maxGrams: 10000,
      isOpenEnded: false,
      revision: 1,
    });
  });

  it('accepts multiple quick scrap types without official categoryIds or productIds', async () => {
    const { service, createdDocs, baseDto, customerId } = createServiceHarness();
    await service.requestPickup(customerId, {
      ...baseDto,
      selectedScrapTypes: ['paper_cardboard_plastic', 'iron', 'ac'],
    });
    expect(createdDocs).toHaveLength(1);
    expect(createdDocs[0].selectedScrapTypes).toEqual(['paper_cardboard_plastic', 'iron', 'ac']);
  });

  it('accepts mixed-case codes through the active resolver and persists canonical codes with immutable mappings', async () => {
    const scrapTypesService = {
      resolveActiveByCodes: vi.fn(async () => [
        { id: 'existing-id-1', code: 'PAPER_BOOKS_CARDBOARD', name: 'Paper / Books / Cardboard', resolvedProductIds: ['existing-product-1'] },
        { id: 'existing-id-2', code: 'PLASTIC_GLASS', name: 'Plastic / Glass', resolvedProductIds: ['existing-product-2'] },
      ]),
    };
    const { service, createdDocs, baseDto, customerId } = createServiceHarness(scrapTypesService);
    await service.requestPickup(customerId, {
      ...baseDto,
      selectedScrapTypes: ['paper_books_cardboard', 'PLASTIC_GLASS'],
    });
    expect(scrapTypesService.resolveActiveByCodes).toHaveBeenCalledWith(['paper_books_cardboard', 'PLASTIC_GLASS']);
    expect(createdDocs[0].selectedScrapTypes).toEqual(['PAPER_BOOKS_CARDBOARD', 'PLASTIC_GLASS']);
    expect(createdDocs[0].selectedScrapTypeSnapshots).toMatchObject([
      { id: 'existing-id-1', code: 'PAPER_BOOKS_CARDBOARD', name: 'Paper / Books / Cardboard', mappedProductIds: ['existing-product-1'] },
      { id: 'existing-id-2', code: 'PLASTIC_GLASS', name: 'Plastic / Glass', mappedProductIds: ['existing-product-2'] },
    ]);
  });

  it('rejects case-insensitive duplicate selections', async () => {
    const { service, baseDto, customerId } = createServiceHarness();
    await expect(service.requestPickup(customerId, {
      ...baseDto,
      selectedScrapTypes: ['IRON_HEAVY_IRON', 'iron_heavy_iron'],
    })).rejects.toThrow('Duplicate scrap types are not allowed.');
  });

  it('rejects archived selections returned as unavailable by the active resolver', async () => {
    const scrapTypesService = { resolveActiveByCodes: vi.fn(async () => []) };
    const { service, baseDto, customerId } = createServiceHarness(scrapTypesService);
    await expect(service.requestPickup(customerId, {
      ...baseDto,
      selectedScrapTypes: ['COPPER_BRASS_ALUMINIUM'],
    })).rejects.toThrow('One or more selected scrap types are unavailable. Please refresh and try again.');
  });

  it('rejects unknown scrap type identifiers', async () => {
    const { service, baseDto, customerId } = createServiceHarness();
    await expect(
      service.requestPickup(customerId, { ...baseDto, selectedScrapTypes: ['not_a_valid_scrap_type'] }),
    ).rejects.toThrow(BadRequestException);
  });

  it('rejects duplicate scrap type identifiers', async () => {
    const { service, baseDto, customerId } = createServiceHarness();
    await expect(
      service.requestPickup(customerId, { ...baseDto, selectedScrapTypes: ['iron', 'iron'] }),
    ).rejects.toThrow(BadRequestException);
  });

  it('rejects booking when neither selectedScrapTypes nor categoryIds are provided', async () => {
    const { service, baseDto, customerId } = createServiceHarness();
    await expect(service.requestPickup(customerId, { ...baseDto })).rejects.toThrow(
      'Please select at least one scrap type.',
    );
  });
});
