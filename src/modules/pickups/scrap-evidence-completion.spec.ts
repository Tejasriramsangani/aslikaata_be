import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ConflictException, ForbiddenException, NotFoundException, ServiceUnavailableException } from '@nestjs/common';

const provider = vi.hoisted(() => ({ getAsset: vi.fn(), deleteAsset: vi.fn(), privateUrl: vi.fn() }));
vi.mock('../../common/utils/cloudinary.util.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../common/utils/cloudinary.util.js')>();
  return { ...actual, getPurchaseEvidenceAsset: provider.getAsset, deletePurchaseEvidenceAsset: provider.deleteAsset,
    authenticatedPurchaseEvidenceUrl: provider.privateUrl };
});

import { ScrapPhotoEvidenceService } from './scrap-photo-evidence.service.js';
import { randomUUID } from 'node:crypto';
import { MAX_PURCHASE_EVIDENCE_MB } from '../../common/utils/cloudinary.util.js';
import sharp from 'sharp';

const ids = { pickup: '000000000000000000000001', line: '123e4567-e89b-42d3-a456-426614174001', product: '000000000000000000000011',
  user: '000000000000000000000009', profile: '000000000000000000000003', evidence: '123e4567-e89b-42d3-a456-426614174000' };
const assetId = `aslikaata/purchase-evidence/${ids.pickup}/${ids.line}/${ids.evidence}`;
const imageBytes = await sharp({ create: { width: 1200, height: 800, channels: 3, background: '#537f39' } }).jpeg().toBuffer();

const matches = (row: Record<string, any>, query: Record<string, any>) => Object.entries(query).every(([key, value]) => {
  if (key === '$or') return value.some((clause: Record<string, any>) => matches(row, clause));
  if (value && typeof value === 'object' && '$in' in value) return value.$in.includes(row[key]);
  if (value && typeof value === 'object' && '$lt' in value) return (row[key] ?? 0) < value.$lt;
  if (value && typeof value === 'object' && '$lte' in value) return row[key] == null || row[key] <= value.$lte;
  if (value && typeof value === 'object' && '$exists' in value) return value.$exists ? row[key] !== undefined : row[key] === undefined;
  return row[key] === value;
});

