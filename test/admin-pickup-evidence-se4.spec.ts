import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { aggregate } from 'mingo';
import { StaffRole } from '../src/common/decorators/staff-access.decorator.js';
import { UserRole } from '../src/common/decorators/roles.decorator.js';
import { AdminPickupEvidenceService } from '../src/modules/pickups/admin-pickup-evidence.service.js';
import { PickupStatus } from '../src/modules/pickups/schemas/pickup-status.enum.js';

const OID = (n: number) => n.toString(16).padStart(24, '0');

function buildAdminEvidenceHarness(pickupsSeed: any[], custPhotosSeed: any[] = [], empEvidenceSeed: any[] = []) {
  const divisionId = OID(20);
  const otherDivisionId = OID(21);
  const empProfileId = OID(30);
  const empUserId = OID(31);
  const customerId = OID(10);

  const pickups = [...pickupsSeed];
  const custPhotos = [...custPhotosSeed];
  const empEvidence = [...empEvidenceSeed];
  const reviews: any[] = [];
  const pickupEvents: any[] = [];
  const users = [{ _id: customerId, name: 'Test Customer', mobile: '9810000010' }];
  const employees = [{ _id: empProfileId, userId: empUserId, fullName: 'Test Picker', employeeCode: 'EMP-01' }];
  const adminCreds = [
    { _id: OID(50), userId: OID(51), role: StaffRole.DISPATCHER, divisionId },
    { _id: OID(52), userId: OID(53), role: StaffRole.DISPATCHER, divisionId: otherDivisionId },
    { _id: OID(54), userId: OID(55), role: StaffRole.ACCOUNTANT, divisionId },
  ];

  const match = (row: any, filter: Record<string, any>): boolean => {
    for (const [k, v] of Object.entries(filter)) {
      const actual = k.split('.').reduce((acc, part) => acc?.[part], row);
      if (v && typeof v === 'object' && !(v instanceof Date) && !Array.isArray(v)) {
        if ('$in' in v && !v.$in.some((item: any) => String(item) === String(actual))) return false;
        if ('$gte' in v && String(actual ?? '') < String(v.$gte)) return false;
        if ('$lte' in v && String(actual ?? '') > String(v.$lte)) return false;
        continue;
      }
      if (String(actual ?? '') !== String(v ?? '')) return false;
    }
    return true;
  };

  const makeFind = (arr: any[]) => (filter: Record<string, any> = {}) => {
    let list = arr.filter((r) => match(r, filter));
    const chain: any = {
      sort: () => chain,
      limit: (n: number) => { list = list.slice(0, n); return chain; },
      then: (res: any, rej: any) => Promise.resolve(list).then(res, rej),
    };
    return chain;
  };

  const aggregationSources: Record<string, any[]> = {
    users,
    employeeprofiles: employees,
    customer_pickup_photos: custPhotos,
    scrap_photo_evidence: empEvidence,
  };
  let aggregateCalls = 0;
  const aggregationPipelines: any[][] = [];
  const pickupModel = {
    findById: async (id: string) => pickups.find((p) => String(p._id) === String(id)) || null,
    find: makeFind(pickups),
    collection: { aggregate: (pipeline: any[]) => {
      aggregateCalls += 1;
      aggregationPipelines.push(pipeline);
      // Mingo does not emulate BSON ObjectId conversion; stringify only pipeline IDs in this synthetic test.
      const rows = aggregate(JSON.parse(JSON.stringify(pickups)), JSON.parse(JSON.stringify(pipeline)), {
        collectionResolver: (name: string) => JSON.parse(JSON.stringify(aggregationSources[name] || [])),
      });
      return {
        toArray: async () => rows,
        async *[Symbol.asyncIterator]() { for (const row of rows) yield row; },
      };
    } },
  };
  const customerPhotoModel = { find: makeFind(custPhotos) };
  const employeeEvidenceModel = {
    find: makeFind(empEvidence),
    findOne: async (filter: Record<string, any>) => empEvidence.find((e) => match(e, filter)) || null,
  };
  function ReviewModel(this: any, doc: any) {
    Object.assign(this, { reviewId: `rev-${reviews.length + 1}`, ...doc });
    this.save = async () => { reviews.push(this); return this; };
  }
  ReviewModel.find = makeFind(reviews);

  const service = new AdminPickupEvidenceService(
    pickupModel as any,
    customerPhotoModel as any,
    employeeEvidenceModel as any,
    ReviewModel as any,
    { find: makeFind(pickupEvents) } as any,
    { find: makeFind(employees) } as any,
    { find: makeFind(users) } as any,
    { findOne: async (f: any) => adminCreds.find((a) => match(a, f)) || null } as any,
  );

  return {
    service,
    reviews,
    divisionId,
    otherDivisionId,
    customerId,
    empProfileId,
    empUserId,
    getAggregateCalls: () => aggregateCalls,
    getAggregationPipelines: () => aggregationPipelines,
    superAdmin: { userId: OID(1), roles: [UserRole.ADMIN], staffRole: StaffRole.SUPER_ADMIN },
    dispatcher: { userId: OID(51), roles: [UserRole.ADMIN], staffRole: StaffRole.DISPATCHER },
    accountant: { userId: OID(55), roles: [UserRole.ADMIN], staffRole: StaffRole.ACCOUNTANT },
    otherDispatcher: { userId: OID(53), roles: [UserRole.ADMIN], staffRole: StaffRole.DISPATCHER },
  };
}

