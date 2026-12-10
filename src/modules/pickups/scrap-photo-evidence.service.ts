import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException, Optional, ServiceUnavailableException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import type { ClientSession, QueryFilter } from 'mongoose';
import { Cron, CronExpression } from '@nestjs/schedule';
import { randomUUID } from 'node:crypto';
import { TransactionRunner } from '../../common/database/transaction-runner.js';
import { hasValidImageContent, MAX_EVIDENCE_IMAGE_DIMENSION, MAX_EVIDENCE_IMAGE_PIXELS } from './image-content-validation.js';
import { Pickup, PickupDocument } from './schemas/pickup.schema.js';
import { PickupStatus } from './schemas/pickup-status.enum.js';
import { ScrapPhotoEvidence, ScrapPhotoEvidenceDocument, ScrapEvidenceStatus } from './schemas/scrap-photo-evidence.schema.js';
import { assertScrapEvidenceOwnership } from './scrap-evidence-ownership.js';
import { EmployeeProfile, EmployeeProfileDocument } from '../employees/schemas/employee-profile.schema.js';
import { authenticatedPurchaseEvidenceUrl, CloudinaryEvidenceProviderError, deletePurchaseEvidenceAsset, getPurchaseEvidenceAsset, MAX_PURCHASE_EVIDENCE_MB, PURCHASE_EVIDENCE_ALLOWED_FORMATS, PURCHASE_EVIDENCE_UPLOAD_FOLDER, signPurchaseEvidenceUpload } from '../../common/utils/cloudinary.util.js';

const NEXT: Record<ScrapEvidenceStatus, ScrapEvidenceStatus[]> = {
  PENDING: ['UPLOADED', 'FAILED', 'REMOVED'], UPLOADED: ['VERIFIED', 'FAILED', 'REMOVED'],
  VERIFIED: ['FINALIZED', 'REMOVED'], FAILED: ['PENDING', 'REMOVED'], REMOVED: [], FINALIZED: [],
};
const MAX_VERIFICATION_ATTEMPTS = 8;
const VERIFICATION_LEASE_MS = 45_000;
const MAX_RECOVERY_CYCLES = 2;
const MAX_EVIDENCE_BYTES = MAX_PURCHASE_EVIDENCE_MB * 1024 * 1024;

class EvidenceContentValidationError extends Error {
  constructor(readonly reasonCode: string) { super(reasonCode); this.name = 'EvidenceContentValidationError'; }
}

class EvidenceStateChangedError extends Error {
  constructor() { super('Evidence or pickup state changed during verification.'); this.name = 'EvidenceStateChangedError'; }
}

@Injectable()
export class ScrapPhotoEvidenceService {
  constructor(
    @InjectModel(Pickup.name) private readonly pickupModel: Model<PickupDocument>,
    @InjectModel(ScrapPhotoEvidence.name) private readonly evidenceModel: Model<ScrapPhotoEvidenceDocument>,
    @InjectModel(EmployeeProfile.name) private readonly employeeModel: Model<EmployeeProfileDocument>,
    @Optional() private readonly transactionRunner?: TransactionRunner,
  ) {}

  /** Persist one identity for every physical piece before photo capture. */
  async setPieceSlots(input: { pickupId: string; lineItemId: string; employeeId: string; pieceCount: number }) {
    if (!Number.isInteger(input.pieceCount) || input.pieceCount < 0 || input.pieceCount > 100_000) {
      throw new BadRequestException('Piece quantity must be a whole number from 0 to 100000.');
    }
    if (!this.transactionRunner) throw new ServiceUnavailableException('Piece slot changes require a transaction-capable database.');
    const employee = await this.employeeModel.findOne({ userId: input.employeeId });
    if (!employee) throw new NotFoundException('Employee profile not found.');
    for (let attempt = 0; attempt < 4; attempt++) {
    try { return await this.transactionRunner.runInTransaction(async (session) => {
      const pickup = await this.pickupModel.findById(input.pickupId).session(session);
      if (!pickup) throw new NotFoundException('Pickup not found.');
      if (pickup.status !== PickupStatus.IN_PROGRESS) throw new ConflictException('Open collection editing before changing piece quantity.');
      if (String(pickup.assignment?.employeeProfileId || '') !== String(employee._id)) throw new ForbiddenException('Only the assigned employee may change piece slots.');
      const line = (pickup.purchaseDraftLines || []).find((entry) => entry.lineItemId === input.lineItemId && !entry.removedAt);
      if (!line || line.createdByEmployeeUserId !== input.employeeId) throw new NotFoundException('Active employee-owned purchase line not found.');
      let existing = [...(line.pieceIds || [])];
      const legacy = existing.length === 0 ? await this.evidenceModel.find({ pickupId: input.pickupId,
        lineItemId: input.lineItemId, employeeId: input.employeeId, status: { $in: ['VERIFIED', 'FINALIZED'] } })
        .sort({ createdAtServer: 1 }).session(session) : [];
      if (legacy.length) existing = legacy.map((photo) => photo.pieceId || photo.evidenceId);
      const pieceIds = existing.slice(0, input.pieceCount);
      while (pieceIds.length < input.pieceCount) pieceIds.push(randomUUID());
      if (line.pieceIds?.length === pieceIds.length && line.pieceIds.every((id, index) => id === pieceIds[index])) {
        return { lineItemId: input.lineItemId, pieceIds };
      }
      const removedIds = existing.slice(input.pieceCount);
      const now = new Date();
      if (removedIds.length) await this.evidenceModel.updateMany({ pickupId: input.pickupId, lineItemId: input.lineItemId,
        pieceId: { $in: removedIds }, status: { $in: ['VERIFIED', 'FINALIZED'] } }, {
        $set: { status: 'REMOVED', removedAtServer: now, cleanupStatus: 'COMPLETE' },
        $push: { lifecycleHistory: { status: 'REMOVED', at: now, actorId: input.employeeId, reasonCode: 'PIECE_QUANTITY_DECREASED' } },
        $inc: { __v: 1 },
      }, { session });
      for (const photo of legacy) {
        const pieceId = photo.pieceId || photo.evidenceId;
        if (removedIds.includes(pieceId)) {
          await this.evidenceModel.updateOne({ evidenceId: photo.evidenceId, status: { $in: ['VERIFIED', 'FINALIZED'] } }, {
            $set: { pieceId, status: 'REMOVED', removedAtServer: now, cleanupStatus: 'COMPLETE' }, $inc: { __v: 1 },
          }, { session });
        } else if (!photo.pieceId) {
          await this.evidenceModel.updateOne({ evidenceId: photo.evidenceId, status: { $in: ['VERIFIED', 'FINALIZED'] } }, {
            $set: { pieceId }, $inc: { __v: 1 },
          }, { session });
        }
      }
      const updated = await this.pickupModel.updateOne({ _id: input.pickupId, status: PickupStatus.IN_PROGRESS,
        __v: pickup.__v ?? 0, 'assignment.employeeProfileId': String(employee._id),
        purchaseDraftLines: { $elemMatch: { lineItemId: input.lineItemId, removedAt: null } } }, {
        $set: { 'purchaseDraftLines.$.pieceIds': pieceIds }, $inc: { __v: 1 },
      }, { session });
      if (!updated.modifiedCount) throw new ConflictException('Piece slots changed concurrently. Refresh and retry.');
      return { lineItemId: input.lineItemId, pieceIds };
    }); } catch (error) {
      const retryable = error instanceof ConflictException && error.message === 'Piece slots changed concurrently. Refresh and retry.' ||
        (error as { code?: number })?.code === 112;
      if (!retryable || attempt === 3) throw error;
    }
    }
    throw new ConflictException('Piece slots changed concurrently. Refresh and retry.');
  }

