import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Cron, CronExpression } from '@nestjs/schedule';
import { randomUUID } from 'node:crypto';
import { Model, type ClientSession } from 'mongoose';
import { TransactionRunner } from '../../common/database/transaction-runner.js';
import type { CurrentUserPayload } from '../../common/decorators/current-user.decorator.js';
import { StaffRole } from '../../common/decorators/staff-access.decorator.js';
import {
  authenticatedCustomerPickupPhotoUrl,
  CloudinaryEvidenceProviderError,
  CUSTOMER_PICKUP_PHOTO_ALLOWED_FORMATS,
  CUSTOMER_PICKUP_PHOTO_UPLOAD_FOLDER,
  deleteCustomerPickupPhotoAsset,
  getCustomerPickupPhotoAsset,
  isCloudinaryConfigured,
  MAX_CUSTOMER_PICKUP_PHOTO_MB,
  MAX_CUSTOMER_PICKUP_PHOTOS,
  signCustomerPickupPhotoUpload,
  type CloudinaryPurchaseEvidenceAsset,
} from '../../common/utils/cloudinary.util.js';
import { AdminCredential, type AdminCredentialDocument } from '../identity/schemas/admin-credential.schema.js';
import { EmployeeProfile, EmployeeStatus, type EmployeeProfileDocument } from '../employees/schemas/employee-profile.schema.js';
import { hasValidImageContent, MAX_EVIDENCE_IMAGE_DIMENSION, MAX_EVIDENCE_IMAGE_PIXELS } from './image-content-validation.js';
import { Pickup, type PickupDocument } from './schemas/pickup.schema.js';
import { PickupStatus } from './schemas/pickup-status.enum.js';
import { CustomerPickupPhoto, type CustomerPickupPhotoDocument } from './schemas/customer-pickup-photo.schema.js';

const CUSTOMER_MUTABLE_STATUSES = new Set<string>([
  PickupStatus.REQUESTED,
  PickupStatus.SCHEDULED,
  PickupStatus.ASSIGNED,
  PickupStatus.ON_THE_WAY,
  PickupStatus.ARRIVED,
  PickupStatus.VERIFIED,
]);

const MAX_AUTH_ATTEMPTS = 3;
const MAX_VERIFICATION_ATTEMPTS = 8;
const VERIFICATION_LEASE_MS = 45_000;
const ALLOWED_FORMAT_SET = new Set(CUSTOMER_PICKUP_PHOTO_ALLOWED_FORMATS.split(',').map((f) => f.trim().toLowerCase()));
const MAX_PHOTO_BYTES = MAX_CUSTOMER_PICKUP_PHOTO_MB * 1024 * 1024;
const CONTENT_TYPES: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  heic: 'image/heic',
  heif: 'image/heif',
};

export interface SafeCustomerPhotoView {
  photoId: string;
  pickupId: string;
  mediaSource: 'CUSTOMER_UPLOAD';
  status: string;
  displayOrder: number;
  format?: string;
  bytes?: number;
  width?: number;
  height?: number;
  createdAt: Date;
  uploadedAt: Date | null;
  verifiedAt: Date | null;
  replacesPhotoId?: string;
  mediaPath: string;
}

class PhotoStateChangedError extends Error {
  constructor() {
    super('Pickup or photo state changed concurrently.');
    this.name = 'PhotoStateChangedError';
  }
}

@Injectable()
export class CustomerPickupPhotoService {
  private cleanupRunning = false;

  constructor(
    @InjectModel(Pickup.name) private readonly pickupModel: Model<PickupDocument>,
    @InjectModel(CustomerPickupPhoto.name) private readonly photoModel: Model<CustomerPickupPhotoDocument>,
    @InjectModel(EmployeeProfile.name) private readonly employeeModel: Model<EmployeeProfileDocument>,
    @Optional() @InjectModel(AdminCredential.name) private readonly adminCredModel?: Model<AdminCredentialDocument>,
    @Optional() private readonly transactionRunner?: TransactionRunner,
  ) {}

  isMutableStatus(status: string): boolean {
    return CUSTOMER_MUTABLE_STATUSES.has(status);
  }

  private readOnlyReasonFor(status: string): string | null {
    if (this.isMutableStatus(status)) return null;
    if (status === PickupStatus.CANCELLED || status === PickupStatus.FAILED) {
      return 'Photos cannot be changed for a cancelled or failed pickup.';
    }
    return 'Photos are locked now that scrap collection and weighing have started.';
  }