describe('SE-4 Admin Pickup Evidence Aggregation, Security & Reporting', () => {
  it('keeps 10,000 synthetic pickups on stable later pages and returns only requested page rows', async () => {
    const pickups = Array.from({ length: 10_000 }, (_, index) => ({
      _id: OID(6000 + index), pickupCode: `AK-SCALE-${String(index).padStart(4, '0')}`,
      customerId: OID(10), divisionId: OID(index >= 7_500 ? 21 : 20),
      status: PickupStatus.IN_PROGRESS, scheduledDate: index % 2 ? '2026-11-27' : '2026-11-28',
      purchaseDraftLines: [], items: [], createdAt: new Date(1_800_000_000_000 + index),
    }));
    const h = buildAdminEvidenceHarness(pickups);
    const result = await h.service.listPickupEvidence(h.dispatcher, { page: 375, limit: 20 });
    expect(h.getAggregationPipelines()[0]?.find((stage) => stage.$skip !== undefined)?.$skip).toBe(7_480);
    expect(h.getAggregationPipelines()[0]?.find((stage) => stage.$sort !== undefined)?.$sort).toMatchObject({ createdAt: -1 });
    expect(aggregate(pickups, JSON.parse(JSON.stringify(h.getAggregationPipelines()[0]!.slice(0, 1))), {
      collectionResolver: () => [],
    })).toHaveLength(7_500);
    expect(result.total).toBe(7_500);
    expect(result.items).toHaveLength(20);
    expect(result.items.map((row) => row.pickupCode)).toEqual(
      Array.from({ length: 20 }, (_, index) => `AK-SCALE-${String(19 - index).padStart(4, '0')}`),
    );
    expect(h.getAggregateCalls()).toBe(2);
    const scopedDate = await h.service.listPickupEvidence(h.dispatcher, {
      page: 188, limit: 20, dateFrom: '2026-11-28', dateTo: '2026-11-28', sortBy: 'pickupCode', sortDirection: 'asc',
    });
    expect(scopedDate.total).toBe(3_750);
    expect(scopedDate.items.map((row) => row.pickupCode)).toEqual(
      Array.from({ length: 10 }, (_, index) => `AK-SCALE-${String(7_480 + index * 2).padStart(4, '0')}`),
    );
    expect(h.getAggregateCalls()).toBe(4);
  }, 20_000);

  it('keeps summary-card groups consistent with their filters and rejects malformed pagination', async () => {
    const makePickup = (index: number, status: PickupStatus) => ({
      _id: OID(5000 + index), pickupCode: `AK-GROUP-${index}`, customerId: OID(10),
      divisionId: OID(20), status, scheduledDate: '2026-11-28',
      purchaseDraftLines: [{ lineItemId: `line-${index}`, productId: OID(201), removedAt: null }],
      items: [],
    });
    const pickups = [
      makePickup(0, PickupStatus.IN_PROGRESS),
      makePickup(1, PickupStatus.CANCELLED),
      makePickup(2, PickupStatus.IN_PROGRESS),
      makePickup(3, PickupStatus.COMPLETED),
    ];
    const evidence = [
      { pickupId: pickups[2]._id, lineItemId: 'line-2', productId: OID(201), employeeId: OID(31), status: 'FAILED' },
    ];
    const h = buildAdminEvidenceHarness(pickups, [], evidence);
    const all = await h.service.listPickupEvidence(h.dispatcher, {});
    const incomplete = await h.service.listPickupEvidence(h.dispatcher, { evidenceStatus: 'INCOMPLETE_GROUP' });
    const exceptions = await h.service.listPickupEvidence(h.dispatcher, { evidenceStatus: 'EXCEPTION_GROUP' });
    expect(incomplete.items.map((row) => row.evidenceStatus).sort()).toEqual(['INCOMPLETE', 'IN_PROGRESS']);
    expect(incomplete.total).toBe(all.summary.incompleteEmployeeEvidence);
    expect(exceptions.items.map((row) => row.evidenceStatus).sort()).toEqual(['EXCEPTION_DETECTED', 'VERIFICATION_FAILED']);
    expect(exceptions.total).toBe(all.summary.evidenceExceptions);
    await expect(h.service.listPickupEvidence(h.dispatcher, { page: Number.NaN })).rejects.toBeInstanceOf(BadRequestException);
    await expect(h.service.listPickupEvidence(h.dispatcher, { limit: 101 })).rejects.toBeInstanceOf(BadRequestException);
    await expect(h.service.listPickupEvidence(h.dispatcher, { dateFrom: '2026-02-31' })).rejects.toBeInstanceOf(BadRequestException);
    await expect(h.service.listPickupEvidence(h.dispatcher, { dateFrom: '2026-11-29', dateTo: '2026-11-28' })).rejects.toBeInstanceOf(BadRequestException);
    await expect(h.service.listPickupEvidence(h.dispatcher, { sortDirection: '$where' })).rejects.toBeInstanceOf(BadRequestException);
  });

  it('batches evidence for pickups beyond the first 100 and enforces location scope', async () => {
    const pickups = Array.from({ length: 125 }, (_, index) => ({
      _id: OID(1000 + index),
      pickupCode: `AK-BATCH-${index}`,
      customerId: OID(10),
      divisionId: OID(index === 124 ? 21 : 20),
      status: PickupStatus.COMPLETED,
      scheduledDate: '2026-11-28',
      purchaseDraftLines: [],
      items: [],
    }));
    const h = buildAdminEvidenceHarness(pickups);
    const visiblePage = pickups.slice(110, 125).map((pickup) => pickup._id);
    const adminResult = await h.service.getPickupEvidenceBatch(visiblePage, h.dispatcher);
    expect(adminResult.items).toHaveLength(14);
    expect(adminResult.items[0].pickupId).toBe(OID(1110));
    expect(adminResult.items.some((item) => item.pickupId === OID(1124))).toBe(false);
    const superResult = await h.service.getPickupEvidenceBatch(visiblePage, h.superAdmin);
    expect(superResult.items).toHaveLength(15);
    await expect(h.service.getPickupEvidenceBatch([OID(1000), 'invalid'], h.superAdmin)).rejects.toBeInstanceOf(BadRequestException);
    await expect(h.service.getPickupEvidenceBatch(Array.from({ length: 101 }, (_, i) => OID(i + 1)), h.superAdmin)).rejects.toBeInstanceOf(BadRequestException);
  });

  it('paginates and exports matching evidence beyond the former 300-pickup cap', async () => {
    const pickups = Array.from({ length: 325 }, (_, index) => ({
      _id: OID(2000 + index), pickupCode: `AK-EXPORT-${index}`,
      customerId: OID(10), divisionId: OID(20), status: PickupStatus.COMPLETED,
      scheduledDate: '2026-11-28', purchaseDraftLines: [], items: [],
    }));
    const h = buildAdminEvidenceHarness(pickups);
    const page = await h.service.listPickupEvidence(h.dispatcher, { page: 17, limit: 20 });
    expect(page.total).toBe(325);
    expect(page.items).toHaveLength(5);
    expect(page.items[4].pickupId).toBe(OID(2324));
    let csv = '';
    for await (const chunk of h.service.streamPickupEvidenceCsv(h.dispatcher, {})) csv += chunk;
    expect(csv.trimEnd().split('\n')).toHaveLength(326);
    expect(csv).toContain('AK-EXPORT-324');
    const sorted = await h.service.listPickupEvidence(h.dispatcher, { sortBy: 'pickupCode', sortDirection: 'desc', limit: 20 });
    expect(sorted.items[0].pickupCode).toBe('AK-EXPORT-99');
    await expect(h.service.listPickupEvidence(h.dispatcher, { sortBy: '$where' })).rejects.toBeInstanceOf(BadRequestException);
  });
  it('tracks assigned coverage separately from historical capturing employee attribution', async () => {
    const pickupId = OID(3000);
    const h = buildAdminEvidenceHarness([{
      _id: pickupId, pickupCode: 'AK-REASSIGNED', customerId: OID(10),
      divisionId: OID(20), status: PickupStatus.COMPLETED, scheduledDate: '2026-11-28',
      assignment: { employeeProfileId: OID(30) },
      purchaseDraftLines: ['captured-line', 'pending-line', 'failed-line'].map((lineItemId) => ({ lineItemId, productId: OID(201), removedAt: null })),
      items: ['captured-line', 'pending-line', 'failed-line'].map((lineItemId) => ({ lineItemId, productId: OID(201), unit: 'KG', amount: 100 })),
    }], [], [{
      pickupId, lineItemId: 'captured-line', productId: OID(201), employeeId: OID(99),
      status: 'FINALIZED', evidenceId: 'historical-capture',
    }, {
      pickupId, lineItemId: 'pending-line', productId: OID(201), employeeId: OID(99),
      status: 'PENDING', evidenceId: 'historical-pending',
    }, {
      pickupId, lineItemId: 'failed-line', productId: OID(201), employeeId: OID(99),
      status: 'FAILED', evidenceId: 'historical-failed',
    }]);
    const summary = await h.service.getEmployeeEvidenceSummary(h.dispatcher, {});
    expect(summary.assigned).toMatchObject([{
      employeeProfileId: OID(30), applicablePickups: 1, applicableLines: 3,
      verifiedLines: 1, pendingLines: 1, failedLines: 1, missingLines: 0, finalizedLines: 1,
    }]);
    expect(summary.captured).toMatchObject([{ employeeUserId: OID(99), verifiedLines: 1, pendingLines: 1, failedLines: 1 }]);
    expect(summary).toMatchObject({ assignedHasNext: false, capturedHasNext: false, page: 1, limit: 25 });
    expect((await h.service.listPickupEvidence(h.dispatcher, { capturingEmployeeId: OID(99) })).items).toHaveLength(1);
    expect((await h.service.listPickupEvidence(h.dispatcher, { capturingEmployeeId: OID(31) })).items).toHaveLength(0);
    expect((await h.service.getEmployeeEvidenceSummary(h.otherDispatcher, {})).assigned).toHaveLength(0);
  });
  it('includes pending and failed attempts in capturing-employee filters', async () => {
    const pickupId = OID(3100);
    const h = buildAdminEvidenceHarness([{
      _id: pickupId, pickupCode: 'AK-FAILED-CAPTURE', customerId: OID(10), divisionId: OID(20),
      status: PickupStatus.IN_PROGRESS, scheduledDate: '2026-11-28',
      purchaseDraftLines: [{ lineItemId: 'failed-line', productId: OID(201), removedAt: null }],
      items: [{ lineItemId: 'failed-line', productId: OID(201), unit: 'KG', amount: 100 }],
    }], [], [{ pickupId, lineItemId: 'failed-line', productId: OID(201), employeeId: OID(99), status: 'FAILED' }]);
    const report = await h.service.listPickupEvidence(h.dispatcher, { capturingEmployeeId: OID(99) });
    expect(report.items).toHaveLength(1);
    expect(report.items[0]).toMatchObject({ pickupCode: 'AK-FAILED-CAPTURE', evidenceStatus: 'VERIFICATION_FAILED' });
  });
  it('bounds employee-wise aggregation pages within the authorized location', async () => {
    const pickups = Array.from({ length: 60 }, (_, index) => ({
      _id: OID(12_000 + index), pickupCode: `AK-EMP-${String(index).padStart(3, '0')}`,
      customerId: OID(10), divisionId: OID(20), status: PickupStatus.COMPLETED,
      scheduledDate: '2026-11-28', assignment: { employeeProfileId: OID(100 + index) },
      purchaseDraftLines: [{ lineItemId: `line-${index}`, productId: OID(201), removedAt: null }],
      items: [{ lineItemId: `line-${index}`, productId: OID(201), unit: 'KG', amount: 100 }],
    }));
    const h = buildAdminEvidenceHarness(pickups);
    const secondPage = await h.service.getEmployeeEvidenceSummary(h.dispatcher, { page: 2, limit: 20 });
    const summaryPipeline = h.getAggregationPipelines().at(-1) || [];
    const summaryFacet = summaryPipeline.find((stage) => stage.$facet)?.$facet;
    expect(summaryFacet).toBeDefined();
    expect(Object.values(summaryFacet as Record<string, any[]>).flat().some((stage) => stage.$facet)).toBe(false);
    expect(secondPage).toMatchObject({ assignedHasNext: true, capturedHasNext: false, page: 2, limit: 20 });
    expect(secondPage.assigned).toHaveLength(20);
    expect(secondPage.assigned[0].employeeProfileId).toBe(OID(120));
    const finalPage = await h.service.getEmployeeEvidenceSummary(h.dispatcher, { page: 3, limit: 20 });
    expect(finalPage).toMatchObject({ assignedHasNext: false, page: 3, limit: 20 });
    expect(finalPage.assigned).toHaveLength(20);
    await expect(h.service.getEmployeeEvidenceSummary(h.dispatcher, { page: 1, limit: 51 })).rejects.toBeInstanceOf(BadRequestException);
  });
  it('uses each finalized item position when a historical line ID is absent', async () => {
    const pickupId = OID(9000);
    const productId = OID(201);
    const h = buildAdminEvidenceHarness([{
      _id: pickupId, pickupCode: 'AK-LINE-POSITIONS', customerId: OID(10), divisionId: OID(20),
      status: PickupStatus.COMPLETED, scheduledDate: '2026-11-28',
      purchaseDraftLines: [
        { lineItemId: 'first-line', productId, removedAt: null },
        { lineItemId: 'second-line', productId, removedAt: null },
      ],
      items: [{ productId, unit: 'KG', amount: 100 }, { lineItemId: 'second-line', productId, unit: 'KG', amount: 200 }],
    }], [], [
      { pickupId, lineItemId: 'first-line', employeeId: OID(31), productId, status: 'FINALIZED', cloudinaryAssetId: 'asset-first' },
      { pickupId, lineItemId: 'second-line', employeeId: OID(31), productId, status: 'FINALIZED', cloudinaryAssetId: 'asset-second' },
    ]);
    const report = await h.service.listPickupEvidence(h.dispatcher, {});
    expect(report.items[0]).toMatchObject({
      purchasedLineCount: 2, verifiedEmployeeLineCount: 2, coveragePercent: 100, evidenceStatus: 'COMPLETE',
    });
  });
  it('preserves the customer phone visibility policy in report fields and search', async () => {
    const pickup = {
      _id: OID(9100), pickupCode: 'AK-PRIVATE-MOBILE', customerId: OID(10), divisionId: OID(20),
      status: PickupStatus.IN_PROGRESS, scheduledDate: '2026-11-28', purchaseDraftLines: [], items: [],
    };
    const h = buildAdminEvidenceHarness([pickup]);
    const accountant = await h.service.listPickupEvidence(h.accountant, {});
    expect(h.getAggregationPipelines()[0]?.find((stage) => stage.$set?.customerMobile !== undefined)?.$set.customerMobile).toBe('');
    expect(accountant.items[0]).toMatchObject({ customerMobile: '' });
    expect((await h.service.listPickupEvidence(h.accountant, { q: '9810000010' })).total).toBe(0);
    expect((await h.service.listPickupEvidence(h.dispatcher, {})).items[0]).toMatchObject({ customerMobile: '9810000010' });
    const superAdmin = await h.service.listPickupEvidence(h.superAdmin, { q: '9810000010' });
    expect(superAdmin.items[0]).toMatchObject({ customerMobile: '9810000010' });
  });
  it('1–9. calculates coverage by unique applicable purchase lines, keeps duplicate products independent & excludes customer photos from coverage', async () => {
    const pid = OID(100);
    const h = buildAdminEvidenceHarness(
      [
        {
          _id: pid,
          pickupCode: 'AK-SE4-01',
          customerId: OID(10),
          divisionId: OID(20),
          status: PickupStatus.COMPLETED,
          scheduledDate: '2026-11-28',
          assignment: { employeeProfileId: OID(30) },
          purchaseDraftLines: [
            { lineItemId: 'line-1', productId: OID(201), removedAt: null },
            { lineItemId: 'line-2', productId: OID(201), removedAt: null },
          ],
          items: [
            { lineItemId: 'line-1', productId: OID(201), productName: 'Newspaper', unit: 'KG', netWeightGrams: 5000, amount: 7500 },
            { lineItemId: 'line-2', productId: OID(201), productName: 'Newspaper', unit: 'KG', netWeightGrams: 3000, amount: 4500 },
          ],
        },
      ],
      [
        { photoId: 'c1', pickupId: pid, status: 'VERIFIED', createdAtServer: new Date(), lifecycleHistory: [] },
        { photoId: 'c2', pickupId: pid, status: 'VERIFIED', createdAtServer: new Date(), lifecycleHistory: [] },
        { photoId: 'c3', pickupId: pid, status: 'REMOVED', createdAtServer: new Date(), lifecycleHistory: [] },
      ],
      [
        { evidenceId: 'e1', pickupId: pid, lineItemId: 'line-1', employeeId: OID(31), mediaSource: 'EMPLOYEE_CAMERA', status: 'FINALIZED', cloudinaryAssetId: 'a1', createdAtServer: new Date(), lifecycleHistory: [] },
      ],
    );

    const summary = await h.service.getPickupEvidenceSummary(pid, h.dispatcher);
    expect(summary.customerPhotoCount).toBe(2);
    expect(summary.purchasedLineCount).toBe(2);
    expect(summary.verifiedEmployeeLineCount).toBe(1);
    expect(summary.missingEmployeeLineCount).toBe(1);
    expect(summary.coveragePercent).toBe(50);
    expect(summary.evidenceStatus).toBe('EXCEPTION_DETECTED');
    expect(summary.exceptions.some((e) => e.code === 'MISSING_MANDATORY_EVIDENCE')).toBe(true);

    const empLines = await h.service.getEmployeeLineEvidence(pid, h.dispatcher);
    expect(empLines.lines).toHaveLength(2);
    expect(empLines.lines[0]!.evidenceState).toBe('FINALIZED');
    expect(empLines.lines[1]!.evidenceState).toBe('MISSING');

    await expect(h.service.getPickupEvidenceSummary(pid, h.otherDispatcher)).rejects.toThrow(ForbiddenException);
  });

  it('10–15. handles legacy pickups, search, filters, formula-safe CSV export, and isolated review notes', async () => {
    const legacyPid = OID(101);
    const h = buildAdminEvidenceHarness([
      {
        _id: legacyPid,
        pickupCode: '=CMD|calc',
        customerId: OID(10),
        divisionId: OID(20),
        status: PickupStatus.COMPLETED,
        scheduledDate: '2026-10-01',
        purchaseDraftLines: [],
        items: [{ productId: OID(201), productName: 'Iron', unit: 'KG', netWeightGrams: 2000, amount: 5000 }],
      },
    ]);

    const list = await h.service.listPickupEvidence(h.superAdmin, { q: 'CMD' });
    expect(list.items).toHaveLength(1);
    expect(list.items[0]!.evidenceStatus).toBe('LEGACY');

    let csv = '';
    for await (const chunk of h.service.streamPickupEvidenceCsv(h.superAdmin, {})) csv += chunk;
    expect(csv).toContain('"\'=CMD|calc"');
    expect(csv).not.toContain('cloudinary.com');

    const rev = await h.service.recordEvidenceReview(legacyPid, h.dispatcher, {
      exceptionCode: 'LEGACY_CHECK',
      outcome: 'REVIEWED',
      notes: 'Verified historical pre-SE1 pickup.',
    });
    expect(rev.outcome).toBe('REVIEWED');
    expect(h.reviews).toHaveLength(1);

    await expect(
      h.service.recordEvidenceReview(legacyPid, h.dispatcher, { exceptionCode: 'X', outcome: 'REVIEWED', notes: 'ok' }),
    ).rejects.toThrow(BadRequestException);
  });
});