  async createPending(input: { pickupId: string; lineItemId: string; productId: string; employeeId: string; idempotencyKey: string; replacesEvidenceId?: string; pieceId?: string }) {
    const key = input.idempotencyKey.trim();
    if (!key || key.length > 160) throw new ConflictException('A valid evidence idempotency key is required.');
    const pickup = await this.pickupModel.findById(input.pickupId);
    if (!pickup) throw new NotFoundException('Pickup not found.');
    if (pickup.status !== PickupStatus.IN_PROGRESS) throw new ConflictException('Evidence cannot be created outside active collection; terminal pickup evidence is immutable.');
    const draft = (pickup.purchaseDraftLines || []).find((candidate) => candidate.lineItemId === input.lineItemId && !candidate.removedAt);
    if (!draft) throw new NotFoundException('Active server-owned purchase line item not found.');
    if (!(draft as any).isCustom && String(draft.productId) !== input.productId) {
      throw new NotFoundException('Active server-owned purchase line item not found.');
    }
    if ((draft.pieceIds?.length || 0) > 0 && (!input.pieceId || !draft.pieceIds?.includes(input.pieceId))) {
      throw new ConflictException('Select an active server-owned piece slot before capturing its photo.');
    }
    if (!(draft.pieceIds?.length || 0) && input.pieceId) throw new ConflictException('This purchase line has no active piece slots.');
    const employee = await this.employeeModel.findOne({ userId: input.employeeId });
    if (!employee || String(pickup.assignment?.employeeProfileId || '') !== String(employee._id) || draft.createdByEmployeeUserId !== input.employeeId) {
      throw new ForbiddenException('Only the employee assigned to this pickup may upload evidence.');
    }
    try {
      assertScrapEvidenceOwnership({ pickupId: String(pickup._id), assignedEmployeeId: input.employeeId,
        lineItemId: draft.lineItemId, productId: (draft as any).isCustom ? '' : String(draft.productId), pickupStatus: pickup.status,
        finalized: ['COMPLETED', 'CANCELLED', 'FAILED'].includes(pickup.status) },
      { pickupId: input.pickupId, lineItemId: input.lineItemId, productId: input.productId, employeeId: input.employeeId }, 'CREATE');
    } catch (error) { throw new ForbiddenException(error instanceof Error ? error.message : 'Evidence access denied.'); }
    const existingRequest = await this.evidenceModel.findOne({ pickupId: input.pickupId, lineItemId: input.lineItemId, idempotencyKey: key });
    if (existingRequest) {
      if (String(existingRequest.employeeId) !== input.employeeId || (!(draft as any).isCustom && String(existingRequest.productId) !== input.productId) ||
        (existingRequest.replacesEvidenceId || undefined) !== input.replacesEvidenceId ||
        (existingRequest.pieceId || undefined) !== input.pieceId) {
        throw new ConflictException('Evidence idempotency key is already used for another photo operation.');
      }
      return existingRequest;
    }
    if (input.replacesEvidenceId) {
      const priorPhoto = await this.evidenceModel.findOne({ evidenceId: input.replacesEvidenceId,
        pickupId: input.pickupId, lineItemId: input.lineItemId, ...(!(draft as any).isCustom ? { productId: input.productId } : {}),
        employeeId: input.employeeId, status: { $in: ['VERIFIED', 'FINALIZED'] },
        ...(input.pieceId ? { pieceId: input.pieceId } : {}) });
      if (!priorPhoto) throw new ConflictException('The photo selected for replacement is no longer an active verified photo. Refresh the line.');
    }
    try {
      const pending = new this.evidenceModel({
        pickupId: String(pickup._id), lineItemId: draft.lineItemId, productId: (draft as any).isCustom ? null : String(draft.productId),
        employeeId: input.employeeId, mediaSource: 'EMPLOYEE_CAMERA', idempotencyKey: key, status: 'PENDING',
        ...(input.replacesEvidenceId ? { replacesEvidenceId: input.replacesEvidenceId } : {}),
        ...(input.pieceId ? { pieceId: input.pieceId } : {}),
        lifecycleHistory: [{ status: 'PENDING', at: new Date(), actorId: input.employeeId }],
      });
      return await pending.save();
    } catch (error) {
      if ((error as { code?: number })?.code !== 11000) throw error;
      const prior = await this.evidenceModel.findOne({ pickupId: String(pickup._id), lineItemId: draft.lineItemId, idempotencyKey: key });
      if (!prior || String(prior.employeeId) !== input.employeeId || String(prior.productId) !== input.productId ||
        (prior.replacesEvidenceId || undefined) !== input.replacesEvidenceId ||
        (prior.pieceId || undefined) !== input.pieceId) {
        throw new ConflictException('Evidence idempotency key is already used for another line item.');
      }
      return prior;
    }
  }