  private toSafeView(photo: CustomerPickupPhotoDocument, rolePrefix: 'customer' | 'employee' | 'admin'): SafeCustomerPhotoView {
    return {
      photoId: photo.photoId,
      pickupId: String(photo.pickupId),
      mediaSource: 'CUSTOMER_UPLOAD',
      status: photo.status,
      displayOrder: photo.displayOrder ?? 0,
      format: photo.cloudinaryFormat,
      bytes: photo.cloudinaryBytes,
      width: photo.cloudinaryWidth,
      height: photo.cloudinaryHeight,
      createdAt: photo.createdAtServer,
      uploadedAt: photo.uploadedAtServer,
      verifiedAt: photo.verifiedAtServer,
      ...(photo.replacesPhotoId ? { replacesPhotoId: photo.replacesPhotoId } : {}),
      mediaPath:
        rolePrefix === 'customer'
          ? `/customer/pickups/${String(photo.pickupId)}/photos/${photo.photoId}/media`
          : rolePrefix === 'employee'
            ? `/employee/pickups/${String(photo.pickupId)}/customer-photos/${photo.photoId}/media`
            : `/admin/pickups/${String(photo.pickupId)}/customer-photos/${photo.photoId}/media`,
    };
  }

  private async assertCustomerOwnedPickup(pickupId: string, customerId: string): Promise<PickupDocument> {
    const pickup = await this.pickupModel.findById(pickupId);
    if (!pickup) throw new NotFoundException('Pickup not found.');
    if (String(pickup.customerId) !== String(customerId)) {
      throw new ForbiddenException('You do not have permission to access photos for this pickup.');
    }
    return pickup;
  }

  private async assertAssignedEmployeePickup(pickupId: string, employeeUserId: string): Promise<PickupDocument> {
    const pickup = await this.pickupModel.findById(pickupId);
    if (!pickup) throw new NotFoundException('Pickup not found.');
    const employee = await this.employeeModel.findOne({ userId: employeeUserId, status: EmployeeStatus.APPROVED });
    if (!employee || String(pickup.assignment?.employeeProfileId || '') !== String(employee._id)) {
      throw new ForbiddenException('Only the currently assigned active employee may view customer photos for this pickup.');
    }
    return pickup;
  }

  private async assertAdminPickupAccess(pickupId: string, actor: CurrentUserPayload): Promise<PickupDocument> {
    const pickup = await this.pickupModel.findById(pickupId);
    if (!pickup) throw new NotFoundException('Pickup not found.');
    if (actor.staffRole === StaffRole.SUPER_ADMIN) return pickup;
    if (!this.adminCredModel) {
      throw new ForbiddenException('Administrative scope cannot be verified.');
    }
    const cred = await this.adminCredModel.findOne({ userId: actor.userId });
    if (!cred?.divisionId || String(cred.divisionId) !== String(pickup.divisionId)) {
      throw new ForbiddenException('Cross-location administrative access to customer pickup photos is prohibited.');
    }
    return pickup;
  }

  async listCustomerPhotos(pickupId: string, customerId: string) {
    const pickup = await this.assertCustomerOwnedPickup(pickupId, customerId);
    const verified = await this.photoModel
      .find({ pickupId: String(pickup._id), customerId: String(customerId), status: 'VERIFIED' })
      .sort({ displayOrder: 1, createdAtServer: 1 });
    return {
      enabled: isCloudinaryConfigured(),
      maxPhotos: MAX_CUSTOMER_PICKUP_PHOTOS,
      maxMb: MAX_CUSTOMER_PICKUP_PHOTO_MB,
      canManagePhotos: this.isMutableStatus(pickup.status),
      readOnlyReason: this.readOnlyReasonFor(pickup.status),
      photos: verified.map((p) => this.toSafeView(p, 'customer')),
    };
  }

  async listAssignedEmployeePhotos(pickupId: string, employeeUserId: string) {
    const pickup = await this.assertAssignedEmployeePickup(pickupId, employeeUserId);
    const verified = await this.photoModel
      .find({ pickupId: String(pickup._id), status: 'VERIFIED' })
      .sort({ displayOrder: 1, createdAtServer: 1 });
    return {
      pickupId: String(pickup._id),
      mediaSource: 'CUSTOMER_UPLOAD' as const,
      readOnly: true,
      photos: verified.map((p) => this.toSafeView(p, 'employee')),
    };
  }

