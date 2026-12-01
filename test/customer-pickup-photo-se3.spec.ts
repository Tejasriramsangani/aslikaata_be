import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  CUSTOMER_PICKUP_PHOTO_UPLOAD_FOLDER,
  deleteCustomerPickupPhotoAsset,
  MAX_CUSTOMER_PICKUP_PHOTOS,
  signCustomerPickupPhotoUpload,
} from '../src/common/utils/cloudinary.util.js';
import { StaffRole } from '../src/common/decorators/staff-access.decorator.js';
import { UserRole } from '../src/common/decorators/roles.decorator.js';
import { EmployeeStatus } from '../src/modules/employees/schemas/employee-profile.schema.js';
import { CustomerPickupPhotoService } from '../src/modules/pickups/customer-pickup-photo.service.js';
import { PickupStatus } from '../src/modules/pickups/schemas/pickup-status.enum.js';

const OID = (n: number) => n.toString(16).padStart(24, '0');

// Valid minimal 1x1 PNG buffer (exact width=1, height=1)
const VALID_PNG = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082',
  'hex',
);

function createPhotoTestHarness(initialStatus: PickupStatus = PickupStatus.REQUESTED) {
  vi.stubEnv('CLOUDINARY_CLOUD_NAME', 'synth-cloud');
  vi.stubEnv('CLOUDINARY_API_KEY', 'synth-api-key');
  vi.stubEnv('CLOUDINARY_API_SECRET', 'synth-api-secret');

  const customerId = OID(10);
  const otherCustomerId = OID(11);
  const divisionId = OID(20);
  const otherDivisionId = OID(21);
  const empProfileId = OID(30);
  const empUserId = OID(31);
  const otherEmpUserId = OID(32);
  const pickupId = OID(40);

  const pickups = [
    {
      _id: pickupId,
      pickupCode: 'AK-SE3-001',
      customerId,
      divisionId,
      status: initialStatus,
      __v: 0,
      assignment: { employeeProfileId: empProfileId },
      purchaseDraftLines: [],
    },
  ];
  const photos: any[] = [];
  const employees = [
    { _id: empProfileId, userId: empUserId, status: EmployeeStatus.APPROVED, divisionId },
    { _id: OID(33), userId: otherEmpUserId, status: EmployeeStatus.APPROVED, divisionId },
  ];
  const adminCreds = [
    { _id: OID(50), userId: OID(51), role: StaffRole.DISPATCHER, divisionId },
    { _id: OID(52), userId: OID(53), role: StaffRole.DISPATCHER, divisionId: otherDivisionId },
  ];

  const match = (row: any, filter: Record<string, any>): boolean => {
    for (const [k, v] of Object.entries(filter)) {
      if (k === '$or' && Array.isArray(v)) {
        if (!v.some((sub) => match(row, sub))) return false;
        continue;
      }
      const actual = k.split('.').reduce((acc, part) => acc?.[part], row);
      if (v && typeof v === 'object' && !(v instanceof Date) && !Array.isArray(v)) {
        if ('$in' in v && !v.$in.some((item: any) => String(item) === String(actual))) return false;
        if ('$lt' in v && !(Number(actual ?? 0) < Number(v.$lt))) return false;
        if ('$lte' in v) {
          const av = actual instanceof Date ? actual.getTime() : Number(actual ?? 0);
          const bv = v.$lte instanceof Date ? v.$lte.getTime() : Number(v.$lte);
          if (actual == null || av > bv) return false;
        }
        if ('$gt' in v) {
          const av = actual instanceof Date ? actual.getTime() : Number(actual ?? 0);
          const bv = v.$gt instanceof Date ? v.$gt.getTime() : Number(v.$gt);
          if (actual == null || av <= bv) return false;
        }
        if ('$exists' in v && (actual !== undefined) !== v.$exists) return false;
        if ('$type' in v && v.$type === 'string' && typeof actual !== 'string') return false;
        continue;
      }
      if (v === null) {
        if (actual != null) return false;
        continue;
      }
      if (String(actual ?? '') !== String(v ?? '')) return false;
    }
    return true;
  };

  const pickupModel = {
    findById: async (id: string) => pickups.find((p) => String(p._id) === String(id)) || null,
    updateOne: async (filter: Record<string, any>, update: Record<string, any>) => {
      const target = pickups.find((p) => match(p, filter));
      if (!target) return { matchedCount: 0, modifiedCount: 0 };
      if (update.$inc) {
        for (const [k, v] of Object.entries(update.$inc)) target[k] = Number(target[k] || 0) + Number(v);
      }
      return { matchedCount: 1, modifiedCount: 1 };
    },
  };
  (pickupModel as any).findById = (id: string) => {
    const p = Promise.resolve(pickups.find((r) => String(r._id) === String(id)) || null);
    return { session: () => p, then: (res: any, rej: any) => p.then(res, rej) };
  };

  let seq = 100;
  function PhotoModel(this: any, doc: any) {
    Object.assign(this, { _id: OID(seq++), photoId: doc.photoId || `photo-${seq}`, ...doc });
    this.save = async () => {
      const dup = photos.find((r) => String(r.pickupId) === String(this.pickupId) && r.idempotencyKey === this.idempotencyKey);
      if (dup) {
        const err: any = new Error('Duplicate key');
        err.code = 11000;
        throw err;
      }
      photos.push(this);
      return this;
    };
  }
  PhotoModel.findOne = async (filter: Record<string, any>) => photos.find((r) => match(r, filter)) || null;
  PhotoModel.find = (filter: Record<string, any>) => {
    let list = photos.filter((r) => match(r, filter));
    const chain: any = {
      sort(spec: Record<string, number>) {
        const [[field, dir]] = Object.entries(spec);
        list = [...list].sort((a, b) => (dir! >= 0 ? (a[field!] ?? 0) - (b[field!] ?? 0) : (b[field!] ?? 0) - (a[field!] ?? 0)));
        return chain;
      },
      limit(n: number) { list = list.slice(0, n); return chain; },
      then: (res: any, rej: any) => Promise.resolve(list).then(res, rej),
    };
    return chain;
  };
  PhotoModel.countDocuments = (filter: Record<string, any>) => {
    const p = Promise.resolve(photos.filter((r) => match(r, filter)).length);
    return { session: () => p, then: (res: any, rej: any) => p.then(res, rej) };
  };
  PhotoModel.findOneAndUpdate = async (filter: Record<string, any>, update: Record<string, any>) => {
    const target = photos.find((r) => match(r, filter));
    if (!target) return null;
    if (update.$set) Object.assign(target, update.$set);
    if (update.$unset) for (const k of Object.keys(update.$unset)) delete target[k];
    if (update.$inc) for (const [k, v] of Object.entries(update.$inc)) target[k] = Number(target[k] || 0) + Number(v);
    if (update.$push?.lifecycleHistory) {
      target.lifecycleHistory = target.lifecycleHistory || [];
      if (update.$push.lifecycleHistory.$each) target.lifecycleHistory.push(...update.$push.lifecycleHistory.$each);
      else target.lifecycleHistory.push(update.$push.lifecycleHistory);
    }
    return target;
  };
  PhotoModel.updateOne = async (filter: Record<string, any>, update: Record<string, any>) => {
    const target = photos.find((r) => match(r, filter));
    if (!target) return { matchedCount: 0, modifiedCount: 0 };
    if (update.$set) Object.assign(target, update.$set);
    if (update.$unset) for (const k of Object.keys(update.$unset)) delete target[k];
    if (update.$inc) for (const [k, v] of Object.entries(update.$inc)) target[k] = Number(target[k] || 0) + Number(v);
    return { matchedCount: 1, modifiedCount: 1 };
  };
  PhotoModel.updateMany = async (filter: Record<string, any>, update: Record<string, any>) => {
    let count = 0;
    for (const target of photos.filter((r) => match(r, filter))) {
      if (update.$set) Object.assign(target, update.$set);
      count += 1;
    }
    return { matchedCount: count, modifiedCount: count };
  };

  const employeeModel = { findOne: async (filter: Record<string, any>) => employees.find((e) => match(e, filter)) || null };
  const adminCredModel = { findOne: async (filter: Record<string, any>) => adminCreds.find((a) => match(a, filter)) || null };
  const txRunner = { runInTransaction: async <R>(fn: (s: any) => Promise<R>) => fn({}) } as any;

  const service = new CustomerPickupPhotoService(pickupModel as any, PhotoModel as any, employeeModel as any, adminCredModel as any, txRunner);
  return {
    service,
    pickups,
    photos,
    customerId,
    otherCustomerId,
    empUserId,
    otherEmpUserId,
    pickupId,
    divisionId,
    otherDivisionId,
  };
}