  async authorizeUpload(input: { pickupId: string; lineItemId: string; productId: string; employeeId: string; idempotencyKey: string; replacesEvidenceId?: string; pieceId?: string }) {
    const pickup = await this.pickupModel.findById(input.pickupId);
    if (!pickup) throw new NotFoundException('Pickup not found.');
    if (pickup.status !== 'IN_PROGRESS') throw new ConflictException('Evidence uploads are allowed only during active pickup collection.');
    const employee = await this.employeeModel.findOne({ userId: input.employeeId });
    if (!employee || String(pickup.assignment?.employeeProfileId || '') !== String(employee._id)) {
      throw new ForbiddenException('Only the employee assigned to this pickup and purchase line may request evidence upload.');
    }
    const key = input.idempotencyKey.trim();
    if (!key || key.length > 160) throw new ConflictException('A valid evidence idempotency key is required.');
    const prior = await this.evidenceModel.findOne({ pickupId: input.pickupId, lineItemId: input.lineItemId, idempotencyKey: key });
    const draft = (pickup.purchaseDraftLines || []).find((line) => line.lineItemId === input.lineItemId && !line.removedAt);
    if (!draft) throw new NotFoundException('Active server-owned purchase line item not found.');
    if (prior && !(draft as any).isCustom && String(prior.productId) !== input.productId) throw new ConflictException('Evidence idempotency key is already bound to another product.');
    if (!(draft as any).isCustom && String(draft.productId) !== input.productId) {
      throw new NotFoundException('Active server-owned purchase line item not found.');
    }
    if (draft.createdByEmployeeUserId !== input.employeeId) throw new ForbiddenException('Purchase line belongs to a different assigned employee.');
    const evidence = await this.createPending(input);
    if (evidence.status !== 'PENDING') throw new ConflictException(`Evidence upload cannot be authorized from ${evidence.status}.`);
    // Fence against a line removal, reassignment, or pickup transition racing the evidence lookup.
    // Scoped to the pickup's editable state, assigned employee, and active unremoved purchase line
    // so concurrent authorizations on separate lines do not invalidate each other via __v.
    const fenceQuery: QueryFilter<Pickup> = {
      _id: pickup._id,
      status: PickupStatus.IN_PROGRESS,
      'assignment.employeeProfileId': String(employee._id),
      purchaseDraftLines: { $elemMatch: (draft as any).isCustom
        ? { lineItemId: input.lineItemId, createdByEmployeeUserId: input.employeeId, removedAt: null }
        : { lineItemId: input.lineItemId, productId: input.productId, createdByEmployeeUserId: input.employeeId, removedAt: null } },
    };
    const fence = await this.pickupModel.updateOne(fenceQuery, { $set: { updatedAt: new Date() } });
    if (!fence.matchedCount) throw new ConflictException('Pickup or purchase line changed while upload authorization was being prepared. Refresh and retry.');
    const now = new Date();
    const publicId = `${PURCHASE_EVIDENCE_UPLOAD_FOLDER}/${input.pickupId}/${input.lineItemId}/${evidence.evidenceId}`;
    if (evidence.uploadAuthorizationExpiresAt && evidence.uploadAuthorizationExpiresAt.getTime() > now.getTime() &&
      evidence.cloudinaryUploadTimestamp && evidence.cloudinaryAssetId === publicId) {
      const signed = signPurchaseEvidenceUpload({ ...input, evidenceId: evidence.evidenceId, assetId: publicId,
        uploadTimestamp: evidence.cloudinaryUploadTimestamp });
      if (!signed) throw new ServiceUnavailableException('Cloudinary evidence storage is not configured.');
      return signed;
    }
    if ((evidence.uploadAuthorizationAttempts || 0) >= 3) throw new ConflictException('Upload authorization retry limit reached for this evidence record.');
    const candidate = signPurchaseEvidenceUpload({ ...input, evidenceId: evidence.evidenceId, assetId: publicId });
    if (!candidate) throw new ServiceUnavailableException('Cloudinary evidence storage is not configured.');
    const authorized = await this.evidenceModel.findOneAndUpdate({
      evidenceId: evidence.evidenceId, status: 'PENDING', uploadAuthorizationAttempts: { $lt: 3 },
      $or: [{ uploadAuthorizationExpiresAt: null }, { uploadAuthorizationExpiresAt: { $lte: now } }, { uploadAuthorizationExpiresAt: { $exists: false } }],
    }, { $set: { cloudinaryAssetId: publicId, cloudinaryUploadTimestamp: candidate.timestamp,
      uploadAuthorizationIssuedAt: now, uploadAuthorizationExpiresAt: candidate.authorizationExpiresAt },
    $inc: { uploadAuthorizationAttempts: 1, __v: 1 } }, { new: true });
    const resolved = authorized || await this.evidenceModel.findOne({ evidenceId: evidence.evidenceId });
    if (!resolved || resolved.status !== 'PENDING' || !resolved.cloudinaryAssetId || !resolved.cloudinaryUploadTimestamp ||
      !resolved.uploadAuthorizationExpiresAt || resolved.uploadAuthorizationExpiresAt.getTime() <= Date.now()) {
      throw new ConflictException('Upload authorization changed concurrently or expired. Retry with the same idempotency key.');
    }
    const signed = signPurchaseEvidenceUpload({ ...input, evidenceId: resolved.evidenceId, assetId: resolved.cloudinaryAssetId,
      uploadTimestamp: resolved.cloudinaryUploadTimestamp });
    if (!signed) throw new ServiceUnavailableException('Cloudinary evidence storage is not configured.');
    return signed;
  }