function fixture(options: { pickupStatus?: string; evidenceStatus?: string; evidenceOverrides?: Record<string, any> } = {}) {
  const pickup: any = { _id: ids.pickup, __v: 0, status: options.pickupStatus || 'IN_PROGRESS', assignment: { employeeProfileId: ids.profile },
    purchaseDraftLines: [{ lineItemId: ids.line, productId: ids.product, createdByEmployeeUserId: ids.user, removedAt: null }] };
  const row: any = { evidenceId: ids.evidence, pickupId: ids.pickup, lineItemId: ids.line, productId: ids.product, employeeId: ids.user,
    status: options.evidenceStatus || 'PENDING', idempotencyKey: 'capture-1', mediaSource: 'EMPLOYEE_CAMERA', __v: 0,
    cloudinaryAssetId: assetId, cloudinaryUploadTimestamp: Math.floor(Date.now() / 1000) - 3300,
    uploadAuthorizationIssuedAt: new Date(Date.now() - 1000), uploadAuthorizationExpiresAt: new Date(Date.now() + 299000),
    uploadAuthorizationAttempts: 1, verificationAttempts: 0, verificationLeaseId: undefined, verificationLeaseExpiresAt: null,
    lifecycleHistory: [{ status: 'PENDING', at: new Date(), actorId: ids.user }], ...options.evidenceOverrides };
  const rows = [row];
  const evidenceModel: any = Object.assign(function (this: any, values: Record<string, any>) {
    Object.assign(this, values, { evidenceId: randomUUID(), __v: 0, uploadAuthorizationAttempts: 0, verificationAttempts: 0,
      lifecycleHistory: values.lifecycleHistory || [], save: async function () {
        if (rows.some((candidate) => candidate.pickupId === this.pickupId && candidate.lineItemId === this.lineItemId && candidate.idempotencyKey === this.idempotencyKey)) {
          throw Object.assign(new Error('duplicate'), { code: 11000 });
        }
        rows.push(this); return this;
      } });
  }, {
    rows,
    findOne: vi.fn((query: Record<string, any>) => Object.assign(Promise.resolve(rows.find((candidate) => matches(candidate, query)) || null), {
      session: () => Promise.resolve(rows.find((candidate) => matches(candidate, query)) || null),
    })),
    findOneAndUpdate: vi.fn(async (query: Record<string, any>, update: Record<string, any>) => {
      const target = rows.find((candidate) => matches(candidate, query));
      if (!target) return null;
      Object.assign(target, update.$set || {});
      for (const key of Object.keys(update.$unset || {})) delete target[key];
      for (const [key, value] of Object.entries(update.$inc || {})) target[key] = (target[key] || 0) + Number(value);
      for (const [key, value] of Object.entries(update.$push || {})) {
        if (value && typeof value === 'object' && '$each' in value) target[key].push(...value.$each);
        else target[key].push(value);
      }
      return target;
    }),
    updateOne: vi.fn(async (query: Record<string, any>, update: Record<string, any>) => {
      const target = rows.find((candidate) => matches(candidate, query));
      if (!target) return { matchedCount: 0, modifiedCount: 0 };
      Object.assign(target, update.$set || {});
      for (const key of Object.keys(update.$unset || {})) delete target[key];
      for (const [key, value] of Object.entries(update.$inc || {})) target[key] = (target[key] || 0) + Number(value);
      return { matchedCount: 1, modifiedCount: 1 };
    }),
    find: vi.fn(() => ({ limit: () => Promise.resolve([]) })),
  });
  const pickupModel: any = { findById: vi.fn(() => Object.assign(Promise.resolve(pickup), { session: () => Promise.resolve(pickup) })),
    updateOne: vi.fn(async () => { pickup.__v++; return { matchedCount: 1, modifiedCount: 1 }; }) };
  const employeeModel: any = { findOne: vi.fn(async ({ userId }: { userId: string }) => userId === ids.user ? ({ _id: ids.profile, userId: ids.user }) : null) };
  const transactionRunner: any = { runInTransaction: vi.fn(async (work: (session: object) => Promise<unknown>) => work({ transaction: true })) };
  return { service: new ScrapPhotoEvidenceService(pickupModel, evidenceModel, employeeModel, transactionRunner), pickup, row, rows, evidenceModel, pickupModel, employeeModel, transactionRunner };
}

function validAsset(overrides: Record<string, unknown> = {}) {
  return { assetId: 'cloudinary-immutable-asset-id', publicId: assetId, resourceType: 'image', deliveryType: 'authenticated', bytes: imageBytes.length,
    format: 'jpg', width: 1200, height: 800, version: 7, createdAt: new Date().toISOString(), ...overrides };
}
function privateMedia(bytes = imageBytes, type = 'image/jpeg') {
  provider.privateUrl.mockReturnValue('https://res.cloudinary.test/authenticated/signed/path');
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(bytes, { headers: { 'content-type': type } })));
}

