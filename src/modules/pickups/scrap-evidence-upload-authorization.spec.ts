import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ConflictException, ForbiddenException, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { ScrapPhotoEvidenceService } from './scrap-photo-evidence.service.js';
import { authenticatedPurchaseEvidenceUrl, MAX_PURCHASE_EVIDENCE_MB, signPhotoUpload, signPurchaseEvidenceUpload } from '../../common/utils/cloudinary.util.js';

const evidenceId = '123e4567-e89b-42d3-a456-426614174000';
const pickupId = '000000000000000000000001';
const lineItemId = '123e4567-e89b-42d3-a456-426614174001';
const productId = '000000000000000000000011';
const userId = '000000000000000000000009';
const profileId = '000000000000000000000003';

function fixture() {
  const pickup: any = { _id: pickupId, __v: 0, status: 'IN_PROGRESS', assignment: { employeeProfileId: profileId },
    purchaseDraftLines: [{ lineItemId, productId, createdByEmployeeUserId: userId, removedAt: null }], items: [] };
  const records: any[] = [];
  const evidenceModel = Object.assign(function (this: any, values: any) {
    Object.assign(this, { ...values, evidenceId, uploadAuthorizationAttempts: 0, createdAtServer: new Date(), save: async function () {
      const duplicate = records.find((row) => row.pickupId === this.pickupId && row.lineItemId === this.lineItemId && row.idempotencyKey === this.idempotencyKey);
      if (duplicate) throw Object.assign(new Error('duplicate'), { code: 11000 });
      records.push(this); return this;
    } });
  }, {
    records,
    findOne: vi.fn(async (query: any) => records.find((row) => Object.entries(query).every(([key, value]: [string, any]) =>
      value && typeof value === 'object' && '$in' in value ? value.$in.includes(row[key]) : row[key] === value)) || null),
    findOneAndUpdate: vi.fn(async (filter: any, update: any) => {
      const row = records.find((candidate) => candidate.evidenceId === filter.evidenceId);
      if (!row || row.status !== 'PENDING' || row.uploadAuthorizationAttempts >= 3 ||
        (row.uploadAuthorizationExpiresAt && row.uploadAuthorizationExpiresAt.getTime() > Date.now())) return null;
      Object.assign(row, update.$set);
      row.uploadAuthorizationAttempts += update.$inc.uploadAuthorizationAttempts;
      return row;
    }),
  });
  const pickupModel = { findById: vi.fn(async (id: string) => id === pickupId ? pickup : null), updateOne: vi.fn().mockResolvedValue({ matchedCount: 1 }) };
  const service = new ScrapPhotoEvidenceService(
    pickupModel as any,
    evidenceModel as any,
    { findOne: vi.fn(async ({ userId: requested }: any) => requested === userId ? { _id: profileId } : null) } as any,
  );
  return { service, pickup, pickupModel, records };
}

const request = (overrides: Partial<{ pickupId: string; lineItemId: string; productId: string; employeeId: string; idempotencyKey: string }> = {}) => ({
  pickupId, lineItemId, productId, employeeId: userId, idempotencyKey: 'capture-1', ...overrides,
});

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-11-28T10:00:00.000Z'));
  vi.stubEnv('CLOUDINARY_CLOUD_NAME', 'scrap-evidence-test');
  vi.stubEnv('CLOUDINARY_API_KEY', 'api-key-test');
  vi.stubEnv('CLOUDINARY_API_SECRET', 'secret-that-must-not-leak');
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