  /** A client callback only asks the server to inspect Cloudinary; no client metadata is accepted. */
  async completeUpload(input: { pickupId: string; lineItemId: string; evidenceId: string; employeeId: string }) {
    const pickup = await this.pickupModel.findById(input.pickupId);
    if (!pickup) throw new NotFoundException('Pickup not found.');
    if (pickup.status !== PickupStatus.IN_PROGRESS) throw new ConflictException('Evidence can only be verified during active pickup collection.');
    const employee = await this.employeeModel.findOne({ userId: input.employeeId });
    if (!employee || String(pickup.assignment?.employeeProfileId || '') !== String(employee._id)) throw new ForbiddenException('Only the assigned employee may complete this evidence upload.');
    const draft = (pickup.purchaseDraftLines || []).find((line) => line.lineItemId === input.lineItemId && !line.removedAt);
    if (!draft || draft.createdByEmployeeUserId !== input.employeeId) throw new ConflictException('The active employee-owned purchase line no longer exists.');
    const evidence = await this.evidenceModel.findOne({ evidenceId: input.evidenceId, pickupId: input.pickupId,
      lineItemId: input.lineItemId, productId: (draft as any).isCustom ? null : String(draft.productId), employeeId: input.employeeId });
    if (!evidence) throw new NotFoundException('Server-owned evidence record not found.');
    if (evidence.status === 'VERIFIED' || evidence.status === 'FINALIZED') {
      return { evidenceId: evidence.evidenceId, status: evidence.status, bytes: evidence.cloudinaryBytes,
        format: evidence.cloudinaryFormat, width: evidence.cloudinaryWidth, height: evidence.cloudinaryHeight,
        uploadedAt: evidence.uploadedAtServer, verifiedAt: evidence.verifiedAtServer };
    }
    if (evidence.status === 'REMOVED' || evidence.status === 'FAILED') throw new ConflictException(`Evidence cannot be verified from ${evidence.status}. Use the controlled recovery action for a failed upload.`);
    if (!evidence.cloudinaryAssetId || !evidence.cloudinaryUploadTimestamp || !evidence.uploadAuthorizationIssuedAt || !evidence.uploadAuthorizationExpiresAt) {
      throw new ConflictException('No active server-issued upload authorization exists for this evidence.');
    }
    const now = new Date();
    if ((evidence.verificationAttempts || 0) >= MAX_VERIFICATION_ATTEMPTS) throw new ConflictException('Verification retry limit reached. Use the controlled recovery action.');
    const claimId = randomUUID();
    const claimed = await this.evidenceModel.findOneAndUpdate({
      evidenceId: evidence.evidenceId, pickupId: input.pickupId, lineItemId: input.lineItemId,
      productId: (draft as any).isCustom ? null : String(draft.productId), employeeId: input.employeeId, status: { $in: ['PENDING', 'UPLOADED'] },
      verificationAttempts: { $lt: MAX_VERIFICATION_ATTEMPTS },
      $or: [{ verificationLeaseExpiresAt: null }, { verificationLeaseExpiresAt: { $lte: now } }, { verificationLeaseExpiresAt: { $exists: false } }],
    }, { $set: { verificationLeaseId: claimId, verificationLeaseExpiresAt: new Date(now.getTime() + VERIFICATION_LEASE_MS), lastVerificationAttemptAt: now },
      $inc: { verificationAttempts: 1, __v: 1 } }, { new: true });
    if (!claimed) {
      const current = await this.evidenceModel.findOne({ evidenceId: evidence.evidenceId });
      if (current?.status === 'VERIFIED' || current?.status === 'FINALIZED') return { evidenceId: current.evidenceId, status: current.status,
        bytes: current.cloudinaryBytes, format: current.cloudinaryFormat, width: current.cloudinaryWidth, height: current.cloudinaryHeight,
        uploadedAt: current.uploadedAtServer, verifiedAt: current.verifiedAtServer };
      if (current?.verificationLeaseExpiresAt && current.verificationLeaseExpiresAt.getTime() > Date.now()) return { evidenceId: current.evidenceId, status: 'VERIFYING', retryAfterSeconds: 2 };
      throw new ConflictException('Evidence changed while verification was being claimed. Retry safely.');
    }

    let asset;
    try { asset = await getPurchaseEvidenceAsset(claimed.cloudinaryAssetId!); }
    catch (error) {
      await this.releaseVerificationLease(claimed.evidenceId, claimId);
      if (error instanceof CloudinaryEvidenceProviderError) throw new ServiceUnavailableException(error.message);
      throw new ServiceUnavailableException('Cloudinary evidence verification is temporarily unavailable.');
    }
    if (!asset) {
      if (claimed.uploadAuthorizationExpiresAt!.getTime() > Date.now()) {
        await this.releaseVerificationLease(claimed.evidenceId, claimId);
        return { evidenceId: claimed.evidenceId, status: 'PENDING', retryAfterSeconds: 3 };
      }
      return this.failVerification(claimed, claimId, 'UPLOAD_NOT_FOUND_AFTER_AUTHORIZATION_EXPIRED', false);
    }

    const invalidReason = this.validateCloudinaryAsset(claimed, asset);
    if (invalidReason) return this.failVerification(claimed, claimId, invalidReason, true);
    const media = await this.fetchEvidenceContent(claimed.cloudinaryAssetId!, asset.version, asset.format).catch(async (error: unknown) => {
      if (error instanceof EvidenceContentValidationError) return { invalid: error.message } as const;
      await this.releaseVerificationLease(claimed.evidenceId, claimId);
      throw new ServiceUnavailableException('Cloudinary private media could not be verified temporarily.');
    });
    if ('invalid' in media) return this.failVerification(claimed, claimId, media.invalid, true);
    if (media.bytes.length !== asset.bytes) return this.failVerification(claimed, claimId, 'IMAGE_SIZE_METADATA_MISMATCH', true);
    if (!await hasValidImageContent(media.bytes, asset.format, asset.width, asset.height, MAX_EVIDENCE_BYTES)) return this.failVerification(claimed, claimId, 'IMAGE_CONTENT_INVALID_OR_TRUNCATED', true);

    const verifiedAt = new Date();
    if (!this.transactionRunner) throw new ServiceUnavailableException('Evidence verification requires a transaction-capable database.');
    let verified: ScrapPhotoEvidenceDocument | null;
    try {
      verified = await this.transactionRunner.runInTransaction(async (session) => {
        // The pickup fence and evidence transition commit together. Concurrent line removal or pickup
        // lifecycle changes then either precede this transaction or force it to abort.
        const currentPickup = await this.pickupModel.findById(input.pickupId).session(session);
        const currentLine = currentPickup?.purchaseDraftLines?.find((line) => line.lineItemId === input.lineItemId && !line.removedAt);
        if (!currentPickup || currentPickup.status !== PickupStatus.IN_PROGRESS || String(currentPickup.assignment?.employeeProfileId || '') !== String(employee._id) ||
          !currentLine || currentLine.createdByEmployeeUserId !== input.employeeId || (!(currentLine as any).isCustom && String(currentLine.productId) !== String(draft.productId)) ||
          (claimed.pieceId && !currentLine.pieceIds?.includes(claimed.pieceId))) {
          throw new EvidenceStateChangedError();
        }
        if (claimed.pieceId) {
          const occupied = await this.evidenceModel.findOne({ pickupId: input.pickupId, lineItemId: input.lineItemId,
            pieceId: claimed.pieceId, status: { $in: ['VERIFIED', 'FINALIZED'] } }).session(session);
          if (occupied && occupied.evidenceId !== claimed.replacesEvidenceId) throw new EvidenceStateChangedError();
        }
        const pickupFence = await this.pickupModel.updateOne({ _id: currentPickup._id, status: PickupStatus.IN_PROGRESS, __v: currentPickup.__v ?? 0,
          'assignment.employeeProfileId': String(employee._id), purchaseDraftLines: { $elemMatch: (draft as any).isCustom
            ? { lineItemId: input.lineItemId, createdByEmployeeUserId: input.employeeId, removedAt: null }
            : { lineItemId: input.lineItemId, productId: String(draft.productId), createdByEmployeeUserId: input.employeeId, removedAt: null } } }, { $inc: { __v: 1 } }, { session });
        if (!pickupFence.matchedCount) throw new EvidenceStateChangedError();
        const result = await this.evidenceModel.findOneAndUpdate({ evidenceId: claimed.evidenceId, status: { $in: ['PENDING', 'UPLOADED'] }, verificationLeaseId: claimId,
          cloudinaryAssetId: claimed.cloudinaryAssetId }, { $set: { status: 'VERIFIED', cloudinaryProviderAssetId: asset.assetId,
      cloudinaryVersion: asset.version, cloudinaryFormat: asset.format, cloudinaryBytes: asset.bytes, cloudinaryWidth: asset.width,
      cloudinaryHeight: asset.height, cloudinaryResourceType: asset.resourceType, cloudinaryDeliveryType: asset.deliveryType, uploadedAtServer: new Date(asset.createdAt),
      verifiedAtServer: verifiedAt, cleanupStatus: 'NOT_REQUIRED' }, $unset: { verificationLeaseId: 1, verificationLeaseExpiresAt: 1 },
      $push: { lifecycleHistory: { $each: [
        { status: 'UPLOADED', at: new Date(asset.createdAt), actorId: 'CLOUDINARY_ADMIN_API' },
        { status: 'VERIFIED', at: verifiedAt, actorId: 'SERVER_VERIFIER' },
       ] } }, $inc: { __v: 1 } }, { new: true, session });
        if (!result) throw new EvidenceStateChangedError();
        if (result.replacesEvidenceId) {
          const replacedAt = new Date();
          const previous = await this.evidenceModel.findOneAndUpdate({ evidenceId: result.replacesEvidenceId,
            pickupId: input.pickupId, lineItemId: input.lineItemId, productId: (draft as any).isCustom ? null : String(draft.productId),
            employeeId: input.employeeId, status: { $in: ['VERIFIED', 'FINALIZED'] },
            ...(result.pieceId ? { pieceId: result.pieceId } : {}) }, {
            $set: { status: 'REMOVED', removedAtServer: replacedAt, cleanupStatus: 'COMPLETE' },
            $push: { lifecycleHistory: { status: 'REMOVED', at: replacedAt, actorId: input.employeeId, reasonCode: 'VERIFIED_REPLACEMENT' } },
            $inc: { __v: 1 },
          }, { new: true, session });
          if (!previous) throw new EvidenceStateChangedError();
        }
        return result;
      });
    } catch (error) {
      const latest = await this.evidenceModel.findOne({ evidenceId: claimed.evidenceId });
      if (latest?.status === 'VERIFIED' || latest?.status === 'FINALIZED') return { evidenceId: latest.evidenceId, status: latest.status,
        bytes: latest.cloudinaryBytes, format: latest.cloudinaryFormat, width: latest.cloudinaryWidth, height: latest.cloudinaryHeight,
        uploadedAt: latest.uploadedAtServer, verifiedAt: latest.verifiedAtServer };
      if (latest?.status === 'REMOVED') { await this.cleanupEvidenceAsset(latest); throw new ConflictException('Evidence changed during verification; the stale result was not applied.'); }
      if (error instanceof EvidenceStateChangedError) return this.failVerification(claimed, claimId, 'PICKUP_OR_LINE_CHANGED_DURING_VERIFICATION', true);
      await this.releaseVerificationLease(claimed.evidenceId, claimId);
      throw error;
    }
    return { evidenceId: verified.evidenceId, status: verified.status, bytes: verified.cloudinaryBytes, format: verified.cloudinaryFormat,
      width: verified.cloudinaryWidth, height: verified.cloudinaryHeight, uploadedAt: verified.uploadedAtServer, verifiedAt: verified.verifiedAtServer };
  }