beforeEach(() => {
  vi.useFakeTimers(); vi.setSystemTime(new Date('2026-11-28T10:00:00.000Z'));
  vi.stubEnv('CLOUDINARY_CLOUD_NAME', 'evidence-test'); vi.stubEnv('CLOUDINARY_API_KEY', 'key'); vi.stubEnv('CLOUDINARY_API_SECRET', 'secret');
  provider.getAsset.mockReset(); provider.deleteAsset.mockReset().mockResolvedValue(true); provider.privateUrl.mockReset();
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

describe('SE-1.3 server-side evidence upload verification', () => {
  it('verifies provider metadata and actual image bytes before marking evidence VERIFIED', async () => {
    const f = fixture(); provider.getAsset.mockResolvedValue(validAsset()); privateMedia();
    const result = await f.service.completeUpload({ pickupId: ids.pickup, lineItemId: ids.line, evidenceId: ids.evidence, employeeId: ids.user });
    expect(result).toMatchObject({ evidenceId: ids.evidence, status: 'VERIFIED', bytes: imageBytes.length, format: 'jpg', width: 1200, height: 800 });
    expect(provider.getAsset).toHaveBeenCalledWith(assetId);
    expect(f.row).toMatchObject({ status: 'VERIFIED', cloudinaryProviderAssetId: 'cloudinary-immutable-asset-id', cloudinaryResourceType: 'image', cloudinaryDeliveryType: 'authenticated' });
    expect(f.row.lifecycleHistory.slice(-2).map((event: any) => event.status)).toEqual(['UPLOADED', 'VERIFIED']);
    expect(f.row).not.toHaveProperty('secureUrl');
    expect(f.transactionRunner.runInTransaction).toHaveBeenCalledTimes(1);
    expect(f.pickupModel.updateOne.mock.calls.at(-1)?.[2]).toMatchObject({ session: { transaction: true } });
    expect(f.evidenceModel.findOneAndUpdate.mock.calls.at(-1)?.[2]).toMatchObject({ session: { transaction: true } });
  });

  it('returns an idempotent result after successful verification without re-querying Cloudinary', async () => {
    const f = fixture({ evidenceStatus: 'VERIFIED', evidenceOverrides: { verifiedAtServer: new Date(), cloudinaryProviderAssetId: 'asset-id' } });
    const first = await f.service.completeUpload({ pickupId: ids.pickup, lineItemId: ids.line, evidenceId: ids.evidence, employeeId: ids.user });
    const second = await f.service.completeUpload({ pickupId: ids.pickup, lineItemId: ids.line, evidenceId: ids.evidence, employeeId: ids.user });
    expect(first).toEqual(second); expect(provider.getAsset).not.toHaveBeenCalled();
  });

  it('does not trust callback payloads and requires the authenticated employee identity', async () => {
    const f = fixture();
    await expect(f.service.completeUpload({ pickupId: ids.pickup, lineItemId: ids.line, evidenceId: ids.evidence, employeeId: 'intruder' })).rejects.toBeInstanceOf(ForbiddenException);
    provider.getAsset.mockResolvedValue(null);
    await expect(f.service.completeUpload({ pickupId: ids.pickup, lineItemId: ids.line, evidenceId: ids.evidence, employeeId: ids.user,
      secureUrl: 'https://attacker.invalid/evidence.jpg', uploadSucceeded: true, bytes: 1 } as any)).resolves.toMatchObject({ status: 'PENDING' });
    expect(provider.getAsset).toHaveBeenCalledTimes(1);
    expect(provider.getAsset).toHaveBeenCalledWith(assetId);
  });

  it('rejects nonexistent assets while authorization is valid as pending, then fails after expiry', async () => {
    const f = fixture(); provider.getAsset.mockResolvedValue(null);
    await expect(f.service.completeUpload({ pickupId: ids.pickup, lineItemId: ids.line, evidenceId: ids.evidence, employeeId: ids.user })).resolves.toMatchObject({ status: 'PENDING' });
    vi.setSystemTime(new Date(Date.now() + 301_000)); f.row.uploadAuthorizationExpiresAt = new Date(Date.now() - 1);
    await expect(f.service.completeUpload({ pickupId: ids.pickup, lineItemId: ids.line, evidenceId: ids.evidence, employeeId: ids.user })).resolves.toMatchObject({ status: 'FAILED', reasonCode: 'UPLOAD_NOT_FOUND_AFTER_AUTHORIZATION_EXPIRED' });
  });

  it('accepts delayed completion only when provider upload time proves it was created inside the original signature window', async () => {
    const f = fixture(); provider.getAsset.mockResolvedValue(validAsset({ createdAt: new Date().toISOString() })); privateMedia();
    vi.setSystemTime(new Date(Date.now() + 7 * 60_000));
    const result = await f.service.completeUpload({ pickupId: ids.pickup, lineItemId: ids.line, evidenceId: ids.evidence, employeeId: ids.user });
    expect(result.status).toBe('VERIFIED');
  });

  it.each([
    ['wrong public id', { publicId: 'other/pickup/asset' }, 'CLOUDINARY_ASSET_IDENTITY_MISMATCH'],
    ['wrong resource type', { resourceType: 'raw' }, 'CLOUDINARY_RESOURCE_TYPE_MISMATCH'],
    ['public delivery', { deliveryType: 'upload' }, 'CLOUDINARY_DELIVERY_TYPE_MISMATCH'],
    ['unsupported format', { format: 'svg' }, 'UNSUPPORTED_IMAGE_FORMAT'],
    ['oversized asset', { bytes: MAX_PURCHASE_EVIDENCE_MB * 1024 * 1024 + 1 }, 'IMAGE_SIZE_OUT_OF_RANGE'],
    ['missing dimensions', { width: 0 }, 'INVALID_IMAGE_DIMENSIONS_OR_VERSION'],
    ['invalid provider time', { createdAt: 'not-a-date' }, 'PROVIDER_UPLOAD_TIME_OUTSIDE_AUTHORIZATION'],
    ['upload outside authorization', { createdAt: new Date(Date.now() + 600_000).toISOString() }, 'PROVIDER_UPLOAD_TIME_OUTSIDE_AUTHORIZATION'],
  ])('rejects %s and removes only the server-owned asset', async (_name, overrides, reasonCode) => {
    const f = fixture(); provider.getAsset.mockResolvedValue(validAsset(overrides));
    const result = await f.service.completeUpload({ pickupId: ids.pickup, lineItemId: ids.line, evidenceId: ids.evidence, employeeId: ids.user });
    expect(result).toMatchObject({ status: 'FAILED', reasonCode });
    expect(provider.deleteAsset).toHaveBeenCalledWith(assetId);
    expect(f.row.status).toBe('FAILED');
  });

  it('rejects corrupted media content and enforces the streamed 5 MB cap', async () => {
    const corruptedBytes = Buffer.from('not an image');
    const invalid = fixture(); provider.getAsset.mockResolvedValue(validAsset({ bytes: corruptedBytes.length })); privateMedia(corruptedBytes);
    expect(await invalid.service.completeUpload({ pickupId: ids.pickup, lineItemId: ids.line, evidenceId: ids.evidence, employeeId: ids.user })).toMatchObject({ status: 'FAILED', reasonCode: 'IMAGE_CONTENT_INVALID_OR_TRUNCATED' });
    const oversized = fixture(); provider.getAsset.mockResolvedValue(validAsset({ bytes: MAX_PURCHASE_EVIDENCE_MB * 1024 * 1024 + 1 }));
    expect(await oversized.service.completeUpload({ pickupId: ids.pickup, lineItemId: ids.line, evidenceId: ids.evidence, employeeId: ids.user })).toMatchObject({ status: 'FAILED', reasonCode: 'IMAGE_SIZE_OUT_OF_RANGE' });
  });

  it('rejects media whose downloaded byte count differs from the authoritative provider metadata', async () => {
    const f = fixture(); provider.getAsset.mockResolvedValue(validAsset({ bytes: imageBytes.length + 1 })); privateMedia();
    await expect(f.service.completeUpload({ pickupId: ids.pickup, lineItemId: ids.line, evidenceId: ids.evidence, employeeId: ids.user }))
      .resolves.toMatchObject({ status: 'FAILED', reasonCode: 'IMAGE_SIZE_METADATA_MISMATCH' });
    expect(f.row.status).toBe('FAILED'); expect(provider.deleteAsset).toHaveBeenCalledWith(assetId);
  });

  it('serves private media only to the assigned employee and checks persisted content type and size', async () => {
    const f = fixture({ evidenceStatus: 'VERIFIED', evidenceOverrides: { cloudinaryProviderAssetId: 'cloudinary-immutable-asset-id',
      cloudinaryResourceType: 'image', cloudinaryDeliveryType: 'authenticated', cloudinaryVersion: 7, cloudinaryFormat: 'jpg',
      cloudinaryBytes: imageBytes.length, cloudinaryWidth: 1200, cloudinaryHeight: 800 } });
    privateMedia();
    await expect(f.service.getAuthorizedMedia({ pickupId: ids.pickup, lineItemId: ids.line, evidenceId: ids.evidence, employeeId: 'intruder' }))
      .rejects.toBeInstanceOf(ForbiddenException);
    await expect(f.service.getAuthorizedMedia({ pickupId: ids.pickup, lineItemId: ids.line, evidenceId: ids.evidence, employeeId: ids.user }))
      .resolves.toMatchObject({ bytes: imageBytes, contentType: 'image/jpeg' });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(imageBytes, { headers: { 'content-type': 'image/png' } })));
    await expect(f.service.getAuthorizedMedia({ pickupId: ids.pickup, lineItemId: ids.line, evidenceId: ids.evidence, employeeId: ids.user }))
      .rejects.toBeInstanceOf(ServiceUnavailableException);
  });

  it('rejects wrong pickup, line, product, removed line, and inactive lifecycle before provider access', async () => {
    const f = fixture();
    await expect(f.service.completeUpload({ pickupId: '000000000000000000000099', lineItemId: ids.line, evidenceId: ids.evidence, employeeId: ids.user })).rejects.toBeInstanceOf(NotFoundException);
    await expect(f.service.completeUpload({ pickupId: ids.pickup, lineItemId: 'other-line', evidenceId: ids.evidence, employeeId: ids.user })).rejects.toBeInstanceOf(ConflictException);
    f.pickup.purchaseDraftLines[0].removedAt = new Date();
    await expect(f.service.completeUpload({ pickupId: ids.pickup, lineItemId: ids.line, evidenceId: ids.evidence, employeeId: ids.user })).rejects.toBeInstanceOf(ConflictException);
    f.pickup.purchaseDraftLines[0].removedAt = null; f.pickup.status = 'COMPLETED';
    await expect(f.service.completeUpload({ pickupId: ids.pickup, lineItemId: ids.line, evidenceId: ids.evidence, employeeId: ids.user })).rejects.toBeInstanceOf(ConflictException);
    expect(provider.getAsset).not.toHaveBeenCalled();
  });

  it('leaves state retryable on temporary Cloudinary failure and rejects missing authorization', async () => {
    const f = fixture(); provider.getAsset.mockRejectedValue(new Error('temporary timeout'));
    await expect(f.service.completeUpload({ pickupId: ids.pickup, lineItemId: ids.line, evidenceId: ids.evidence, employeeId: ids.user })).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(f.row.status).toBe('PENDING'); expect(f.row.verificationLeaseId).toBeUndefined();
    const missing = fixture({ evidenceOverrides: { uploadAuthorizationExpiresAt: null } });
    await expect(missing.service.completeUpload({ pickupId: ids.pickup, lineItemId: ids.line, evidenceId: ids.evidence, employeeId: ids.user })).rejects.toBeInstanceOf(ConflictException);
  });

  it('fails closed and leaves the evidence retryable when the database transaction cannot commit', async () => {
    const f = fixture(); provider.getAsset.mockResolvedValue(validAsset()); privateMedia();
    f.transactionRunner.runInTransaction.mockRejectedValueOnce(new ServiceUnavailableException('transactions unavailable'));
    await expect(f.service.completeUpload({ pickupId: ids.pickup, lineItemId: ids.line, evidenceId: ids.evidence, employeeId: ids.user }))
      .rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(f.row.status).toBe('PENDING'); expect(f.row.verificationLeaseId).toBeUndefined();
  });

  it('does not start concurrent verification while another request owns the lease', async () => {
    const f = fixture({ evidenceOverrides: { verificationLeaseId: 'other-request', verificationLeaseExpiresAt: new Date(Date.now() + 10_000) } });
    await expect(f.service.completeUpload({ pickupId: ids.pickup, lineItemId: ids.line, evidenceId: ids.evidence, employeeId: ids.user })).resolves.toMatchObject({ status: 'VERIFYING' });
    expect(provider.getAsset).not.toHaveBeenCalled();
  });

  it('rejects stale provider results when evidence is removed while verification is in flight', async () => {
    const f = fixture(); provider.getAsset.mockImplementationOnce(async () => {
      f.row.status = 'REMOVED'; delete f.row.verificationLeaseId; f.row.verificationLeaseExpiresAt = null;
      return validAsset();
    }); privateMedia();
    await expect(f.service.completeUpload({ pickupId: ids.pickup, lineItemId: ids.line, evidenceId: ids.evidence, employeeId: ids.user })).rejects.toBeInstanceOf(ConflictException);
    expect(f.row.status).toBe('REMOVED'); expect(f.row.status).not.toBe('VERIFIED');
    expect(provider.deleteAsset).toHaveBeenCalledWith(assetId);
  });

  it('does not apply a provider result after pickup state changes during verification', async () => {
    const f = fixture(); provider.getAsset.mockResolvedValue(validAsset()); privateMedia();
    f.pickupModel.updateOne.mockImplementationOnce(async () => { f.pickup.status = 'SUMMARY_READY'; return { matchedCount: 0, modifiedCount: 0 }; });
    const result = await f.service.completeUpload({ pickupId: ids.pickup, lineItemId: ids.line, evidenceId: ids.evidence, employeeId: ids.user });
    expect(result).toMatchObject({ status: 'FAILED', reasonCode: 'PICKUP_OR_LINE_CHANGED_DURING_VERIFICATION' });
    expect(f.row.status).not.toBe('VERIFIED');
  });

  it('bounds recovery cycles and lets an active revision remove a finalized photo without deleting its asset', async () => {
    const f = fixture({ evidenceStatus: 'FAILED', evidenceOverrides: { recoveryCount: MAX_PURCHASE_EVIDENCE_MB } });
    await expect(f.service.recoverUploadAuthorization({ pickupId: ids.pickup, lineItemId: ids.line, evidenceId: ids.evidence, employeeId: ids.user })).rejects.toBeInstanceOf(ConflictException);
    const finalized = fixture({ evidenceStatus: 'FINALIZED' });
    await expect(finalized.service.removeEvidence({ pickupId: ids.pickup, lineItemId: ids.line, evidenceId: ids.evidence, employeeId: ids.user })).resolves.toMatchObject({ status: 'REMOVED', cleanupStatus: 'COMPLETE' });
    expect(provider.deleteAsset).not.toHaveBeenCalled();
  });

  it('issues one server-generated replacement authorization for a failed upload and reuses it on retry', async () => {
    const f = fixture({ evidenceStatus: 'FAILED', evidenceOverrides: { recoveryCount: 0, uploadAuthorizationAttempts: 3 } });
    const first = await f.service.recoverUploadAuthorization({ pickupId: ids.pickup, lineItemId: ids.line, evidenceId: ids.evidence, employeeId: ids.user });
    const second = await f.service.recoverUploadAuthorization({ pickupId: ids.pickup, lineItemId: ids.line, evidenceId: ids.evidence, employeeId: ids.user });
    expect(first.evidenceId).not.toBe(ids.evidence); expect(second.evidenceId).toBe(first.evidenceId);
    expect(f.rows.filter((row) => row.supersedesEvidenceId === ids.evidence)).toHaveLength(1);
    expect(first.assetId).not.toBe(assetId);
  });

  it('protects valid and finalized evidence from orphan cleanup', async () => {
    const f = fixture({ evidenceStatus: 'FINALIZED' });
    await expect(f.service.removeEvidence({ pickupId: ids.pickup, lineItemId: ids.line, evidenceId: ids.evidence, employeeId: ids.user })).resolves.toMatchObject({ status: 'REMOVED', cleanupStatus: 'COMPLETE' });
    expect(provider.deleteAsset).not.toHaveBeenCalled();
  });

  it('allows an assigned employee to remove verified draft evidence before finalization for a retake', async () => {
    const f = fixture({ evidenceStatus: 'VERIFIED' });
    const result = await f.service.removeEvidence({ pickupId: ids.pickup, lineItemId: ids.line, evidenceId: ids.evidence, employeeId: ids.user });
    expect(result).toMatchObject({ evidenceId: ids.evidence, status: 'REMOVED', cleanupStatus: 'COMPLETE' });
    expect(f.row.status).toBe('REMOVED');
    expect(provider.deleteAsset).toHaveBeenCalledWith(assetId);
  });

  it('finalizes only the exact verified employee evidence and returns an immutable audit snapshot', async () => {
    const f = fixture({ evidenceStatus: 'VERIFIED', evidenceOverrides: { uploadedAtServer: new Date('2026-11-28T09:00:00Z'),
      verifiedAtServer: new Date('2026-11-28T09:01:00Z'), cloudinaryProviderAssetId: 'cloudinary-immutable-asset-id',
      cloudinaryVersion: 7, cloudinaryFormat: 'jpg', cloudinaryBytes: imageBytes.length, cloudinaryWidth: 1200, cloudinaryHeight: 800,
      cloudinaryResourceType: 'image', cloudinaryDeliveryType: 'authenticated' } });
    const session = { transaction: true } as any;
    const snapshot = await f.service.finalizeEvidenceForMeasurement({ pickupId: ids.pickup, lineItemId: ids.line, productId: ids.product,
      employeeId: ids.user, evidenceIds: [ids.evidence] }, session);
    expect(snapshot).toMatchObject([{ evidenceId: ids.evidence, uploadedBy: ids.user, verificationStatus: 'FINALIZED',
      uploadedAt: f.row.uploadedAtServer, verifiedAt: f.row.verifiedAtServer, finalizedAt: f.row.finalizedAtServer }]);
    expect(f.evidenceModel.findOneAndUpdate.mock.calls.at(-1)?.[2]).toMatchObject({ session });
    expect(f.row.status).toBe('FINALIZED');
  });

  it('refuses removed, pending, cross-line or cross-pickup evidence during finalization', async () => {
    for (const state of ['PENDING', 'REMOVED', 'FAILED']) {
      const f = fixture({ evidenceStatus: state, evidenceOverrides: { uploadedAtServer: new Date(), verifiedAtServer: new Date(),
        cloudinaryProviderAssetId: 'cloudinary-immutable-asset-id', cloudinaryResourceType: 'image', cloudinaryDeliveryType: 'authenticated' } });
      await expect(f.service.finalizeEvidenceForMeasurement({ pickupId: ids.pickup, lineItemId: ids.line, productId: ids.product,
        employeeId: ids.user, evidenceIds: [ids.evidence] }, {} as any)).rejects.toBeInstanceOf(ConflictException);
    }
    const f = fixture({ evidenceStatus: 'VERIFIED', evidenceOverrides: { uploadedAtServer: new Date(), verifiedAtServer: new Date(),
      cloudinaryProviderAssetId: 'cloudinary-immutable-asset-id', cloudinaryVersion: 7, cloudinaryFormat: 'jpg',
      cloudinaryBytes: imageBytes.length, cloudinaryWidth: 1200, cloudinaryHeight: 800,
      cloudinaryResourceType: 'image', cloudinaryDeliveryType: 'authenticated' } });
    await expect(f.service.finalizeEvidenceForMeasurement({ pickupId: ids.pickup, lineItemId: 'other', productId: ids.product,
      employeeId: ids.user, evidenceIds: [ids.evidence] }, {} as any)).rejects.toBeInstanceOf(ConflictException);
  });
});