  async listAdminPhotos(pickupId: string, actor: CurrentUserPayload) {
    const pickup = await this.assertAdminPickupAccess(pickupId, actor);
    const verified = await this.photoModel
      .find({ pickupId: String(pickup._id), status: 'VERIFIED' })
      .sort({ displayOrder: 1, createdAtServer: 1 });
    return {
      pickupId: String(pickup._id),
      mediaSource: 'CUSTOMER_UPLOAD' as const,
      photos: verified.map((p) => this.toSafeView(p, 'admin')),
    };
  }

  async authorizeUpload(input: {
    pickupId: string;
    customerId: string;
    idempotencyKey: string;
    replacesPhotoId?: string;
  }) {
    const key = input.idempotencyKey?.trim();
    if (!key || key.length > 160) {
      throw new BadRequestException('A valid photo upload idempotency key is required.');
    }
    const pickup = await this.assertCustomerOwnedPickup(input.pickupId, input.customerId);
    if (!this.isMutableStatus(pickup.status)) {
      throw new ConflictException(this.readOnlyReasonFor(pickup.status) || 'Pickup is no longer eligible for customer photo uploads.');
    }

    let existing = await this.photoModel.findOne({ pickupId: String(pickup._id), idempotencyKey: key });
    if (existing) {
      if (String(existing.customerId) !== String(input.customerId)) {
        throw new ForbiddenException('Photo upload key belongs to another customer.');
      }
      if (input.replacesPhotoId && existing.replacesPhotoId !== input.replacesPhotoId) {
        throw new ConflictException('Idempotency key is bound to a different photo replacement.');
      }
      if (existing.status === 'VERIFIED') {
        throw new ConflictException('This photo upload is already verified.');
      }
      if (existing.status === 'REMOVED' || existing.status === 'SUPERSEDED' || existing.status === 'FAILED' || existing.status === 'EXPIRED') {
        throw new ConflictException(`Photo upload cannot be authorized from ${existing.status}.`);
      }
    }

    let displayOrder = 0;
    if (input.replacesPhotoId) {
      const target = await this.photoModel.findOne({
        photoId: input.replacesPhotoId,
        pickupId: String(pickup._id),
        customerId: String(input.customerId),
        status: 'VERIFIED',
      });
      if (!target) {
        throw new NotFoundException('Verified photo to replace was not found.');
      }
      displayOrder = target.displayOrder ?? 0;
    } else {
      const nowCheck = new Date();
      const verifiedCount = await this.photoModel.countDocuments({
        pickupId: String(pickup._id),
        customerId: String(input.customerId),
        status: 'VERIFIED',
      });
      const inFlightNewCount = await this.photoModel.countDocuments({
        pickupId: String(pickup._id),
        customerId: String(input.customerId),
        status: { $in: ['AUTHORIZED', 'UPLOADED'] },
        replacesPhotoId: null,
        uploadAuthorizationExpiresAt: { $gt: nowCheck },
      });
      if (!existing && verifiedCount + inFlightNewCount >= MAX_CUSTOMER_PICKUP_PHOTOS) {
        throw new ConflictException(`Maximum ${MAX_CUSTOMER_PICKUP_PHOTOS} customer photos allowed per pickup.`);
      }
      displayOrder = verifiedCount + inFlightNewCount;
    }

    // Fence against pickup status transitions racing the upload authorization.
    const fence = await this.pickupModel.updateOne(
      {
        _id: pickup._id,
        customerId: pickup.customerId,
        status: pickup.status,
        __v: pickup.__v ?? 0,
      },
      { $inc: { __v: 1 } },
    );
    if (!fence.matchedCount) {
      throw new ConflictException('Pickup changed while upload authorization was being prepared. Refresh and retry.');
    }

    if (!existing) {
      const createdAt = new Date();
      try {
        const draft = new this.photoModel({
          pickupId: String(pickup._id),
          customerId: String(input.customerId),
          mediaSource: 'CUSTOMER_UPLOAD',
          idempotencyKey: key,
          displayOrder,
          ...(input.replacesPhotoId ? { replacesPhotoId: input.replacesPhotoId } : {}),
          status: 'PENDING',
          createdAtServer: createdAt,
          lifecycleHistory: [{ status: 'PENDING', at: createdAt, actorId: String(input.customerId) }],
        });
        existing = await draft.save();
      } catch (error) {
        if ((error as { code?: number })?.code !== 11000) throw error;
        existing = await this.photoModel.findOne({ pickupId: String(pickup._id), idempotencyKey: key });
        if (!existing || String(existing.customerId) !== String(input.customerId)) {
          throw new ConflictException('Concurrent photo authorization conflict.');
        }
      }
    }

    const now = new Date();
    const publicId = `${CUSTOMER_PICKUP_PHOTO_UPLOAD_FOLDER}/${String(pickup._id)}/${existing.photoId}`;

    if (
      existing.status === 'AUTHORIZED' &&
      existing.uploadAuthorizationExpiresAt &&
      existing.uploadAuthorizationExpiresAt.getTime() > now.getTime() &&
      existing.cloudinaryUploadTimestamp &&
      existing.cloudinaryAssetId === publicId
    ) {
      const signed = signCustomerPickupPhotoUpload({
        photoId: existing.photoId,
        pickupId: String(pickup._id),
        assetId: publicId,
        uploadTimestamp: existing.cloudinaryUploadTimestamp,
      });
      if (!signed) throw new ServiceUnavailableException('Cloudinary photo storage is not configured.');
      return signed;
    }

    if ((existing.uploadAuthorizationAttempts || 0) >= MAX_AUTH_ATTEMPTS) {
      throw new ConflictException('Upload authorization retry limit reached for this photo.');
    }

    const candidate = signCustomerPickupPhotoUpload({
      photoId: existing.photoId,
      pickupId: String(pickup._id),
      assetId: publicId,
      now: now.getTime(),
    });
    if (!candidate) throw new ServiceUnavailableException('Cloudinary photo storage is not configured.');

    const updated = await this.photoModel.findOneAndUpdate(
      {
        photoId: existing.photoId,
        status: { $in: ['PENDING', 'AUTHORIZED'] },
        uploadAuthorizationAttempts: { $lt: MAX_AUTH_ATTEMPTS },
        $or: [
          { uploadAuthorizationExpiresAt: null },
          { uploadAuthorizationExpiresAt: { $lte: now } },
          { uploadAuthorizationExpiresAt: { $exists: false } },
        ],
      },
      {
        $set: {
          status: 'AUTHORIZED',
          cloudinaryAssetId: publicId,
          cloudinaryUploadTimestamp: candidate.timestamp,
          uploadAuthorizationIssuedAt: now,
          uploadAuthorizationExpiresAt: candidate.authorizationExpiresAt,
        },
        $push: { lifecycleHistory: { status: 'AUTHORIZED', at: now, actorId: String(input.customerId) } },
        $inc: { uploadAuthorizationAttempts: 1, __v: 1 },
      },
      { new: true },
    );

    const resolved = updated || (await this.photoModel.findOne({ photoId: existing.photoId }));
    if (
      !resolved ||
      resolved.status !== 'AUTHORIZED' ||
      !resolved.cloudinaryAssetId ||
      !resolved.cloudinaryUploadTimestamp ||
      !resolved.uploadAuthorizationExpiresAt ||
      resolved.uploadAuthorizationExpiresAt.getTime() <= Date.now()
    ) {
      throw new ConflictException('Upload authorization changed concurrently or expired. Retry with a fresh upload.');
    }

    const signed = signCustomerPickupPhotoUpload({
      photoId: resolved.photoId,
      pickupId: String(pickup._id),
      assetId: resolved.cloudinaryAssetId,
      uploadTimestamp: resolved.cloudinaryUploadTimestamp,
    });
    if (!signed) throw new ServiceUnavailableException('Cloudinary photo storage is not configured.');
    return signed;
  }

