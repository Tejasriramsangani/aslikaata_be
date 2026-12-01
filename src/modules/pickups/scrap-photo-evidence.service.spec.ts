import { describe, expect, it, vi } from 'vitest';
import { ScrapPhotoEvidenceService } from './scrap-photo-evidence.service.js';

const pickup = (status = 'IN_PROGRESS') => ({
  _id: 'pickup-1', status, assignment: { employeeProfileId: 'profile-1' },
  items: [], purchaseDraftLines: [{ lineItemId: 'line-1', productId: 'product-1', createdByEmployeeUserId: 'user-1',
    idempotencyKey: 'line-1', customerRequested: true, createdAt: new Date(), removedAt: null }],
});
function fixture(options: { status?: string; saveError?: Error } = {}) {
  const rows: any[] = [];
  const saveError = { value: options.saveError || null };
  const doc = pickup(options.status);
  const pickupModel = { findById: vi.fn().mockResolvedValue(doc) };
  const employeeModel = { findOne: vi.fn().mockResolvedValue({ _id: 'profile-1' }) };
  const evidenceModel = Object.assign(function (this: any, values: any) {
    Object.assign(this, { ...values, evidenceId: '123e4567-e89b-42d3-a456-426614174000', createdAtServer: new Date(), uploadAuthorizationAttempts: 0, save: vi.fn(async () => {
      if (saveError.value) throw saveError.value;
      rows.push(this); return this;
    }) });
  }, {
    rows,
    find: vi.fn(() => ({ sort: () => ({ lean: async () => [] }) })),
    findOne: vi.fn(async (query: any) => rows.find((r) => Object.entries(query).every(([key, value]) => r[key] === value)) || null),
  });
  return { service: new ScrapPhotoEvidenceService(pickupModel as any, evidenceModel as any, employeeModel as any), pickupModel, employeeModel, evidenceModel, rows, doc, setSaveError: (error: Error) => { saveError.value = error; } };
}

describe('ScrapPhotoEvidenceService SE-1.1 persistence', () => {
  it('creates a server-owned pending record with exact line relationships and server metadata', async () => {
    const f = fixture();
    const result = await f.service.createPending({ pickupId: 'pickup-1', lineItemId: 'line-1', productId: 'product-1', employeeId: 'user-1', idempotencyKey: 'capture-1' });
    expect(result).toMatchObject({ evidenceId: '123e4567-e89b-42d3-a456-426614174000', pickupId: 'pickup-1', lineItemId: 'line-1', productId: 'product-1', employeeId: 'user-1', status: 'PENDING', mediaSource: 'EMPLOYEE_CAMERA' });
    expect(result.createdAtServer).toBeInstanceOf(Date);
    expect(result).not.toHaveProperty('cloudinaryAssetId');
    expect(f.rows).toHaveLength(1);
  });

  it('returns the prior record for a duplicate idempotency request after duplicate-key conflict', async () => {
    const f = fixture();
    const prior = { evidenceId: 'prior', pickupId: 'pickup-1', lineItemId: 'line-1', productId: 'product-1', employeeId: 'user-1' };
    f.evidenceModel.findOne.mockResolvedValue(prior);
    const saveError = Object.assign(new Error('duplicate'), { code: 11000 });
    f.setSaveError(saveError);
    const result = await f.service.createPending({ pickupId: 'pickup-1', lineItemId: 'line-1', productId: 'product-1', employeeId: 'user-1', idempotencyKey: 'capture-1' });
    expect(result).toBe(prior);
  });

  it('rejects unauthorized employee and cross-line/product relationships', async () => {
    const f = fixture();
    f.employeeModel.findOne.mockResolvedValue(null);
    await expect(f.service.createPending({ pickupId: 'pickup-1', lineItemId: 'line-1', productId: 'product-1', employeeId: 'intruder', idempotencyKey: 'x' })).rejects.toThrow(/assigned to this pickup/i);
    await expect(f.service.createPending({ pickupId: 'pickup-1', lineItemId: 'line-other', productId: 'product-1', employeeId: 'user-1', idempotencyKey: 'x' })).rejects.toThrow(/line item/i);
    await expect(f.service.createPending({ pickupId: 'pickup-1', lineItemId: 'line-1', productId: 'other-product', employeeId: 'user-1', idempotencyKey: 'x' })).rejects.toThrow(/line item/i);
  });

  it('does not create evidence for a removed draft line', async () => {
    const f = fixture();
    f.doc.purchaseDraftLines[0].removedAt = new Date();
    await expect(f.service.createPending({ pickupId: 'pickup-1', lineItemId: 'line-1', productId: 'product-1', employeeId: 'user-1', idempotencyKey: 'removed-line' }))
      .rejects.toThrow(/active server-owned purchase line/i);
    expect(f.rows).toHaveLength(0);
  });

  it('rejects evidence creation on a terminal pickup', async () => {
    const f = fixture({ status: 'COMPLETED' });
    await expect(f.service.createPending({ pickupId: 'pickup-1', lineItemId: 'line-1', productId: 'product-1', employeeId: 'user-1', idempotencyKey: 'x' })).rejects.toThrow(/immutable/i);
  });

  it('rejects persistence failures without converting them into successful evidence', async () => {
    const f = fixture({ saveError: new Error('db unavailable') });
    await expect(f.service.createPending({ pickupId: 'pickup-1', lineItemId: 'line-1', productId: 'product-1', employeeId: 'user-1', idempotencyKey: 'x' })).rejects.toThrow('db unavailable');
  });

  it('lists restart-safe evidence state only for the assigned employee and exact purchase line', async () => {
    const f = fixture();
    f.evidenceModel.find.mockReturnValueOnce({ sort: () => ({ lean: async () => [{ evidenceId: 'evidence-1', status: 'VERIFIED',
      createdAtServer: new Date('2026-11-28T09:00:00Z'), uploadedAtServer: new Date('2026-11-28T09:01:00Z'),
      verifiedAtServer: new Date('2026-11-28T09:02:00Z'), finalizedAtServer: null, removedAtServer: null,
      cleanupStatus: 'NOT_REQUIRED', cloudinaryAssetId: 'must-not-leak', secureUrl: 'must-not-leak' }] }) });
    const result = await f.service.listLineEvidence({ pickupId: 'pickup-1', lineItemId: 'line-1', employeeId: 'user-1' });
    expect(result).toMatchObject([{ evidenceId: 'evidence-1', status: 'VERIFIED', uploadedAt: new Date('2026-11-28T09:01:00Z') }]);
    expect(result[0]).not.toHaveProperty('cloudinaryAssetId');
    expect(result[0]).not.toHaveProperty('secureUrl');
    expect(f.evidenceModel.find).toHaveBeenCalledWith({ pickupId: 'pickup-1', lineItemId: 'line-1', productId: 'product-1',
      employeeId: 'user-1', mediaSource: 'EMPLOYEE_CAMERA' });
  });

  it('denies evidence state listing for an unassigned employee or another employee-owned line', async () => {
    const f = fixture();
    f.employeeModel.findOne.mockResolvedValueOnce(null);
    await expect(f.service.listLineEvidence({ pickupId: 'pickup-1', lineItemId: 'line-1', employeeId: 'intruder' })).rejects.toThrow(/assigned employee/i);
    await expect(f.service.listLineEvidence({ pickupId: 'pickup-1', lineItemId: 'other-line', employeeId: 'user-1' })).rejects.toThrow(/line ownership/i);
    expect(f.evidenceModel.find).not.toHaveBeenCalled();
  });
});