describe('SE-1.2 purchase evidence upload authorization', () => {
  it('binds a signed authenticated upload to a server evidence ID, exact line and non-overwritable image path', async () => {
    const f = fixture();
    const signed = await f.service.authorizeUpload(request());
    expect(signed).toMatchObject({ evidenceId, resourceType: 'image', deliveryType: 'authenticated', overwrite: false,
      folder: `aslikaata/purchase-evidence/${pickupId}/${lineItemId}`, assetId: `aslikaata/purchase-evidence/${pickupId}/${lineItemId}/${evidenceId}`,
      allowedFormats: 'jpg,jpeg,png,webp,heic', maxBytes: 5 * 1024 * 1024 });
    expect(signed.uploadUrl).toBe('https://api.cloudinary.com/v1_1/scrap-evidence-test/image/upload');
    expect(signed.signature).not.toContain('secret-that-must-not-leak');
    expect(signed.publicId).toBe(evidenceId);
    expect(f.records[0]).toMatchObject({ pickupId, lineItemId, productId, employeeId: userId, status: 'PENDING', cloudinaryAssetId: signed.assetId });
    expect(f.records[0]).not.toHaveProperty('signature');
  });

  it('ignores a client-supplied asset identity and keeps existing customer photo signing unchanged', async () => {
    const f = fixture();
    const tampered = Object.assign(request(), { assetId: 'attacker/other-pickup/overwrite-me' });
    const signed = await f.service.authorizeUpload(tampered);
    expect(signed.assetId).toBe(`aslikaata/purchase-evidence/${pickupId}/${lineItemId}/${evidenceId}`);
    const customer = signPhotoUpload();
    expect(customer?.folder).toBe('aslikaata/pickup-photos');
    expect(customer?.uploadUrl).toBe('https://api.cloudinary.com/v1_1/scrap-evidence-test/image/upload');
    expect(customer?.signature).not.toContain('secret-that-must-not-leak');
  });

  it('returns the same idempotent authorization for retries and reissues the same asset only after expiry', async () => {
    const f = fixture();
    const first = await f.service.authorizeUpload(request());
    const retry = await f.service.authorizeUpload(request());
    expect(retry.signature).toBe(first.signature);
    expect(retry.timestamp).toBe(first.timestamp);
    expect(f.records[0].uploadAuthorizationAttempts).toBe(1);
    vi.setSystemTime(new Date('2026-11-28T10:00:10.000Z'));
    f.records[0].uploadAuthorizationExpiresAt = new Date(Date.now() - 1);
    const renewed = await f.service.authorizeUpload(request());
    expect(renewed.evidenceId).toBe(first.evidenceId);
    expect(renewed.assetId).toBe(first.assetId);
    expect(renewed.timestamp).not.toBe(first.timestamp);
    expect(f.records[0].uploadAuthorizationAttempts).toBe(2);
  });

  it('rejects unauthorized employee, invalid pickup, cross-pickup, wrong product and removed line', async () => {
    const f = fixture();
    await expect(f.service.authorizeUpload(request({ employeeId: 'intruder' }))).rejects.toBeInstanceOf(ForbiddenException);
    await expect(f.service.authorizeUpload(request({ pickupId: '000000000000000000000099' }))).rejects.toBeInstanceOf(NotFoundException);
    await expect(f.service.authorizeUpload(request({ lineItemId: '123e4567-e89b-42d3-a456-426614174002' }))).rejects.toBeInstanceOf(NotFoundException);
    await expect(f.service.authorizeUpload(request({ productId: '000000000000000000000012' }))).rejects.toBeInstanceOf(NotFoundException);
    f.pickup.purchaseDraftLines[0].removedAt = new Date();
    await expect(f.service.authorizeUpload(request({ idempotencyKey: 'removed' }))).rejects.toBeInstanceOf(NotFoundException);
  });

  it('rejects invalid lifecycle state and conflicting idempotency keys', async () => {
    const f = fixture();
    f.pickup.status = 'SUMMARY_READY';
    await expect(f.service.authorizeUpload(request())).rejects.toBeInstanceOf(ConflictException);
    f.pickup.status = 'IN_PROGRESS';
    await f.service.authorizeUpload(request());
    await expect(f.service.authorizeUpload(request({ productId: '000000000000000000000012' }))).rejects.toBeInstanceOf(ConflictException);
  });

  it('enforces expiry and bounded retry without accepting a client asset identity', async () => {
    const f = fixture();
    const signed = await f.service.authorizeUpload(request());
    expect(signed.authorizationExpiresAt.getTime()).toBeLessThanOrEqual(Date.now() + 300_000);
    expect(signed.authorizationExpiresAt.getTime()).toBeGreaterThan(Date.now());
    f.records[0].uploadAuthorizationAttempts = 3;
    f.records[0].uploadAuthorizationExpiresAt = new Date(Date.now() - 1);
    await expect(f.service.authorizeUpload(request())).rejects.toBeInstanceOf(ConflictException);
    expect('assetId' in request()).toBe(false);
  });

  it('does not issue an upload capability when the pickup or line changed concurrently', async () => {
    const f = fixture();
    f.pickupModel.updateOne.mockResolvedValue({ matchedCount: 0 });
    await expect(f.service.authorizeUpload(request())).rejects.toBeInstanceOf(ConflictException);
    expect(f.records).toHaveLength(1);
    expect(f.records[0]).not.toHaveProperty('cloudinaryAssetId');
  });

  it('fails closed when Cloudinary is not configured', async () => {
    vi.stubEnv('CLOUDINARY_CLOUD_NAME', '');
    const f = fixture();
    await expect(f.service.authorizeUpload(request())).rejects.toBeInstanceOf(ServiceUnavailableException);
  });

  it('creates signed authenticated media URLs only for evidence storage assets', () => {
    const url = authenticatedPurchaseEvidenceUrl({ assetId: `aslikaata/purchase-evidence/${pickupId}/${lineItemId}/${evidenceId}`, version: 4, format: 'jpg' });
    expect(url).toMatch(/image\/authenticated\/s--[A-Za-z0-9_-]{8}--\/v4\//);
    expect(authenticatedPurchaseEvidenceUrl({ assetId: 'arbitrary/asset', version: 4, format: 'jpg' })).toBeNull();
    const signed = signPurchaseEvidenceUpload({ evidenceId, pickupId, lineItemId, assetId: `aslikaata/purchase-evidence/${pickupId}/${lineItemId}/${evidenceId}` });
    expect(signed?.timestamp).toBeLessThan(Math.floor(Date.now() / 1000));
  });

  it('serves verified media only to the assigned employee and accepts a bounded supported image response', async () => {
    const f = fixture();
    f.records.push({ evidenceId, pickupId, lineItemId, productId, employeeId: userId, status: 'VERIFIED', cloudinaryProviderAssetId: 'provider-asset',
      cloudinaryAssetId: `aslikaata/purchase-evidence/${pickupId}/${lineItemId}/${evidenceId}`, cloudinaryVersion: 4, cloudinaryFormat: 'jpg',
      cloudinaryResourceType: 'image', cloudinaryDeliveryType: 'authenticated', cloudinaryBytes: 3, cloudinaryWidth: 1, cloudinaryHeight: 1 });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(new Uint8Array([1, 2, 3]), { headers: { 'content-type': 'image/jpeg' } })));
    const media = await f.service.getAuthorizedMedia({ pickupId, lineItemId, evidenceId, employeeId: userId });
    expect(media).toMatchObject({ contentType: 'image/jpeg' });
    expect([...media.bytes]).toEqual([1, 2, 3]);
    await expect(f.service.getAuthorizedMedia({ pickupId, lineItemId, evidenceId, employeeId: 'intruder' })).rejects.toBeInstanceOf(ForbiddenException);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('rejects unsupported media types and streams no more than the configured byte limit', async () => {
    const f = fixture();
    f.records.push({ evidenceId, pickupId, lineItemId, productId, employeeId: userId, status: 'VERIFIED', cloudinaryProviderAssetId: 'provider-asset',
      cloudinaryAssetId: `aslikaata/purchase-evidence/${pickupId}/${lineItemId}/${evidenceId}`, cloudinaryVersion: 4, cloudinaryFormat: 'jpg',
      cloudinaryResourceType: 'image', cloudinaryDeliveryType: 'authenticated', cloudinaryBytes: 3, cloudinaryWidth: 1, cloudinaryHeight: 1 });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(new Response('<svg/>', { headers: { 'content-type': 'image/svg+xml' } })));
    await expect(f.service.getAuthorizedMedia({ pickupId, lineItemId, evidenceId, employeeId: userId })).rejects.toBeInstanceOf(ServiceUnavailableException);

    const oversized = new Uint8Array(MAX_PURCHASE_EVIDENCE_MB * 1024 * 1024 + 1);
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(oversized, { headers: { 'content-type': 'image/jpeg' } })));
    await expect(f.service.getAuthorizedMedia({ pickupId, lineItemId, evidenceId, employeeId: userId })).rejects.toThrow(/exceeds the permitted size/i);
  });
});