  private validateCloudinaryAsset(photo: CustomerPickupPhotoDocument, asset: CloudinaryPurchaseEvidenceAsset): string | null {
    if (asset.resourceType !== 'image' || asset.deliveryType !== 'authenticated') {
      return 'UNEXPECTED_MEDIA_TYPE';
    }
    if (asset.publicId !== photo.cloudinaryAssetId) {
      return 'ASSET_IDENTITY_MISMATCH';
    }
    if (!ALLOWED_FORMAT_SET.has(asset.format)) {
      return 'UNSUPPORTED_IMAGE_FORMAT';
    }
    if (!Number.isFinite(asset.bytes) || asset.bytes < 1 || asset.bytes > MAX_PHOTO_BYTES) {
      return 'IMAGE_SIZE_OUT_OF_RANGE';
    }
    if (
      !Number.isInteger(asset.width) ||
      !Number.isInteger(asset.height) ||
      asset.width < 1 ||
      asset.height < 1 ||
      asset.width > MAX_EVIDENCE_IMAGE_DIMENSION ||
      asset.height > MAX_EVIDENCE_IMAGE_DIMENSION ||
      asset.width * asset.height > MAX_EVIDENCE_IMAGE_PIXELS
    ) {
      return 'IMAGE_DIMENSIONS_INVALID';
    }
    return null;
  }