  async recoverUploadAuthorization(input: { pickupId: string; lineItemId: string; evidenceId: string; employeeId: string }) {
    const pickup = await this.pickupModel.findById(input.pickupId);
    if (!pickup) throw new NotFoundException('Pickup not found.');
    if (pickup.status !== PickupStatus.IN_PROGRESS) throw new ConflictException('Evidence recovery is allowed only during active pickup collection.');
    const employee = await this.employeeModel.findOne({ userId: input.employeeId });
    if (!employee || String(pickup.assignment?.employeeProfileId || '') !== String(employee._id)) throw new ForbiddenException('Only the assigned employee may recover this upload.');
    const line = (pickup.purchaseDraftLines || []).find((row) => row.lineItemId === input.lineItemId && !row.removedAt);
    if (!line || line.createdByEmployeeUserId !== input.employeeId) throw new ConflictException('The active employee-owned purchase line no longer exists.');
    const original = await this.evidenceModel.findOne({ evidenceId: input.evidenceId, pickupId: input.pickupId, lineItemId: input.lineItemId,
      productId: String(line.productId), employeeId: input.employeeId });
    if (!original) throw new NotFoundException('Server-owned evidence record not found.');
    const existingSuccessor = await this.evidenceModel.findOne({ supersedesEvidenceId: original.evidenceId });
    if (existingSuccessor) return this.authorizeUpload({ pickupId: input.pickupId, lineItemId: input.lineItemId, productId: String(line.productId),
      employeeId: input.employeeId, idempotencyKey: existingSuccessor.idempotencyKey,
      replacesEvidenceId: existingSuccessor.replacesEvidenceId, pieceId: existingSuccessor.pieceId });
    const authorizationExhausted = (original.uploadAuthorizationAttempts || 0) >= 3 && original.uploadAuthorizationExpiresAt && original.uploadAuthorizationExpiresAt.getTime() <= Date.now();
    const verificationExhausted = (original.verificationAttempts || 0) >= MAX_VERIFICATION_ATTEMPTS &&
      (!original.verificationLeaseExpiresAt || original.verificationLeaseExpiresAt.getTime() <= Date.now());
    if (original.status !== 'FAILED' && !(original.status === 'PENDING' && (authorizationExhausted || verificationExhausted))) {
      throw new ConflictException('Recovery is available only after a failed or exhausted, expired upload attempt.');
    }
    if ((original.recoveryCount || 0) >= MAX_RECOVERY_CYCLES) throw new ConflictException('Evidence recovery limit reached for this purchase line.');
    if (original.status === 'PENDING') {
      const failedAt = new Date();
      const exhausted = await this.evidenceModel.findOneAndUpdate({ evidenceId: original.evidenceId, status: 'PENDING',
        verificationLeaseExpiresAt: verificationExhausted ? { $lte: new Date() } : original.verificationLeaseExpiresAt,
        uploadAuthorizationExpiresAt: authorizationExhausted ? { $lte: new Date() } : original.uploadAuthorizationExpiresAt }, {
        $set: { status: 'FAILED', lastVerificationFailureCode: 'RETRY_LIMIT_EXHAUSTED' }, $unset: { verificationLeaseId: 1, verificationLeaseExpiresAt: 1 },
        $push: { lifecycleHistory: { status: 'FAILED', at: failedAt, actorId: input.employeeId, reasonCode: 'RETRY_LIMIT_EXHAUSTED' } }, $inc: { __v: 1 },
      }, { new: true });
      if (!exhausted) throw new ConflictException('Evidence changed while recovery was being prepared.');
    }
    const recoveryKey = `recovery-${original.evidenceId}`;
    const recovered = new this.evidenceModel({ pickupId: input.pickupId, lineItemId: input.lineItemId, productId: String(line.productId),
      employeeId: input.employeeId, mediaSource: 'EMPLOYEE_CAMERA', idempotencyKey: recoveryKey, status: 'PENDING',
      supersedesEvidenceId: original.evidenceId, replacesEvidenceId: original.replacesEvidenceId,
      pieceId: original.pieceId,
      recoveryCount: (original.recoveryCount || 0) + 1,
      lifecycleHistory: [{ status: 'PENDING', at: new Date(), actorId: input.employeeId, reasonCode: 'CONTROLLED_RECOVERY' }] });
    let saved;
    try { saved = await recovered.save(); }
    catch (error) {
      if ((error as { code?: number })?.code !== 11000) throw error;
      saved = await this.evidenceModel.findOne({ supersedesEvidenceId: original.evidenceId });
      if (!saved) throw new ConflictException('A concurrent evidence recovery could not be resolved safely.');
    }
    return this.authorizeUpload({ pickupId: input.pickupId, lineItemId: input.lineItemId, productId: String(line.productId),
      employeeId: input.employeeId, idempotencyKey: saved.idempotencyKey, replacesEvidenceId: saved.replacesEvidenceId,
      pieceId: saved.pieceId });
  }

  async removeEvidence(input: { pickupId: string; lineItemId: string; evidenceId: string; employeeId: string }) {
    const pickup = await this.pickupModel.findById(input.pickupId);
    if (!pickup) throw new NotFoundException('Pickup not found.');
    if (pickup.status !== PickupStatus.IN_PROGRESS) throw new ConflictException('Evidence may be removed only during active pickup collection.');
    const employee = await this.employeeModel.findOne({ userId: input.employeeId });
    if (!employee || String(pickup.assignment?.employeeProfileId || '') !== String(employee._id)) throw new ForbiddenException('Only the assigned employee may remove this evidence.');
    const line = (pickup.purchaseDraftLines || []).find((candidate) => candidate.lineItemId === input.lineItemId);
    if (!line || line.removedAt || line.createdByEmployeeUserId !== input.employeeId) throw new ForbiddenException('Evidence line ownership does not match this employee.');
    const active = await this.evidenceModel.findOne({ evidenceId: input.evidenceId, pickupId: input.pickupId,
      lineItemId: input.lineItemId, productId: String(line.productId), employeeId: input.employeeId,
      status: { $in: ['PENDING', 'UPLOADED', 'VERIFIED', 'FAILED', 'FINALIZED'] } });
    if (!active) throw new ConflictException('This photo is no longer active. Refresh the line.');
    const originalStatus = active.status;
    const removedAt = new Date();
    const removed = await this.evidenceModel.findOneAndUpdate({ evidenceId: input.evidenceId, pickupId: input.pickupId, lineItemId: input.lineItemId,
      productId: String(line.productId), employeeId: input.employeeId, status: originalStatus }, {
      $set: { status: 'REMOVED', removedAtServer: removedAt, cleanupStatus: originalStatus === 'FINALIZED' ? 'COMPLETE' : 'PENDING' },
      $unset: { verificationLeaseId: 1, verificationLeaseExpiresAt: 1 },
      $push: { lifecycleHistory: { status: 'REMOVED', at: removedAt, actorId: input.employeeId, reasonCode: 'EMPLOYEE_REMOVED' } }, $inc: { __v: 1 },
    }, { new: true });
    if (!removed) throw new ConflictException('Photo state changed while removing it. Refresh the line.');
    if (originalStatus !== 'FINALIZED') await this.cleanupEvidenceAsset(removed);
    const latest = await this.evidenceModel.findOne({ evidenceId: removed.evidenceId });
    return { evidenceId: removed.evidenceId, status: 'REMOVED', cleanupStatus: latest?.cleanupStatus || 'PENDING' };
  }