function mockCloudinarySuccess(assetId: string, bytes: Buffer = VALID_PNG, overrides: Record<string, unknown> = {}) {
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (url: any) => {
    const u = String(url);
    if (u.includes('/resources/image/authenticated/')) {
      return new Response(
        JSON.stringify({
          asset_id: `prov-${Date.now()}`,
          public_id: assetId,
          resource_type: 'image',
          type: 'authenticated',
          bytes: bytes.length,
          format: 'png',
          width: 1,
          height: 1,
          version: 1700000001,
          created_at: new Date().toISOString(),
          ...overrides,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    if (u.includes('res.cloudinary.com/')) {
      return new Response(bytes, { status: 200, headers: { 'Content-Type': 'image/png' } });
    }
    if (u.includes('/image/destroy')) {
      return new Response(JSON.stringify({ result: 'ok' }), { status: 200 });
    }
    return new Response('not found', { status: 404 });
  });
}

describe('SE-3 Customer Pickup Photos (Backend Security, Lifecycle & Verification)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it('1–2. customer uploads valid photograph & multiple photos independently with server verification and private proxy', async () => {
    const h = createPhotoTestHarness();
    const auth1 = await h.service.authorizeUpload({ pickupId: h.pickupId, customerId: h.customerId, idempotencyKey: 'k1' });
    expect(auth1.folder).toBe(`${CUSTOMER_PICKUP_PHOTO_UPLOAD_FOLDER}/${h.pickupId}`);
    expect(auth1.deliveryType).toBe('authenticated');
    expect(auth1.overwrite).toBe(false);

    mockCloudinarySuccess(auth1.assetId);
    const comp1 = await h.service.completeUpload({ pickupId: h.pickupId, photoId: auth1.photoId, customerId: h.customerId });
    expect(comp1.photo?.status).toBe('VERIFIED');
    expect(comp1.photo?.mediaSource).toBe('CUSTOMER_UPLOAD');

    const auth2 = await h.service.authorizeUpload({ pickupId: h.pickupId, customerId: h.customerId, idempotencyKey: 'k2' });
    mockCloudinarySuccess(auth2.assetId);
    const comp2 = await h.service.completeUpload({ pickupId: h.pickupId, photoId: auth2.photoId, customerId: h.customerId });
    expect(comp2.photo?.displayOrder).toBe(1);

    const listed = await h.service.listCustomerPhotos(h.pickupId, h.customerId);
    expect(listed.photos).toHaveLength(2);
    expect(listed.photos[0]!.mediaPath).not.toContain('cloudinary.com');
    const media = await h.service.getAuthorizedCustomerMedia(h.pickupId, auth1.photoId, h.customerId);
    expect(media.contentType).toBe('image/png');
    expect(media.bytes.equals(VALID_PNG)).toBe(true);
  });

  it('3–8. enforces customer ownership, assigned employee access, and division-scoped admin access', async () => {
    const h = createPhotoTestHarness(PickupStatus.ASSIGNED);
    const auth = await h.service.authorizeUpload({ pickupId: h.pickupId, customerId: h.customerId, idempotencyKey: 'k-auth' });
    mockCloudinarySuccess(auth.assetId);
    await h.service.completeUpload({ pickupId: h.pickupId, photoId: auth.photoId, customerId: h.customerId });

    await expect(h.service.listCustomerPhotos(h.pickupId, h.otherCustomerId)).rejects.toThrow(ForbiddenException);
    await expect(
      h.service.authorizeUpload({ pickupId: h.pickupId, customerId: h.otherCustomerId, idempotencyKey: 'k-x' }),
    ).rejects.toThrow(ForbiddenException);
    await expect(h.service.listAssignedEmployeePhotos(h.pickupId, h.otherEmpUserId)).rejects.toThrow(ForbiddenException);

    const empList = await h.service.listAssignedEmployeePhotos(h.pickupId, h.empUserId);
    expect(empList.mediaSource).toBe('CUSTOMER_UPLOAD');
    expect(empList.readOnly).toBe(true);
    expect(empList.photos).toHaveLength(1);
    const empMedia = await h.service.getAuthorizedEmployeeMedia(h.pickupId, auth.photoId, h.empUserId);
    expect(empMedia.bytes.equals(VALID_PNG)).toBe(true);

    const allowedAdmin = { userId: OID(51), roles: [UserRole.ADMIN], staffRole: StaffRole.DISPATCHER };
    const wrongDivAdmin = { userId: OID(53), roles: [UserRole.ADMIN], staffRole: StaffRole.DISPATCHER };
    const adminList = await h.service.listAdminPhotos(h.pickupId, allowedAdmin);
    expect(adminList.photos).toHaveLength(1);
    await expect(h.service.listAdminPhotos(h.pickupId, wrongDivAdmin)).rejects.toThrow(ForbiddenException);
  });

  it('9–15. rejects invalid formats, oversized, corrupted/mismatched assets, expired auth, forged complete, and keeps complete idempotent', async () => {
    const h = createPhotoTestHarness();

    // SVG / invalid format rejected
    const a1 = await h.service.authorizeUpload({ pickupId: h.pickupId, customerId: h.customerId, idempotencyKey: 'bad-fmt' });
    mockCloudinarySuccess(a1.assetId, VALID_PNG, { format: 'svg' });
    await expect(h.service.completeUpload({ pickupId: h.pickupId, photoId: a1.photoId, customerId: h.customerId })).rejects.toThrow(ConflictException);

    // Oversized (> 5MB) rejected
    const a2 = await h.service.authorizeUpload({ pickupId: h.pickupId, customerId: h.customerId, idempotencyKey: 'oversize' });
    mockCloudinarySuccess(a2.assetId, VALID_PNG, { bytes: 10 * 1024 * 1024 });
    await expect(h.service.completeUpload({ pickupId: h.pickupId, photoId: a2.photoId, customerId: h.customerId })).rejects.toThrow(ConflictException);

    // Corrupted bytes disguised as PNG rejected
    const a3 = await h.service.authorizeUpload({ pickupId: h.pickupId, customerId: h.customerId, idempotencyKey: 'corrupt' });
    mockCloudinarySuccess(a3.assetId, Buffer.from('<svg onload=alert(1)>'));
    await expect(h.service.completeUpload({ pickupId: h.pickupId, photoId: a3.photoId, customerId: h.customerId })).rejects.toThrow(ConflictException);
    expect(h.photos.find((photo) => photo.photoId === a3.photoId)?.status).not.toBe('VERIFIED');

    // A plausible PNG header with corrupt compressed pixels must not become verified.
    const a3b = await h.service.authorizeUpload({ pickupId: h.pickupId, customerId: h.customerId, idempotencyKey: 'corrupt-pixels' });
    const corruptPixels = Buffer.from(VALID_PNG);
    corruptPixels[corruptPixels.length - 20] ^= 0xff;
    mockCloudinarySuccess(a3b.assetId, corruptPixels);
    await expect(h.service.completeUpload({ pickupId: h.pickupId, photoId: a3b.photoId, customerId: h.customerId })).rejects.toThrow(ConflictException);
    expect(h.photos.find((photo) => photo.photoId === a3b.photoId)?.status).not.toBe('VERIFIED');

    // Provider asset mismatch rejected
    const a4 = await h.service.authorizeUpload({ pickupId: h.pickupId, customerId: h.customerId, idempotencyKey: 'mismatch' });
    mockCloudinarySuccess('aslikaata/customer-pickup-photos/other/asset', VALID_PNG);
    await expect(h.service.completeUpload({ pickupId: h.pickupId, photoId: a4.photoId, customerId: h.customerId })).rejects.toThrow(ConflictException);

    // Expired authorization without upload rejected
    const a5 = await h.service.authorizeUpload({ pickupId: h.pickupId, customerId: h.customerId, idempotencyKey: 'expired' });
    h.photos.find((p) => p.photoId === a5.photoId)!.uploadAuthorizationExpiresAt = new Date(Date.now() - 10_000);
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('not found', { status: 404 }));
    await expect(h.service.completeUpload({ pickupId: h.pickupId, photoId: a5.photoId, customerId: h.customerId })).rejects.toThrow(ConflictException);

    // Duplicate completion is idempotent
    const a6 = await h.service.authorizeUpload({ pickupId: h.pickupId, customerId: h.customerId, idempotencyKey: 'idem-ok' });
    mockCloudinarySuccess(a6.assetId);
    const first = await h.service.completeUpload({ pickupId: h.pickupId, photoId: a6.photoId, customerId: h.customerId });
    const second = await h.service.completeUpload({ pickupId: h.pickupId, photoId: a6.photoId, customerId: h.customerId });
    expect(first.photo?.photoId).toBe(second.photo?.photoId);
    expect(h.photos.filter((p) => p.status === 'VERIFIED')).toHaveLength(1);
  });

  it('16–19. enforces photo-count limits, idempotent removal, and safe replacement preserving original on failure', async () => {
    const h = createPhotoTestHarness();
    const verifiedIds: string[] = [];
    for (let i = 0; i < MAX_CUSTOMER_PICKUP_PHOTOS; i += 1) {
      const a = await h.service.authorizeUpload({ pickupId: h.pickupId, customerId: h.customerId, idempotencyKey: `max-${i}` });
      mockCloudinarySuccess(a.assetId);
      await h.service.completeUpload({ pickupId: h.pickupId, photoId: a.photoId, customerId: h.customerId });
      verifiedIds.push(a.photoId);
    }

    await expect(
      h.service.authorizeUpload({ pickupId: h.pickupId, customerId: h.customerId, idempotencyKey: 'max-overflow' }),
    ).rejects.toThrow(ConflictException);

    // Failed replacement keeps original VERIFIED
    const repFail = await h.service.authorizeUpload({
      pickupId: h.pickupId,
      customerId: h.customerId,
      idempotencyKey: 'rep-fail',
      replacesPhotoId: verifiedIds[0],
    });
    mockCloudinarySuccess(repFail.assetId, Buffer.from('not-an-image'));
    await expect(h.service.completeUpload({ pickupId: h.pickupId, photoId: repFail.photoId, customerId: h.customerId })).rejects.toThrow(ConflictException);
    expect(h.photos.find((p) => p.photoId === verifiedIds[0])?.status).toBe('VERIFIED');

    // Successful replacement transitions original to SUPERSEDED without exceeding limit
    const repOk = await h.service.authorizeUpload({
      pickupId: h.pickupId,
      customerId: h.customerId,
      idempotencyKey: 'rep-ok',
      replacesPhotoId: verifiedIds[0],
    });
    mockCloudinarySuccess(repOk.assetId);
    await h.service.completeUpload({ pickupId: h.pickupId, photoId: repOk.photoId, customerId: h.customerId });
    expect(h.photos.find((p) => p.photoId === verifiedIds[0])?.status).toBe('SUPERSEDED');
    expect((await h.service.listCustomerPhotos(h.pickupId, h.customerId)).photos).toHaveLength(MAX_CUSTOMER_PICKUP_PHOTOS);

    // Removal hides photo & is idempotent
    mockCloudinarySuccess(repOk.assetId);
    const rem1 = await h.service.removePhoto({ pickupId: h.pickupId, photoId: repOk.photoId, customerId: h.customerId });
    const rem2 = await h.service.removePhoto({ pickupId: h.pickupId, photoId: repOk.photoId, customerId: h.customerId });
    expect(rem1.removed).toBe(true);
    expect(rem2.removed).toBe(true);
    expect((await h.service.listCustomerPhotos(h.pickupId, h.customerId)).photos).toHaveLength(MAX_CUSTOMER_PICKUP_PHOTOS - 1);
  });

  it('20–26. enforces lifecycle boundary, historical bookings, namespace cleanup safety & zero financial side effects', async () => {
    const h = createPhotoTestHarness(PickupStatus.REQUESTED);
    // Historical booking with 0 photos still works
    const empty = await h.service.listCustomerPhotos(h.pickupId, h.customerId);
    expect(empty.photos).toEqual([]);
    expect(empty.canManagePhotos).toBe(true);

    // Add one verified photo before IN_PROGRESS
    const a = await h.service.authorizeUpload({ pickupId: h.pickupId, customerId: h.customerId, idempotencyKey: 'pre-lock' });
    mockCloudinarySuccess(a.assetId);
    await h.service.completeUpload({ pickupId: h.pickupId, photoId: a.photoId, customerId: h.customerId });

    // Transition to IN_PROGRESS -> mutations blocked, read-only viewing preserved
    h.pickups[0]!.status = PickupStatus.IN_PROGRESS;
    const locked = await h.service.listCustomerPhotos(h.pickupId, h.customerId);
    expect(locked.canManagePhotos).toBe(false);
    expect(locked.photos).toHaveLength(1);
    await expect(
      h.service.authorizeUpload({ pickupId: h.pickupId, customerId: h.customerId, idempotencyKey: 'post-lock' }),
    ).rejects.toThrow(ConflictException);
    await expect(h.service.removePhoto({ pickupId: h.pickupId, photoId: a.photoId, customerId: h.customerId })).rejects.toThrow(ConflictException);

    // Cancelled pickup rejects mutations
    h.pickups[0]!.status = PickupStatus.CANCELLED;
    await expect(
      h.service.authorizeUpload({ pickupId: h.pickupId, customerId: h.customerId, idempotencyKey: 'cancelled' }),
    ).rejects.toThrow(ConflictException);

    // Cleanup rejects assets outside customer-pickup-photos namespace
    await expect(deleteCustomerPickupPhotoAsset('aslikaata/purchase-evidence/p1/l1/e1')).rejects.toThrow(/restricted customer photo namespace/);
    await expect(deleteCustomerPickupPhotoAsset('aslikaata/catalog/cat/c1')).rejects.toThrow(/restricted customer photo namespace/);

    // Invalid empty idempotency key rejected
    h.pickups[0]!.status = PickupStatus.REQUESTED;
    await expect(
      h.service.authorizeUpload({ pickupId: h.pickupId, customerId: h.customerId, idempotencyKey: '   ' }),
    ).rejects.toThrow(BadRequestException);
    expect(signCustomerPickupPhotoUpload({ photoId: '../bad', pickupId: h.pickupId, assetId: 'bad' })).toBeNull();
  });
});