  private async fetchPrivateBytes(assetId: string, version: number, format: string): Promise<Buffer> {
    const url = authenticatedCustomerPickupPhotoUrl({ assetId, version, format });
    if (!url) throw new ServiceUnavailableException('Cloudinary photo retrieval URL could not be signed.');
    let res: Response;
    try {
      res = await fetch(url, { signal: AbortSignal.timeout(10000) });
    } catch {
      throw new ServiceUnavailableException('Cloudinary photo media is temporarily unavailable.');
    }
    if (!res.ok) {
      throw new ServiceUnavailableException(`Cloudinary photo media returned HTTP ${res.status}.`);
    }
    const buf = Buffer.from(await res.arrayBuffer());
    return buf;
  }

  private async releaseLease(photoId: string, claimId: string) {
    await this.photoModel.updateOne(
      { photoId, verificationLeaseId: claimId },
      { $unset: { verificationLeaseId: 1, verificationLeaseExpiresAt: 1 } },
    );
  }

  private async failVerification(photo: CustomerPickupPhotoDocument, claimId: string, reasonCode: string, cleanupAsset: boolean) {
    const now = new Date();
    await this.photoModel.updateOne(
      { photoId: photo.photoId, verificationLeaseId: claimId },
      {
        $set: {
          status: 'FAILED',
          lastVerificationFailureCode: reasonCode,
          cleanupStatus: cleanupAsset ? 'PENDING' : 'NOT_REQUIRED',
        },
        $unset: { verificationLeaseId: 1, verificationLeaseExpiresAt: 1 },
        $push: { lifecycleHistory: { status: 'FAILED', at: now, actorId: 'SERVER_VERIFIER', reasonCode } },
        $inc: { __v: 1 },
      },
    );
    if (cleanupAsset && photo.cloudinaryAssetId) {
      await deleteCustomerPickupPhotoAsset(photo.cloudinaryAssetId).catch(() => false);
    }
    throw new ConflictException(`Photo verification failed (${reasonCode}). Please try uploading another photo.`);
  }