  /** Returns only lifecycle state for the assigned employee's exact line; never expose provider asset IDs or URLs. */
  async listLineEvidence(input: { pickupId: string; lineItemId: string; employeeId: string }) {
    const pickup = await this.pickupModel.findById(input.pickupId);
    if (!pickup) throw new NotFoundException('Pickup not found.');
    const employee = await this.employeeModel.findOne({ userId: input.employeeId });
    if (!employee || String(pickup.assignment?.employeeProfileId || '') !== String(employee._id)) {
      throw new ForbiddenException('Only the assigned employee may inspect evidence for this pickup.');
    }
    const line = (pickup.purchaseDraftLines || []).find((candidate) => candidate.lineItemId === input.lineItemId);
    if (!line || line.createdByEmployeeUserId !== input.employeeId) throw new ForbiddenException('Evidence line ownership does not match this employee.');
    const evidence = await this.evidenceModel.find({ pickupId: input.pickupId, lineItemId: input.lineItemId,
      productId: String(line.productId), employeeId: input.employeeId, mediaSource: 'EMPLOYEE_CAMERA' }).sort({ createdAtServer: 1 }).lean();
    return evidence.map((entry) => ({ evidenceId: entry.evidenceId, status: entry.status, createdAt: entry.createdAtServer,
      uploadedAt: entry.uploadedAtServer ?? null, verifiedAt: entry.verifiedAtServer ?? null, finalizedAt: entry.finalizedAtServer ?? null,
      removedAt: entry.removedAtServer ?? null, supersedesEvidenceId: entry.supersedesEvidenceId ?? null,
      replacesEvidenceId: entry.replacesEvidenceId ?? null, pieceId: entry.pieceId ?? null,
      cleanupStatus: entry.cleanupStatus, failureCode: entry.lastVerificationFailureCode ?? null }));
  }

  /** Bounded maintenance hook: only expired, unverified server-owned assets are eligible for deletion. */
  @Cron(CronExpression.EVERY_HOUR)
  async cleanupExpiredEvidenceAssets(limit = 50) {
    const boundedLimit = Math.max(1, Math.min(Math.floor(limit), 100));
    const cutoff = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const stale = await this.evidenceModel.find({ status: { $in: ['PENDING', 'FAILED', 'REMOVED'] }, cleanupStatus: { $ne: 'COMPLETE' },
      uploadAuthorizationExpiresAt: { $lte: cutoff }, $or: [{ verificationLeaseExpiresAt: null }, { verificationLeaseExpiresAt: { $lte: new Date() } }, { verificationLeaseExpiresAt: { $exists: false } }] }).limit(boundedLimit);
    let cleaned = 0;
    for (const evidence of stale) {
      const current = await this.evidenceModel.findOneAndUpdate({ evidenceId: evidence.evidenceId, status: { $in: ['PENDING', 'FAILED', 'REMOVED'] },
        cleanupStatus: { $ne: 'COMPLETE' }, $or: [{ verificationLeaseExpiresAt: null }, { verificationLeaseExpiresAt: { $lte: new Date() } }, { verificationLeaseExpiresAt: { $exists: false } }] },
      { $set: { verificationLeaseId: `cleanup-${randomUUID()}`, verificationLeaseExpiresAt: new Date(Date.now() + VERIFICATION_LEASE_MS), cleanupStatus: 'PENDING' }, $inc: { __v: 1 } }, { new: true });
      if (!current) continue;
      if (!current.cloudinaryAssetId) {
        const failedAt = new Date();
        await this.evidenceModel.updateOne({ evidenceId: current.evidenceId, status: 'PENDING', verificationLeaseId: current.verificationLeaseId }, {
          $set: { status: 'FAILED', cleanupStatus: 'NOT_REQUIRED', lastVerificationFailureCode: 'UPLOAD_AUTHORIZATION_EXPIRED' },
          $unset: { verificationLeaseId: 1, verificationLeaseExpiresAt: 1 },
          $push: { lifecycleHistory: { status: 'FAILED', at: failedAt, actorId: 'EVIDENCE_CLEANUP', reasonCode: 'UPLOAD_AUTHORIZATION_EXPIRED' } }, $inc: { __v: 1 },
        });
      } else {
        const failedAt = new Date();
        const failed = await this.evidenceModel.findOneAndUpdate({ evidenceId: current.evidenceId, status: 'PENDING', verificationLeaseId: current.verificationLeaseId }, {
          $set: { status: 'FAILED', lastVerificationFailureCode: 'UPLOAD_ABANDONED' },
          $unset: { verificationLeaseId: 1, verificationLeaseExpiresAt: 1 },
          $push: { lifecycleHistory: { status: 'FAILED', at: failedAt, actorId: 'EVIDENCE_CLEANUP', reasonCode: 'UPLOAD_ABANDONED' } }, $inc: { __v: 1 },
        }, { new: true });
        if (failed) await this.cleanupEvidenceAsset(failed);
      }
      cleaned++;
    }
    return { scanned: stale.length, cleaned };
  }

  private validateCloudinaryAsset(evidence: ScrapPhotoEvidenceDocument, asset: Awaited<ReturnType<typeof getPurchaseEvidenceAsset>>) {
    if (!asset) return 'CLOUDINARY_ASSET_NOT_FOUND';
    if (!asset.assetId || asset.publicId !== evidence.cloudinaryAssetId) return 'CLOUDINARY_ASSET_IDENTITY_MISMATCH';
    if (asset.resourceType !== 'image') return 'CLOUDINARY_RESOURCE_TYPE_MISMATCH';
    if (asset.deliveryType !== 'authenticated') return 'CLOUDINARY_DELIVERY_TYPE_MISMATCH';
    if (!PURCHASE_EVIDENCE_ALLOWED_FORMATS.split(',').includes(asset.format)) return 'UNSUPPORTED_IMAGE_FORMAT';
    if (!Number.isSafeInteger(asset.bytes) || asset.bytes < 1 || asset.bytes > MAX_EVIDENCE_BYTES) return 'IMAGE_SIZE_OUT_OF_RANGE';
    if (!Number.isSafeInteger(asset.width) || asset.width < 1 || asset.width > MAX_EVIDENCE_IMAGE_DIMENSION ||
      !Number.isSafeInteger(asset.height) || asset.height < 1 || asset.height > MAX_EVIDENCE_IMAGE_DIMENSION ||
      asset.width * asset.height > MAX_EVIDENCE_IMAGE_PIXELS || !Number.isSafeInteger(asset.version) || asset.version < 1) return 'INVALID_IMAGE_DIMENSIONS_OR_VERSION';
    const createdAt = Date.parse(asset.createdAt);
    const issuedAt = evidence.uploadAuthorizationIssuedAt?.getTime();
    const expiresAt = evidence.uploadAuthorizationExpiresAt?.getTime();
    const signedTimestamp = evidence.cloudinaryUploadTimestamp;
    if (!Number.isFinite(createdAt) || !issuedAt || !expiresAt || !signedTimestamp ||
      createdAt < issuedAt - 60_000 || createdAt > expiresAt + 60_000 || createdAt < signedTimestamp * 1000 || createdAt > (signedTimestamp + 3600) * 1000) {
      return 'PROVIDER_UPLOAD_TIME_OUTSIDE_AUTHORIZATION';
    }
    if (evidence.cloudinaryProviderAssetId && evidence.cloudinaryProviderAssetId !== asset.assetId) return 'CLOUDINARY_PROVIDER_ASSET_ID_CHANGED';
    return null;
  }