  async completeUpload(input: { pickupId: string; photoId: string; customerId: string }) {
    const pickup = await this.assertCustomerOwnedPickup(input.pickupId, input.customerId);
    if (!this.isMutableStatus(pickup.status)) {
      throw new ConflictException(this.readOnlyReasonFor(pickup.status) || 'Pickup is no longer eligible for photo completion.');
    }
    const photo = await this.photoModel.findOne({
      photoId: input.photoId,
      pickupId: String(pickup._id),
      customerId: String(input.customerId),
    });
    if (!photo) throw new NotFoundException('Customer photo record not found.');

    if (photo.status === 'VERIFIED') {
      return { photo: this.toSafeView(photo, 'customer') };
    }
    if (photo.status === 'REMOVED' || photo.status === 'SUPERSEDED' || photo.status === 'FAILED' || photo.status === 'EXPIRED') {
      throw new ConflictException(`Photo cannot be verified from ${photo.status}.`);
    }
    if (!photo.cloudinaryAssetId || !photo.uploadAuthorizationIssuedAt || !photo.uploadAuthorizationExpiresAt) {
      throw new ConflictException('No active upload authorization exists for this photo.');
    }
    if ((photo.verificationAttempts || 0) >= MAX_VERIFICATION_ATTEMPTS) {
      throw new ConflictException('Verification retry limit reached for this photo.');
    }

    const now = new Date();
    const claimId = randomUUID();
    const claimed = await this.photoModel.findOneAndUpdate(
      {
        photoId: photo.photoId,
        pickupId: String(pickup._id),
        customerId: String(input.customerId),
        status: { $in: ['AUTHORIZED', 'UPLOADED'] },
        verificationAttempts: { $lt: MAX_VERIFICATION_ATTEMPTS },
        $or: [
          { verificationLeaseExpiresAt: null },
          { verificationLeaseExpiresAt: { $lte: now } },
          { verificationLeaseExpiresAt: { $exists: false } },
        ],
      },
      {
        $set: {
          verificationLeaseId: claimId,
          verificationLeaseExpiresAt: new Date(now.getTime() + VERIFICATION_LEASE_MS),
          lastVerificationAttemptAt: now,
        },
        $inc: { verificationAttempts: 1, __v: 1 },
      },
      { new: true },
    );

    if (!claimed) {
      const current = await this.photoModel.findOne({ photoId: photo.photoId });
      if (current?.status === 'VERIFIED') {
        return { photo: this.toSafeView(current, 'customer') };
      }
      if (current?.verificationLeaseExpiresAt && current.verificationLeaseExpiresAt.getTime() > Date.now()) {
        return { status: 'VERIFYING', retryAfterSeconds: 2 };
      }
      throw new ConflictException('Photo state changed while verification was starting. Retry safely.');
    }

    let asset: CloudinaryPurchaseEvidenceAsset | null;
    try {
      asset = await getCustomerPickupPhotoAsset(claimed.cloudinaryAssetId!);
    } catch (error) {
      await this.releaseLease(claimed.photoId, claimId);
      if (error instanceof CloudinaryEvidenceProviderError) throw new ServiceUnavailableException(error.message);
      throw new ServiceUnavailableException('Cloudinary photo verification is temporarily unavailable.');
    }

    if (!asset) {
      if (claimed.uploadAuthorizationExpiresAt!.getTime() > Date.now()) {
        await this.releaseLease(claimed.photoId, claimId);
        return { status: 'PENDING', retryAfterSeconds: 3 };
      }
      return this.failVerification(claimed, claimId, 'UPLOAD_NOT_FOUND_AFTER_AUTHORIZATION_EXPIRED', false);
    }

    const invalidReason = this.validateCloudinaryAsset(claimed, asset);
    if (invalidReason) return this.failVerification(claimed, claimId, invalidReason, true);

    let mediaBytes: Buffer;
    try {
      mediaBytes = await this.fetchPrivateBytes(claimed.cloudinaryAssetId!, asset.version, asset.format);
    } catch (error) {
      await this.releaseLease(claimed.photoId, claimId);
      throw error;
    }

    if (mediaBytes.length !== asset.bytes) {
      return this.failVerification(claimed, claimId, 'IMAGE_SIZE_METADATA_MISMATCH', true);
    }
    if (!await hasValidImageContent(mediaBytes, asset.format, asset.width, asset.height, MAX_PHOTO_BYTES)) {
      return this.failVerification(claimed, claimId, 'IMAGE_CONTENT_INVALID_OR_TRUNCATED', true);
    }

    const verifiedAt = new Date();
    const applyVerification = async (session?: ClientSession) => {
      const currentPickupQuery = this.pickupModel.findById(pickup._id);
      if (session) currentPickupQuery.session(session);
      const currentPickup = await currentPickupQuery;
      if (!currentPickup || String(currentPickup.customerId) !== String(input.customerId) || !this.isMutableStatus(currentPickup.status)) {
        throw new PhotoStateChangedError();
      }
      const fenceRes = await this.pickupModel.updateOne(
        { _id: currentPickup._id, status: currentPickup.status, __v: currentPickup.__v ?? 0 },
        { $inc: { __v: 1 } },
        session ? { session } : undefined,
      );
      if (!fenceRes.matchedCount) throw new PhotoStateChangedError();

      if (!claimed.replacesPhotoId) {
        const activeCountQuery = this.photoModel.countDocuments({
          pickupId: String(pickup._id),
          customerId: String(input.customerId),
          status: 'VERIFIED',
        });
        if (session) activeCountQuery.session(session);
        const activeCount = await activeCountQuery;
        if (activeCount >= MAX_CUSTOMER_PICKUP_PHOTOS) {
          throw new ConflictException(`Maximum ${MAX_CUSTOMER_PICKUP_PHOTOS} customer photos allowed per pickup.`);
        }
      } else {
        const replaced = await this.photoModel.findOneAndUpdate(
          {
            photoId: claimed.replacesPhotoId,
            pickupId: String(pickup._id),
            customerId: String(input.customerId),
            status: 'VERIFIED',
          },
          {
            $set: {
              status: 'SUPERSEDED',
              replacedByPhotoId: claimed.photoId,
              supersededAtServer: verifiedAt,
              cleanupStatus: 'PENDING',
            },
            $push: {
              lifecycleHistory: {
                status: 'SUPERSEDED',
                at: verifiedAt,
                actorId: String(input.customerId),
                reasonCode: `REPLACED_BY:${claimed.photoId}`,
              },
            },
            $inc: { __v: 1 },
          },
          { new: true, ...(session ? { session } : {}) },
        );
        if (!replaced) throw new PhotoStateChangedError();
      }

      const verifiedDoc = await this.photoModel.findOneAndUpdate(
        {
          photoId: claimed.photoId,
          status: { $in: ['AUTHORIZED', 'UPLOADED'] },
          verificationLeaseId: claimId,
          cloudinaryAssetId: claimed.cloudinaryAssetId,
        },
        {
          $set: {
            status: 'VERIFIED',
            cloudinaryProviderAssetId: asset!.assetId,
            cloudinaryVersion: asset!.version,
            cloudinaryFormat: asset!.format,
            cloudinaryBytes: asset!.bytes,
            cloudinaryWidth: asset!.width,
            cloudinaryHeight: asset!.height,
            cloudinaryResourceType: asset!.resourceType,
            cloudinaryDeliveryType: asset!.deliveryType,
            uploadedAtServer: new Date(asset!.createdAt || verifiedAt.toISOString()),
            verifiedAtServer: verifiedAt,
            cleanupStatus: 'NOT_REQUIRED',
          },
          $unset: { verificationLeaseId: 1, verificationLeaseExpiresAt: 1 },
          $push: {
            lifecycleHistory: {
              $each: [
                { status: 'UPLOADED', at: new Date(asset!.createdAt || verifiedAt.toISOString()), actorId: 'CLOUDINARY_ADMIN_API' },
                { status: 'VERIFIED', at: verifiedAt, actorId: 'SERVER_VERIFIER' },
              ],
            },
          },
          $inc: { __v: 1 },
        },
        { new: true, ...(session ? { session } : {}) },
      );
      if (!verifiedDoc) throw new PhotoStateChangedError();
      return verifiedDoc;
    };

    try {
      const verified = this.transactionRunner
        ? await this.transactionRunner.runInTransaction(async (session) => applyVerification(session))
        : await applyVerification();
      return { photo: this.toSafeView(verified, 'customer') };
    } catch (error) {
      const latest = await this.photoModel.findOne({ photoId: claimed.photoId });
      if (latest?.status === 'VERIFIED') return { photo: this.toSafeView(latest, 'customer') };
      if (error instanceof PhotoStateChangedError) {
        return this.failVerification(claimed, claimId, 'PICKUP_OR_PHOTO_CHANGED_DURING_VERIFICATION', true);
      }
      await this.releaseLease(claimed.photoId, claimId);
      throw error;
    }
  }