  private async fetchEvidenceContent(assetId: string, version: number, format: string) {
    const url = authenticatedPurchaseEvidenceUrl({ assetId, version, format });
    if (!url) throw new CloudinaryEvidenceProviderError('Authenticated evidence delivery is not configured.', true);
    let response: Response;
    try { response = await fetch(url, { signal: AbortSignal.timeout(10000) }); }
    catch { throw new CloudinaryEvidenceProviderError('Cloudinary private delivery is temporarily unavailable.', true); }
    const contentType = (response.headers.get('content-type') || '').split(';', 1)[0].trim().toLowerCase();
    const expectedType: Record<string, string> = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', heic: 'image/heic', heif: 'image/heif' };
    const declared = response.headers.get('content-length');
    const declaredBytes = declared === null ? undefined : Number(declared);
    if (!response.ok) {
      await response.body?.cancel();
      throw new CloudinaryEvidenceProviderError(`Cloudinary private delivery returned HTTP ${response.status}.`, true);
    }
    if (expectedType[format] !== contentType || (declaredBytes !== undefined && (!Number.isSafeInteger(declaredBytes) || declaredBytes > MAX_EVIDENCE_BYTES)) || !response.body) {
      await response.body?.cancel();
      throw new EvidenceContentValidationError('UNSUPPORTED_OR_UNAVAILABLE_MEDIA');
    }
    const reader = response.body.getReader(); const chunks: Uint8Array[] = []; let size = 0;
    try {
      while (true) {
        const { done, value } = await reader.read(); if (done) break;
        size += value.byteLength;
        if (size > MAX_EVIDENCE_BYTES) { await reader.cancel(); throw new EvidenceContentValidationError('IMAGE_SIZE_OUT_OF_RANGE'); }
        chunks.push(value);
      }
    } catch (error) { await reader.cancel().catch(() => undefined); throw error; }
    return { bytes: Buffer.concat(chunks.map((chunk) => Buffer.from(chunk)), size), contentType };
  }

  private async releaseVerificationLease(evidenceId: string, leaseId: string) {
    await this.evidenceModel.updateOne({ evidenceId, verificationLeaseId: leaseId, status: { $in: ['PENDING', 'UPLOADED'] } },
      { $unset: { verificationLeaseId: 1, verificationLeaseExpiresAt: 1 }, $inc: { __v: 1 } });
  }

  private async failVerification(evidence: ScrapPhotoEvidenceDocument, leaseId: string, reasonCode: string, cleanup: boolean) {
    const now = new Date();
    const failed = await this.evidenceModel.findOneAndUpdate({ evidenceId: evidence.evidenceId, status: { $in: ['PENDING', 'UPLOADED'] }, verificationLeaseId: leaseId }, {
      $set: { status: 'FAILED', lastVerificationFailureCode: reasonCode, cleanupStatus: cleanup ? 'PENDING' : 'NOT_REQUIRED' },
      $unset: { verificationLeaseId: 1, verificationLeaseExpiresAt: 1 }, $push: { lifecycleHistory: { status: 'FAILED', at: now, actorId: 'SERVER_VERIFIER', reasonCode } },
      $inc: { __v: 1 },
    }, { new: true });
    if (!failed) throw new ConflictException('Evidence changed during verification; the stale failure was not applied.');
    if (cleanup) await this.cleanupEvidenceAsset(failed);
    const latest = cleanup ? await this.evidenceModel.findOne({ evidenceId: failed.evidenceId }) : failed;
    return { evidenceId: failed.evidenceId, status: 'FAILED', reasonCode, cleanupStatus: latest?.cleanupStatus || failed.cleanupStatus };
  }

  private async cleanupEvidenceAsset(evidence: ScrapPhotoEvidenceDocument) {
    if (evidence.status === 'VERIFIED' || evidence.status === 'FINALIZED') return false;
    if (!evidence.cloudinaryAssetId) {
      await this.evidenceModel.updateOne({ evidenceId: evidence.evidenceId, status: { $in: ['FAILED', 'REMOVED', 'PENDING'] } },
        { $set: { cleanupStatus: 'COMPLETE', cleanupAttemptedAt: new Date() }, $unset: { verificationLeaseId: 1, verificationLeaseExpiresAt: 1 }, $inc: { __v: 1 } });
      return true;
    }
    try {
      await deletePurchaseEvidenceAsset(evidence.cloudinaryAssetId);
      await this.evidenceModel.updateOne({ evidenceId: evidence.evidenceId, status: { $in: ['FAILED', 'REMOVED', 'PENDING'] },
        }, { $set: { cleanupStatus: 'COMPLETE', cleanupAttemptedAt: new Date() }, $unset: { verificationLeaseId: 1, verificationLeaseExpiresAt: 1 }, $inc: { __v: 1 } });
      return true;
    } catch {
      await this.evidenceModel.updateOne({ evidenceId: evidence.evidenceId, status: { $in: ['FAILED', 'REMOVED', 'PENDING'] } },
        { $set: { cleanupStatus: 'FAILED', cleanupAttemptedAt: new Date() }, $unset: { verificationLeaseId: 1, verificationLeaseExpiresAt: 1 }, $inc: { __v: 1 } });
      return false;
    }
  }

  async getVerifiedEvidenceForMeasurement(input: { pickupId: string; lineItemId: string; productId: string | null; employeeId: string; evidenceIds: string[] }) {
    const ids = [...new Set(input.evidenceIds)];
    if (!ids.length || ids.length > 100000 || ids.length !== input.evidenceIds.length) throw new ConflictException('Provide distinct server evidence IDs.');
    const resolved = [];
    for (const evidenceId of ids) {
      const evidence = await this.evidenceModel.findOne({ evidenceId, pickupId: input.pickupId, lineItemId: input.lineItemId,
        productId: input.productId, employeeId: input.employeeId, mediaSource: 'EMPLOYEE_CAMERA', status: { $in: ['VERIFIED', 'FINALIZED'] } });
      if (!evidence?.uploadedAtServer || !evidence.verifiedAtServer || !evidence.cloudinaryAssetId || !evidence.cloudinaryProviderAssetId ||
        !evidence.cloudinaryVersion || !evidence.cloudinaryFormat || !evidence.cloudinaryBytes || !evidence.cloudinaryWidth || !evidence.cloudinaryHeight ||
        evidence.cloudinaryResourceType !== 'image' || evidence.cloudinaryDeliveryType !== 'authenticated') {
        throw new ConflictException('Each purchase line requires server-verified evidence for its exact pickup, employee, product and line.');
      }
      resolved.push({ evidenceId: evidence.evidenceId, pieceId: evidence.pieceId, uploadedBy: evidence.employeeId, uploadedAt: evidence.uploadedAtServer,
        verifiedAt: evidence.verifiedAtServer, verificationStatus: evidence.status as 'VERIFIED' | 'FINALIZED' });
    }
    return resolved;
  }