  async removePhoto(input: { pickupId: string; photoId: string; customerId: string }) {
    const pickup = await this.assertCustomerOwnedPickup(input.pickupId, input.customerId);
    if (!this.isMutableStatus(pickup.status)) {
      throw new ConflictException(this.readOnlyReasonFor(pickup.status) || 'Photos can no longer be removed for this pickup.');
    }
    const existing = await this.photoModel.findOne({
      photoId: input.photoId,
      pickupId: String(pickup._id),
      customerId: String(input.customerId),
    });
    if (!existing) throw new NotFoundException('Photo not found.');
    if (existing.status === 'REMOVED' || existing.status === 'SUPERSEDED') {
      return { photoId: existing.photoId, status: existing.status, removed: true };
    }

    const now = new Date();
    const updated = await this.photoModel.findOneAndUpdate(
      {
        photoId: existing.photoId,
        pickupId: String(pickup._id),
        customerId: String(input.customerId),
        status: { $in: ['PENDING', 'AUTHORIZED', 'UPLOADED', 'VERIFIED', 'FAILED'] },
      },
      {
        $set: {
          status: 'REMOVED',
          removedAtServer: now,
          cleanupStatus: existing.cloudinaryAssetId ? 'PENDING' : 'NOT_REQUIRED',
        },
        $unset: { verificationLeaseId: 1, verificationLeaseExpiresAt: 1 },
        $push: { lifecycleHistory: { status: 'REMOVED', at: now, actorId: String(input.customerId) } },
        $inc: { __v: 1 },
      },
      { new: true },
    );

    if (updated?.cloudinaryAssetId && isCloudinaryConfigured()) {
      const deleted = await deleteCustomerPickupPhotoAsset(updated.cloudinaryAssetId).catch(() => false);
      if (deleted) {
        await this.photoModel.updateOne(
          { photoId: updated.photoId, status: 'REMOVED' },
          { $set: { cleanupStatus: 'COMPLETE', cleanupAttemptedAt: new Date() } },
        );
      }
    }

    return { photoId: existing.photoId, status: 'REMOVED', removed: true };
  }