  async finalizeEvidenceForMeasurement(input: { pickupId: string; lineItemId: string; productId: string | null; employeeId: string; evidenceIds: string[] }, session: ClientSession) {
    const ids = [...new Set(input.evidenceIds)];
    if (!ids.length || ids.length !== input.evidenceIds.length || ids.length > 100000) throw new ConflictException('Final measurement requires distinct verified evidence IDs.');
    const snapshots = [];
    for (const evidenceId of ids) {
      const finalizedAt = new Date();
      const finalized = await this.evidenceModel.findOneAndUpdate({ evidenceId, pickupId: input.pickupId, lineItemId: input.lineItemId,
        productId: input.productId, employeeId: input.employeeId, mediaSource: 'EMPLOYEE_CAMERA', status: 'VERIFIED' }, {
        $set: { status: 'FINALIZED', finalizedAtServer: finalizedAt },
        $push: { lifecycleHistory: { status: 'FINALIZED', at: finalizedAt, actorId: input.employeeId } }, $inc: { __v: 1 },
      }, { new: true, session });
      let resolved = finalized;
      if (!resolved) {
        resolved = await this.evidenceModel.findOne({ evidenceId, pickupId: input.pickupId, lineItemId: input.lineItemId,
          productId: input.productId, employeeId: input.employeeId, mediaSource: 'EMPLOYEE_CAMERA', status: 'FINALIZED' }).session(session);
      }
      if (!resolved?.uploadedAtServer || !resolved.verifiedAtServer || !resolved.finalizedAtServer ||
        resolved.uploadedAtServer > resolved.verifiedAtServer || resolved.verifiedAtServer > resolved.finalizedAtServer ||
        !resolved.cloudinaryAssetId || !resolved.cloudinaryProviderAssetId || !resolved.cloudinaryVersion || !resolved.cloudinaryFormat ||
        !resolved.cloudinaryBytes || !resolved.cloudinaryWidth || !resolved.cloudinaryHeight ||
        resolved.cloudinaryResourceType !== 'image' || resolved.cloudinaryDeliveryType !== 'authenticated') {
        throw new ConflictException('Verified evidence changed before the purchase line could be finalized.');
      }
      snapshots.push({ evidenceId: resolved.evidenceId, pieceId: resolved.pieceId, uploadedBy: resolved.employeeId, uploadedAt: resolved.uploadedAtServer,
        verifiedAt: resolved.verifiedAtServer, finalizedAt: resolved.finalizedAtServer, verificationStatus: 'FINALIZED' as const });
    }
    return snapshots;
  }

  async getAuthorizedMedia(input: { pickupId: string; lineItemId: string; evidenceId: string; employeeId: string }) {
    const pickup = await this.pickupModel.findById(input.pickupId);
    if (!pickup) throw new NotFoundException('Pickup not found.');
    const employee = await this.employeeModel.findOne({ userId: input.employeeId });
    if (!employee || String(pickup.assignment?.employeeProfileId || '') !== String(employee._id)) throw new ForbiddenException('Only the assigned employee may inspect purchase evidence.');
    const draft = (pickup.purchaseDraftLines || []).find((line) => line.lineItemId === input.lineItemId);
    if (!draft || draft.createdByEmployeeUserId !== input.employeeId) throw new ForbiddenException('Evidence line ownership does not match this employee.');
    const evidence = await this.evidenceModel.findOne({ evidenceId: input.evidenceId, pickupId: input.pickupId,
      lineItemId: input.lineItemId, productId: (draft as any).isCustom ? null : String(draft.productId), employeeId: input.employeeId, status: { $in: ['VERIFIED', 'FINALIZED'] } });
    if (!evidence?.cloudinaryAssetId || !evidence.cloudinaryProviderAssetId || evidence.cloudinaryResourceType !== 'image' ||
      evidence.cloudinaryDeliveryType !== 'authenticated' || !evidence.cloudinaryVersion || !evidence.cloudinaryFormat ||
      !evidence.cloudinaryBytes || !evidence.cloudinaryWidth || !evidence.cloudinaryHeight) throw new NotFoundException('Verified evidence media is not available.');
    // The isolated media adapter creates its deterministic image lazily. A saved
    // fixture can be previewed before this process has verified any new uploads.
    if (process.env.NODE_ENV === 'test' && process.env.ISOLATED_TEST_MEDIA_ADAPTER === 'true') {
      await getPurchaseEvidenceAsset(evidence.cloudinaryAssetId);
    }
    const url = authenticatedPurchaseEvidenceUrl({ assetId: evidence.cloudinaryAssetId, version: evidence.cloudinaryVersion, format: evidence.cloudinaryFormat });
    if (!url) throw new ServiceUnavailableException('Authenticated evidence media is not configured.');
    const response = await fetch(url, { signal: AbortSignal.timeout(10000) });
    const contentType = (response.headers.get('content-type') || '').split(';', 1)[0].trim().toLowerCase();
    const contentTypeByFormat: Record<string, string> = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', heic: 'image/heic', heif: 'image/heif' };
    const contentLengthHeader = response.headers.get('content-length');
    const declaredBytes = contentLengthHeader === null ? undefined : Number(contentLengthHeader);
    const maxBytes = MAX_PURCHASE_EVIDENCE_MB * 1024 * 1024;
    if (!response.ok || contentTypeByFormat[evidence.cloudinaryFormat] !== contentType ||
      (declaredBytes !== undefined && (!Number.isSafeInteger(declaredBytes) || declaredBytes < 0 || declaredBytes > maxBytes)) || !response.body) {
      await response.body?.cancel();
      throw new ServiceUnavailableException('Verified evidence media could not be retrieved safely.');
    }
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let totalBytes = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        totalBytes += value.byteLength;
        if (totalBytes > maxBytes) {
          await reader.cancel();
          throw new ServiceUnavailableException('Verified evidence media exceeds the permitted size.');
        }
        chunks.push(value);
      }
    } catch (error) {
      await reader.cancel().catch(() => undefined);
      throw error;
    }
    if (totalBytes !== evidence.cloudinaryBytes) {
      throw new ServiceUnavailableException('Verified evidence media no longer matches its persisted provider size.');
    }
    return { bytes: Buffer.concat(chunks.map((chunk) => Buffer.from(chunk)), totalBytes), contentType };
  }

  async transition(evidenceId: string, employeeId: string, to: ScrapEvidenceStatus) {
    const evidence = await this.evidenceModel.findOne({ evidenceId });
    if (!evidence) throw new NotFoundException('Evidence record not found.');
    const pickup = await this.pickupModel.findById(evidence.pickupId);
    if (!pickup) throw new NotFoundException('Pickup not found.');
    const draft = (pickup.purchaseDraftLines || []).find((candidate) => candidate.lineItemId === evidence.lineItemId);
    if (!draft) throw new ConflictException('Evidence line item no longer exists.');
    if (draft.removedAt) throw new ConflictException('Evidence for a removed purchase line cannot be modified.');
    const employee = await this.employeeModel.findOne({ userId: employeeId });
    if (!employee || String(pickup.assignment?.employeeProfileId || '') !== String(employee._id) || draft.createdByEmployeeUserId !== employeeId) {
      throw new ForbiddenException('Only the employee assigned to this pickup may manage evidence.');
    }
    try {
      assertScrapEvidenceOwnership({
        pickupId: String(pickup._id), assignedEmployeeId: employeeId, lineItemId: evidence.lineItemId,
        productId: String(draft.productId), pickupStatus: pickup.status, finalized: evidence.status === 'FINALIZED',
      }, { pickupId: String(evidence.pickupId), lineItemId: evidence.lineItemId, productId: String(evidence.productId), employeeId }, 'MUTATE');
    } catch (error) { throw new ForbiddenException(error instanceof Error ? error.message : 'Evidence access denied.'); }
    if (to === 'UPLOADED' || to === 'VERIFIED' || to === 'FINALIZED') throw new ConflictException('Upload completion, verification and finalization are reserved for the server-side SE-1.3 completion verifier.');
    if (!NEXT[evidence.status].includes(to)) throw new ConflictException(`Evidence cannot transition from ${evidence.status} to ${to}.`);
    evidence.status = to;
    const transitionedAt = new Date();
    if (to === 'REMOVED') evidence.removedAtServer = transitionedAt;
    evidence.lifecycleHistory.push({ status: to, at: transitionedAt, actorId: employeeId });
    try { return await evidence.save(); }
    catch (error) {
      if ((error as { name?: string })?.name === 'VersionError') throw new ConflictException('Evidence changed concurrently. Refresh and retry.');
      throw error;
    }
  }
}