  private async loadVerifiedMediaBytes(pickupId: string, photoId: string) {
    const photo = await this.photoModel.findOne({ photoId, pickupId, status: 'VERIFIED' });
    if (!photo || !photo.cloudinaryAssetId || !photo.cloudinaryVersion || !photo.cloudinaryFormat) {
      throw new NotFoundException('Verified customer photo not found.');
    }
    const bytes = await this.fetchPrivateBytes(photo.cloudinaryAssetId, photo.cloudinaryVersion, photo.cloudinaryFormat);
    const contentType = CONTENT_TYPES[photo.cloudinaryFormat.toLowerCase()] || 'application/octet-stream';
    return { contentType, bytes };
  }

  async getAuthorizedCustomerMedia(pickupId: string, photoId: string, customerId: string) {
    const pickup = await this.assertCustomerOwnedPickup(pickupId, customerId);
    return this.loadVerifiedMediaBytes(String(pickup._id), photoId);
  }

  async getAuthorizedEmployeeMedia(pickupId: string, photoId: string, employeeUserId: string) {
    const pickup = await this.assertAssignedEmployeePickup(pickupId, employeeUserId);
    return this.loadVerifiedMediaBytes(String(pickup._id), photoId);
  }

  async getAuthorizedAdminMedia(pickupId: string, photoId: string, actor: CurrentUserPayload) {
    const pickup = await this.assertAdminPickupAccess(pickupId, actor);
    return this.loadVerifiedMediaBytes(String(pickup._id), photoId);
  }

  @Cron(CronExpression.EVERY_10_MINUTES)
  async cleanupPendingAssets(): Promise<void> {
    if (this.cleanupRunning || !isCloudinaryConfigured()) return;
    this.cleanupRunning = true;
    try {
      const now = new Date();
      await this.photoModel.updateMany(
        { status: 'AUTHORIZED', uploadAuthorizationExpiresAt: { $lte: now } },
        {
          $set: { status: 'EXPIRED', cleanupStatus: 'PENDING' },
          $push: { lifecycleHistory: { status: 'EXPIRED', at: now, actorId: 'CLEANUP_SCHEDULER' } },
        },
      );
      const pending = await this.photoModel
        .find({
          status: { $in: ['REMOVED', 'SUPERSEDED', 'FAILED', 'EXPIRED'] },
          cleanupStatus: 'PENDING',
          cloudinaryAssetId: { $type: 'string' },
        })
        .limit(20);
      for (const doc of pending) {
        if (!doc.cloudinaryAssetId?.startsWith(`${CUSTOMER_PICKUP_PHOTO_UPLOAD_FOLDER}/`)) continue;
        const ok = await deleteCustomerPickupPhotoAsset(doc.cloudinaryAssetId).catch(() => false);
        await this.photoModel.updateOne(
          { photoId: doc.photoId },
          { $set: { cleanupStatus: ok ? 'COMPLETE' : 'FAILED', cleanupAttemptedAt: new Date() } },
        );
      }
    } finally {
      this.cleanupRunning = false;
    }
  }
}
