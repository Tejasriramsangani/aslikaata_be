import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, isValidObjectId } from 'mongoose';
import type { CurrentUserPayload } from '../../common/decorators/current-user.decorator.js';
import { StaffRole } from '../../common/decorators/staff-access.decorator.js';
import { authenticatedPurchaseEvidenceUrl } from '../../common/utils/cloudinary.util.js';
import { AdminCredential, type AdminCredentialDocument } from '../identity/schemas/admin-credential.schema.js';
import { EmployeeProfile, type EmployeeProfileDocument } from '../employees/schemas/employee-profile.schema.js';
import { User, type UserDocument } from '../identity/schemas/user.schema.js';
import { CustomerPickupPhoto, type CustomerPickupPhotoDocument } from './schemas/customer-pickup-photo.schema.js';
import { PickupEvidenceReview, type PickupEvidenceReviewDocument } from './schemas/pickup-evidence-review.schema.js';
import { PickupEvent, type PickupEventDocument } from './schemas/pickup-event.schema.js';
import { Pickup, type PickupDocument } from './schemas/pickup.schema.js';
import { PickupStatus } from './schemas/pickup-status.enum.js';
import { ScrapPhotoEvidence, type ScrapPhotoEvidenceDocument } from './schemas/scrap-photo-evidence.schema.js';
import {
  buildEvidenceReportPipeline, evidenceReportProjection, evidenceReportSort, evidenceSummaryGroup,
  type EvidenceReportFilters,
} from './admin-evidence-report.pipeline.js';

export type AdminEvidenceStatus =
  | 'COMPLETE'
  | 'IN_PROGRESS'
  | 'PENDING_VERIFICATION'
  | 'INCOMPLETE'
  | 'VERIFICATION_FAILED'
  | 'EXCEPTION_DETECTED'
  | 'NOT_STARTED'
  | 'NOT_APPLICABLE'
  | 'LEGACY';

export interface EvidenceExceptionItem {
  code: string;
  severity: 'HIGH' | 'MEDIUM' | 'LOW';
  message: string;
  lineItemId?: string;
  evidenceId?: string;
}

const PROCESSING_OR_FINAL_STATUSES = new Set<string>([
  PickupStatus.IN_PROGRESS,
  PickupStatus.MEASURED,
  PickupStatus.SUMMARY_READY,
  PickupStatus.CUSTOMER_CONFIRMED,
  PickupStatus.SETTLED,
  PickupStatus.PAYMENT_PENDING,
  PickupStatus.OTP_VERIFIED,
  PickupStatus.INVOICED,
  PickupStatus.COMPLETED,
]);

const TERMINAL_STATUSES = new Set<string>([
  PickupStatus.COMPLETED,
  PickupStatus.CANCELLED,
  PickupStatus.FAILED,
]);

const CONTENT_TYPES: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  heic: 'image/heic',
  heif: 'image/heif',
};

function sanitizeCsvCell(value: unknown): string {
  const raw = String(value ?? '');
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
}

@Injectable()
export class AdminPickupEvidenceService {
  constructor(
    @InjectModel(Pickup.name) private readonly pickupModel: Model<PickupDocument>,
    @InjectModel(CustomerPickupPhoto.name) private readonly customerPhotoModel: Model<CustomerPickupPhotoDocument>,
    @InjectModel(ScrapPhotoEvidence.name) private readonly employeeEvidenceModel: Model<ScrapPhotoEvidenceDocument>,
    @InjectModel(PickupEvidenceReview.name) private readonly reviewModel: Model<PickupEvidenceReviewDocument>,
    @InjectModel(PickupEvent.name) private readonly pickupEventModel: Model<PickupEventDocument>,
    @InjectModel(EmployeeProfile.name) private readonly employeeModel: Model<EmployeeProfileDocument>,
    @InjectModel(User.name) private readonly userModel: Model<UserDocument>,
    @Optional() @InjectModel(AdminCredential.name) private readonly adminCredModel?: Model<AdminCredentialDocument>,
  ) {}

  private async resolveAllowedDivisionId(actor: CurrentUserPayload, requestedDivisionId?: string): Promise<string | null> {
    if (actor.staffRole === StaffRole.SUPER_ADMIN) {
      return requestedDivisionId && requestedDivisionId !== 'all' ? requestedDivisionId : null;
    }
    if (!this.adminCredModel) {
      throw new ForbiddenException('Administrative location scope could not be verified.');
    }
    const cred = await this.adminCredModel.findOne({ userId: actor.userId });
    if (!cred?.divisionId) {
      throw new ForbiddenException('An assigned Service Location is required for administrative evidence access.');
    }
    if (requestedDivisionId && requestedDivisionId !== 'all' && String(requestedDivisionId) !== String(cred.divisionId)) {
      throw new ForbiddenException('Cross-location administrative evidence access is prohibited.');
    }
    return String(cred.divisionId);
  }

  private async assertPickupAccess(pickupId: string, actor: CurrentUserPayload): Promise<PickupDocument> {
    const pickup = await this.pickupModel.findById(pickupId);
    if (!pickup) throw new NotFoundException('Pickup not found.');
    await this.resolveAllowedDivisionId(actor, String(pickup.divisionId));
    return pickup;
  }

  private computePickupEvidenceMetrics(
    pickup: PickupDocument,
    customerPhotos: CustomerPickupPhotoDocument[],
    employeeEvidence: ScrapPhotoEvidenceDocument[],
  ) {
    const activeCustomerPhotos = customerPhotos.filter((p) => p.status === 'VERIFIED');
    const customerFailedCount = customerPhotos.filter((p) => p.status === 'FAILED').length;

    const draftLines = (pickup.purchaseDraftLines || []).filter((l) => !l.removedAt);
    const applicableLines = this.buildApplicableEvidenceLines(pickup);

    const exceptions: EvidenceExceptionItem[] = [];
    const seenAssets = new Map<string, string>();
    for (const ev of employeeEvidence) {
      if (ev.cloudinaryAssetId && ['VERIFIED', 'FINALIZED'].includes(ev.status)) {
        const prior = seenAssets.get(ev.cloudinaryAssetId);
        if (prior && prior !== ev.lineItemId) {
          exceptions.push({
            code: 'DUPLICATE_PROVIDER_ASSET',
            severity: 'HIGH',
            message: 'Same provider asset is associated with multiple purchase lines.',
            lineItemId: ev.lineItemId,
            evidenceId: ev.evidenceId,
          });
        }
        seenAssets.set(ev.cloudinaryAssetId, ev.lineItemId);
      }
      if (String(ev.pickupId) !== String(pickup._id)) {
        exceptions.push({
          code: 'EVIDENCE_PICKUP_MISMATCH',
          severity: 'HIGH',
          message: 'Evidence record references a different pickup.',
          lineItemId: ev.lineItemId,
          evidenceId: ev.evidenceId,
        });
      }
    }

    let coveredCount = 0;
    let missingCount = 0;
    let pendingCount = 0;
    let failedCount = 0;
    let finalizedLineCount = 0;
    let finalizedPhotoCount = 0;
    let verifiedPhotoCount = 0;

    for (const line of applicableLines) {
      const lineEvs = employeeEvidence.filter((e) => e.lineItemId === line.lineItemId);
      const valid = lineEvs.filter((e) => e.status === 'VERIFIED' || e.status === 'FINALIZED');
      const finalized = lineEvs.filter((e) => e.status === 'FINALIZED');
      const pending = lineEvs.filter((e) => e.status === 'PENDING' || e.status === 'UPLOADED');
      const failed = lineEvs.filter((e) => e.status === 'FAILED');

      finalizedPhotoCount += finalized.length;
      verifiedPhotoCount += valid.length;

      const pieceIds = Array.isArray(line.pieceIds) ? line.pieceIds : [];
      if (pieceIds.length > 0) {
        const missingPieceIds = pieceIds.filter(
          (pid) => !valid.some((e) => e.pieceId === pid),
        );
        if (missingPieceIds.length === 0) {
          coveredCount += 1;
          if (pieceIds.every((pid) => finalized.some((e) => e.pieceId === pid))) {
            finalizedLineCount += 1;
          }
        } else {
          const anyPending = missingPieceIds.some((pid) => pending.some((e) => e.pieceId === pid));
          const anyFailed = missingPieceIds.some((pid) => failed.some((e) => e.pieceId === pid));
          if (anyPending) {
            pendingCount += 1;
          } else if (anyFailed) {
            failedCount += 1;
          } else {
            missingCount += 1;
            if (TERMINAL_STATUSES.has(pickup.status) && pickup.status === PickupStatus.COMPLETED) {
              exceptions.push({
                code: 'MISSING_MANDATORY_EVIDENCE',
                severity: 'HIGH',
                message: `Mandatory employee photo missing for ${missingPieceIds.length} piece(s) of ${line.productName}.`,
                lineItemId: line.lineItemId,
              });
            }
          }
        }
      } else if (valid.length > 0) {
        coveredCount += 1;
        if (finalized.length > 0) finalizedLineCount += 1;
      } else if (pending.length > 0) {
        pendingCount += 1;
      } else if (failed.length > 0) {
        failedCount += 1;
      } else {
        missingCount += 1;
        if (TERMINAL_STATUSES.has(pickup.status) && pickup.status === PickupStatus.COMPLETED) {
          exceptions.push({
            code: 'MISSING_MANDATORY_EVIDENCE',
            severity: 'HIGH',
            message: `Mandatory employee photo missing for ${line.productName}.`,
            lineItemId: line.lineItemId,
          });
        }
      }
    }

    const totalApplicableLines = applicableLines.length;
    const isLegacy =
      pickup.status === PickupStatus.COMPLETED &&
      totalApplicableLines > 0 &&
      employeeEvidence.length === 0 &&
      draftLines.length === 0;

    let evidenceStatus: AdminEvidenceStatus;
    let coveragePercent: number | null = null;

    if (isLegacy) {
      evidenceStatus = 'LEGACY';
    } else if (totalApplicableLines === 0) {
      evidenceStatus = PROCESSING_OR_FINAL_STATUSES.has(pickup.status) ? 'NOT_APPLICABLE' : 'NOT_STARTED';
    } else {
      coveragePercent = Math.round((coveredCount / totalApplicableLines) * 100);
      if (exceptions.length > 0) {
        evidenceStatus = 'EXCEPTION_DETECTED';
      } else if (failedCount > 0) {
        evidenceStatus = 'VERIFICATION_FAILED';
      } else if (pendingCount > 0) {
        evidenceStatus = 'PENDING_VERIFICATION';
      } else if (coveredCount === totalApplicableLines) {
        evidenceStatus = 'COMPLETE';
      } else if (TERMINAL_STATUSES.has(pickup.status)) {
        evidenceStatus = 'INCOMPLETE';
      } else {
        evidenceStatus = 'IN_PROGRESS';
      }
    }

    const allDates = [
      ...customerPhotos.map((p) => p.verifiedAtServer || p.uploadedAtServer || p.createdAtServer),
      ...employeeEvidence.map((e) => e.finalizedAtServer || e.verifiedAtServer || e.uploadedAtServer || e.createdAtServer),
    ].filter((d): d is Date => d instanceof Date);
    const lastEvidenceActivityAt = allDates.length
      ? new Date(Math.max(...allDates.map((d) => d.getTime())))
      : null;

    return {
      pickupId: String(pickup._id),
      pickupCode: pickup.pickupCode,
      status: pickup.status,
      scheduledDate: pickup.scheduledDate,
      customerPhotoCount: activeCustomerPhotos.length,
      activeVerifiedCustomerPhotoCount: activeCustomerPhotos.length,
      customerUploadFailureCount: customerFailedCount,
      purchasedLineCount: totalApplicableLines,
      mandatoryEvidenceLineCount: totalApplicableLines,
      verifiedEmployeeLineCount: coveredCount,
      missingEmployeeLineCount: missingCount,
      pendingEmployeeLineCount: pendingCount,
      failedEmployeeLineCount: failedCount,
      finalizedEmployeeLineCount: finalizedLineCount,
      finalizedEmployeeEvidenceCount: finalizedPhotoCount,
      individualFinalizedPhotoCount: finalizedPhotoCount,
      individualVerifiedPhotoCount: verifiedPhotoCount,
      coveragePercent,
      applicabilityStatus: isLegacy ? 'LEGACY' : totalApplicableLines === 0 ? 'NOT_APPLICABLE' : 'APPLICABLE',
      finalizationStatus: finalizedPhotoCount > 0 ? 'FINALIZED' : coveredCount > 0 ? 'VERIFIED_DRAFT' : 'NOT_FINALIZED',
      evidenceStatus,
      lastEvidenceActivityAt,
      exceptions,
    };
  }

  private validateReportQuery(query: EvidenceReportFilters & { page?: number; limit?: number }) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    if (!Number.isSafeInteger(page) || page < 1 || !Number.isSafeInteger(limit) || limit < 1 || limit > 100) {
      throw new BadRequestException('Page and limit must be positive integers; limit cannot exceed 100.');
    }
    if (query.sortBy && !['createdAt', 'pickupCode', 'scheduledDate', 'evidenceStatus', 'coveragePercent'].includes(query.sortBy)) {
      throw new BadRequestException('Unsupported evidence sort field.');
    }
    if (query.sortDirection && query.sortDirection !== 'asc' && query.sortDirection !== 'desc') {
      throw new BadRequestException('Unsupported evidence sort direction.');
    }
    if (query.q && query.q.trim().length > 100) throw new BadRequestException('Search is limited to 100 characters.');
    if (query.customerPhotos && query.customerPhotos !== 'has' && query.customerPhotos !== 'none') {
      throw new BadRequestException('Unsupported customer photo filter.');
    }
    for (const date of [query.dateFrom, query.dateTo]) {
      const parsed = date ? new Date(date + 'T00:00:00Z') : null;
      if (date && (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !parsed ||
        Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date)) {
        throw new BadRequestException('Evidence dates must be valid YYYY-MM-DD values.');
      }
    }
    if (query.dateFrom && query.dateTo && query.dateFrom > query.dateTo) {
      throw new BadRequestException('The start date must not follow the end date.');
    }
    return { page, limit };
  }

  async listPickupEvidence(
    actor: CurrentUserPayload,
    query: EvidenceReportFilters & { page?: number; limit?: number },
  ) {
    const scopedDivisionId = await this.resolveAllowedDivisionId(actor, query.divisionId || undefined);
    const { page, limit } = this.validateReportQuery(query);
    const reportFilters = {
      ...query,
      divisionId: scopedDivisionId,
      allowCustomerPhoneSearch: actor.staffRole === StaffRole.SUPER_ADMIN || actor.staffRole === StaffRole.DISPATCHER,
    };
    const stages = buildEvidenceReportPipeline(reportFilters);
    const [items, result] = await Promise.all([
      this.pickupModel.collection.aggregate<Record<string, unknown>>([
        ...stages,
        { $sort: evidenceReportSort(query) },
        { $skip: (page - 1) * limit },
        { $limit: limit },
        evidenceReportProjection,
      ], { allowDiskUse: true, maxTimeMS: 60_000 }).toArray(),
      this.pickupModel.collection.aggregate<{
      count: Array<{ total: number }>;
      summary: Array<Record<string, number>>;
      }>([
      ...stages,
      { $facet: {
        count: [{ $count: 'total' }],
        summary: [evidenceSummaryGroup],
      } },
      ], { allowDiskUse: true, maxTimeMS: 60_000 }).toArray(),
    ]);
    const counts = result?.[0]?.summary?.[0];
    return {
      items,
      total: result?.[0]?.count?.[0]?.total || 0,
      page,
      limit,
      summary: {
        totalApplicablePickups: counts?.totalApplicablePickups || 0,
        withCustomerPhotos: counts?.withCustomerPhotos || 0,
        completeEmployeeEvidence: counts?.completeEmployeeEvidence || 0,
        incompleteEmployeeEvidence: counts?.incompleteEmployeeEvidence || 0,
        pendingVerification: counts?.pendingVerification || 0,
        evidenceExceptions: counts?.evidenceExceptions || 0,
      },
    };
  }

  async *streamPickupEvidenceCsv(
    actor: CurrentUserPayload,
    query: EvidenceReportFilters,
  ): AsyncGenerator<string> {
    const scopedDivisionId = await this.resolveAllowedDivisionId(actor, query.divisionId || undefined);
    this.validateReportQuery(query);
    const header = [
      'Pickup Reference', 'Scheduled Date', 'Pickup Status', 'Customer', 'Assigned Employee',
      'Customer Photos', 'Purchased Lines', 'Verified Employee Evidence', 'Missing Lines',
      'Coverage %', 'Evidence Status', 'Finalization Status', 'Last Activity',
    ];
    const reportFilters = {
      ...query,
      divisionId: scopedDivisionId,
      allowCustomerPhoneSearch: actor.staffRole === StaffRole.SUPER_ADMIN || actor.staffRole === StaffRole.DISPATCHER,
    };
    const cursor = this.pickupModel.collection.aggregate<Record<string, unknown>>([
      ...buildEvidenceReportPipeline(reportFilters),
      { $sort: evidenceReportSort(reportFilters) },
      evidenceReportProjection,
    ], { allowDiskUse: true, batchSize: 100, maxTimeMS: 60_000 })[Symbol.asyncIterator]();
    yield header.map(sanitizeCsvCell).join(',') + '\n';
    for await (const row of cursor) {
      const lastActivity = row.lastEvidenceActivityAt;
      yield [
        row.pickupCode, row.scheduledDate, row.status, row.customerName,
        row.assignedEmployeeName || 'Unassigned', row.customerPhotoCount,
        row.purchasedLineCount, row.verifiedEmployeeLineCount, row.missingEmployeeLineCount,
        row.coveragePercent == null ? row.applicabilityStatus : String(row.coveragePercent) + '%',
        row.evidenceStatus, row.finalizationStatus,
        lastActivity instanceof Date ? lastActivity.toISOString() : '',
      ].map(sanitizeCsvCell).join(',') + '\n';
    }
  }

  async getEmployeeEvidenceSummary(
    actor: CurrentUserPayload,
    query: Pick<EvidenceReportFilters, 'divisionId' | 'dateFrom' | 'dateTo' | 'page' | 'limit'>,
  ) {
    const scopedDivisionId = await this.resolveAllowedDivisionId(actor, query.divisionId || undefined);
    this.validateReportQuery(query);
    const page = query.page ?? 1;
    const limit = query.limit ?? 25;
    const skip = (page - 1) * limit;
    if (!Number.isSafeInteger(page) || page < 1 || !Number.isSafeInteger(limit) || limit < 1 || limit > 50 || !Number.isSafeInteger(skip)) {
      throw new BadRequestException('Employee summary page must be a positive integer and limit must be between 1 and 50.');
    }
    const [result] = await this.pickupModel.collection.aggregate<{
      assigned: Array<Record<string, unknown>>;
      captured: Array<Record<string, unknown>>;
    }>([
      ...buildEvidenceReportPipeline({ ...query, divisionId: scopedDivisionId }),
      { $facet: {
        assigned: [
          { $match: { applicabilityStatus: 'APPLICABLE', 'assignment.employeeProfileId': { $exists: true, $ne: null } } },
          { $group: {
            _id: '$assignment.employeeProfileId',
            employeeName: { $first: { $ifNull: ['$assignedEmployeeName', 'Employee'] } },
            applicablePickups: { $sum: 1 },
            applicableLines: { $sum: '$purchasedLineCount' },
            verifiedLines: { $sum: '$verifiedEmployeeLineCount' },
            missingLines: { $sum: '$missingEmployeeLineCount' },
            pendingLines: { $sum: '$pendingEmployeeLineCount' },
            failedLines: { $sum: '$failedEmployeeLineCount' },
            finalizedLines: { $sum: '$finalizedEmployeeEvidenceCount' },
          } },
          { $project: {
            _id: 0, employeeProfileId: { $toString: '$_id' }, employeeName: 1,
            applicablePickups: 1, applicableLines: 1, verifiedLines: 1,
            missingLines: 1, pendingLines: 1, failedLines: 1, finalizedLines: 1,
          } },
          { $sort: { employeeName: 1, employeeProfileId: 1 } },
          { $skip: skip },
          { $limit: limit + 1 },
        ],
        captured: [
          { $unwind: '$employeeEvidence' },
          { $match: { 'employeeEvidence.status': { $in: ['PENDING', 'UPLOADED', 'VERIFIED', 'FINALIZED', 'FAILED'] } } },
          { $group: {
            _id: {
              employeeUserId: '$employeeEvidence.employeeId',
              pickupId: '$_id',
              lineItemId: '$employeeEvidence.lineItemId',
            },
            priority: { $max: { $switch: {
              branches: [
                { case: { $in: ['$employeeEvidence.status', ['VERIFIED', 'FINALIZED']] }, then: 3 },
                { case: { $in: ['$employeeEvidence.status', ['PENDING', 'UPLOADED']] }, then: 2 },
              ],
              default: 1,
            } } },
          } },
          { $group: {
            _id: '$_id.employeeUserId',
            verifiedLines: { $sum: { $cond: [{ $eq: ['$priority', 3] }, 1, 0] } },
            pendingLines: { $sum: { $cond: [{ $eq: ['$priority', 2] }, 1, 0] } },
            failedLines: { $sum: { $cond: [{ $eq: ['$priority', 1] }, 1, 0] } },
          } },
          { $lookup: {
            from: 'employeeprofiles', localField: '_id', foreignField: 'userId',
            pipeline: [{ $project: { fullName: 1 } }], as: 'capturingProfiles',
          } },
          { $project: {
            _id: 0, employeeUserId: { $toString: '$_id' },
            employeeName: { $ifNull: [{ $first: '$capturingProfiles.fullName' }, 'Employee'] },
            verifiedLines: 1, pendingLines: 1, failedLines: 1,
          } },
          { $sort: { employeeName: 1, employeeUserId: 1 } },
          { $skip: skip },
          { $limit: limit + 1 },
        ],
      } },
    ], { allowDiskUse: true, maxTimeMS: 20_000 }).toArray();
    const assigned = result?.assigned || [];
    const captured = result?.captured || [];
    return {
      assigned: assigned.slice(0, limit),
      assignedHasNext: assigned.length > limit,
      captured: captured.slice(0, limit),
      capturedHasNext: captured.length > limit,
      page,
      limit,
    };
  }
  private buildApplicableEvidenceLines(pickup: PickupDocument) {
    const draftLines = (pickup.purchaseDraftLines || []).filter((l) => !l.removedAt);
    const finalizedItems = pickup.items || [];
    if (finalizedItems.length > 0) {
      return finalizedItems.map((it, idx) => {
        const draft = draftLines.find((dl) => dl.lineItemId === it.lineItemId) || draftLines[idx];
        const productId = it.productId ? String(it.productId) : (draft?.productId ? String(draft.productId) : null);
        const isCustom = Boolean((it as { isCustom?: boolean }).isCustom ?? (draft as any)?.isCustom ?? !productId);
        return {
          lineItemId: (it as { lineItemId?: string }).lineItemId || draft?.lineItemId || `line-${idx}`,
          productId,
          isCustom,
          categoryName: (it as { categoryName?: string }).categoryName ?? (draft as any)?.categoryName ?? (isCustom ? 'Others' : null),
          productName: it.productName || 'Scrap Item',
          unit: it.unit || 'KG',
          netWeightGrams: it.netWeightGrams ?? 0,
          pieceCount: it.pieceCount ?? 0,
          pieceIds: it.pieceIds?.length ? it.pieceIds : (draft?.pieceIds ?? []),
          ratePerKgSnapshot: it.ratePerKgSnapshot ?? 0,
          appliedUnitRatePaise: it.appliedUnitRatePaise ?? 0,
          amount: it.amount ?? 0,
          finalized: true,
        };
      });
    }
    return draftLines.map((dl) => {
      const productId = dl.productId ? String(dl.productId) : null;
      const isCustom = Boolean((dl as any).isCustom ?? !productId);
      const measurementType = (dl as any).measurementType || 'KG';
      const quantity = typeof (dl as any).quantity === 'number' ? (dl as any).quantity : 0;
      return {
        lineItemId: dl.lineItemId,
        productId,
        isCustom,
        categoryName: (dl as any).categoryName ?? (isCustom ? 'Others' : null),
        productName: (dl as any).productName || 'Draft Purchase Line',
        unit: measurementType,
        netWeightGrams: measurementType === 'KG' ? Math.round(quantity * 1000) : 0,
        pieceCount: measurementType === 'PIECE' ? quantity : 0,
        pieceIds: dl.pieceIds ?? [],
        ratePerKgSnapshot: measurementType === 'KG' ? ((dl as any).manualRatePaise ?? 0) : 0,
        appliedUnitRatePaise: (dl as any).manualRatePaise ?? 0,
        amount: (dl as any).amountPaise ?? 0,
        finalized: false,
      };
    });
  }

  async getPickupEvidenceSummary(pickupId: string, actor: CurrentUserPayload) {
    const pickup = await this.assertPickupAccess(pickupId, actor);
    const [customerPhotos, employeeEvidence, reviews] = await Promise.all([
      this.customerPhotoModel.find({ pickupId: String(pickup._id) }),
      this.employeeEvidenceModel.find({ pickupId: String(pickup._id) }),
      this.reviewModel.find({ pickupId: String(pickup._id) }).sort({ reviewedAtServer: -1 }),
    ]);
    return {
      ...this.computePickupEvidenceMetrics(pickup, customerPhotos, employeeEvidence),
      reviews,
    };
  }

  async getPickupEvidenceBatch(pickupIds: string[], actor: CurrentUserPayload) {
    const ids = [...new Set(pickupIds)];
    if (ids.length === 0 || ids.length > 100 || ids.some((id) => !isValidObjectId(id))) {
      throw new BadRequestException('Provide between 1 and 100 valid pickup IDs.');
    }
    const divisionId = await this.resolveAllowedDivisionId(actor);
    const pickups = await this.pickupModel.find({
      _id: { $in: ids },
      ...(divisionId ? { divisionId } : {}),
    });
    const authorizedIds = pickups.map((pickup) => String(pickup._id));
    const [customerPhotos, employeeEvidence] = await Promise.all([
      this.customerPhotoModel.find({ pickupId: { $in: authorizedIds } }),
      this.employeeEvidenceModel.find({ pickupId: { $in: authorizedIds } }),
    ]);
    return {
      items: pickups.map((pickup) => {
        const id = String(pickup._id);
        return this.computePickupEvidenceMetrics(
          pickup,
          customerPhotos.filter((photo) => String(photo.pickupId) === id),
          employeeEvidence.filter((evidence) => String(evidence.pickupId) === id),
        );
      }),
    };
  }

  async getCustomerPhotos(pickupId: string, actor: CurrentUserPayload) {
    const pickup = await this.assertPickupAccess(pickupId, actor);
    const all = await this.customerPhotoModel.find({ pickupId: String(pickup._id) }).sort({ displayOrder: 1, createdAtServer: 1 });
    const mapPhoto = (p: CustomerPickupPhotoDocument) => ({
      photoId: p.photoId,
      pickupId: String(p.pickupId),
      mediaSource: 'CUSTOMER_UPLOAD' as const,
      status: p.status,
      displayOrder: p.displayOrder ?? 0,
      format: p.cloudinaryFormat,
      bytes: p.cloudinaryBytes,
      width: p.cloudinaryWidth,
      height: p.cloudinaryHeight,
      createdAt: p.createdAtServer,
      uploadedAt: p.uploadedAtServer,
      verifiedAt: p.verifiedAtServer,
      removedAt: p.removedAtServer,
      supersededAt: p.supersededAtServer,
      replacesPhotoId: p.replacesPhotoId,
      replacedByPhotoId: p.replacedByPhotoId,
      mediaPath: p.status === 'VERIFIED' ? `/admin/pickups/${String(pickup._id)}/customer-photos/${p.photoId}/media` : null,
    });
    return {
      pickupId: String(pickup._id),
      mediaSource: 'CUSTOMER_UPLOAD' as const,
      activePhotos: all.filter((p) => p.status === 'VERIFIED').map(mapPhoto),
      historicalPhotos: all.filter((p) => p.status !== 'VERIFIED').map(mapPhoto),
    };
  }

  async getEmployeeLineEvidence(pickupId: string, actor: CurrentUserPayload) {
    const pickup = await this.assertPickupAccess(pickupId, actor);
    const evidence = await this.employeeEvidenceModel.find({ pickupId: String(pickup._id) }).sort({ createdAtServer: 1 });

    const lines = this.buildApplicableEvidenceLines(pickup).map((line) => {
      const lineEvs = evidence.filter((e) => e.lineItemId === line.lineItemId);
      const active = lineEvs.find((e) => e.status === 'FINALIZED' || e.status === 'VERIFIED')
        || lineEvs.find((e) => e.status === 'PENDING' || e.status === 'UPLOADED')
        || lineEvs[0]
        || null;
      return {
        ...line,
        pieceEvidence: line.pieceIds.map((pieceId, index) => {
          const photo = lineEvs.find((entry) => entry.pieceId === pieceId && (entry.status === 'FINALIZED' || entry.status === 'VERIFIED'));
          return { pieceId, pieceNumber: index + 1, evidenceId: photo?.evidenceId ?? null,
            status: photo?.status ?? 'MISSING', capturingEmployeeId: photo ? String(photo.employeeId) : null,
            verifiedAt: photo?.verifiedAtServer ?? null,
            mediaPath: photo ? `/admin/pickups/${String(pickup._id)}/evidence/${photo.evidenceId}/media` : null };
        }),
        evidenceState: active ? active.status : 'MISSING',
        activeEvidence: active
          ? {
              evidenceId: active.evidenceId,
              status: active.status,
              mediaSource: active.mediaSource,
              capturingEmployeeId: String(active.employeeId),
              format: active.cloudinaryFormat,
              bytes: active.cloudinaryBytes,
              width: active.cloudinaryWidth,
              height: active.cloudinaryHeight,
              uploadedAt: active.uploadedAtServer,
              verifiedAt: active.verifiedAtServer,
              finalizedAt: active.finalizedAtServer,
              failureCode: active.lastVerificationFailureCode,
              mediaPath: ['VERIFIED', 'FINALIZED'].includes(active.status)
                ? `/admin/pickups/${String(pickup._id)}/evidence/${active.evidenceId}/media`
                : null,
            }
          : null,
        history: lineEvs.map((e) => ({
          evidenceId: e.evidenceId,
          pieceId: e.pieceId ?? null,
          status: e.status,
          capturingEmployeeId: String(e.employeeId),
          createdAt: e.createdAtServer,
          verifiedAt: e.verifiedAtServer,
          finalizedAt: e.finalizedAtServer,
          failureCode: e.lastVerificationFailureCode,
        })),
      };
    });

    return {
      pickupId: String(pickup._id),
      mediaSource: 'EMPLOYEE_CAMERA' as const,
      lines,
    };
  }

  async getEvidenceTimeline(pickupId: string, actor: CurrentUserPayload, category = 'ALL') {
    const pickup = await this.assertPickupAccess(pickupId, actor);
    const [custPhotos, empEvidence, pickupEvents, reviews] = await Promise.all([
      this.customerPhotoModel.find({ pickupId: String(pickup._id) }),
      this.employeeEvidenceModel.find({ pickupId: String(pickup._id) }),
      this.pickupEventModel.find({ pickupId: String(pickup._id) }).sort({ occurredAt: 1 }),
      this.reviewModel.find({ pickupId: String(pickup._id) }),
    ]);

    const events: Array<{
      id: string;
      category: 'CUSTOMER' | 'EMPLOYEE' | 'VERIFICATION' | 'FINALIZATION' | 'EXCEPTIONS';
      eventType: string;
      actorType: string;
      actorId: string;
      occurredAt: Date;
      photoId?: string;
      lineItemId?: string;
      description: string;
    }> = [];

    for (const cp of custPhotos) {
      for (const h of cp.lifecycleHistory || []) {
        events.push({
          id: `cp-${cp.photoId}-${h.status}-${new Date(h.at).getTime()}`,
          category: h.status === 'VERIFIED' || h.status === 'FAILED' ? 'VERIFICATION' : 'CUSTOMER',
          eventType: `CUSTOMER_PHOTO_${h.status}`,
          actorType: h.actorId === 'SERVER_VERIFIER' ? 'SYSTEM' : 'CUSTOMER',
          actorId: h.actorId,
          occurredAt: new Date(h.at),
          photoId: cp.photoId,
          description: `Customer photo ${h.status.toLowerCase()}${h.reasonCode ? ` (${h.reasonCode})` : ''}.`,
        });
      }
    }

    for (const ev of empEvidence) {
      for (const h of ev.lifecycleHistory || []) {
        events.push({
          id: `ee-${ev.evidenceId}-${h.status}-${new Date(h.at).getTime()}`,
          category: h.status === 'FINALIZED' ? 'FINALIZATION' : h.status === 'VERIFIED' || h.status === 'FAILED' ? 'VERIFICATION' : 'EMPLOYEE',
          eventType: `EMPLOYEE_EVIDENCE_${h.status}`,
          actorType: h.actorId === 'SERVER_VERIFIER' ? 'SYSTEM' : 'EMPLOYEE',
          actorId: h.actorId,
          occurredAt: new Date(h.at),
          photoId: ev.evidenceId,
          lineItemId: ev.lineItemId,
          description: `Employee purchase-line evidence ${h.status.toLowerCase()}${h.reasonCode ? ` (${h.reasonCode})` : ''}.`,
        });
      }
    }

    for (const pe of pickupEvents) {
      if (['MEASURED', 'SUMMARY_READY', 'COMPLETED', 'CANCELLED'].includes(String(pe.toStatus || ''))) {
        events.push({
          id: `pe-${String(pe._id)}`,
          category: pe.toStatus === 'COMPLETED' ? 'FINALIZATION' : 'EMPLOYEE',
          eventType: `PICKUP_${pe.toStatus}`,
          actorType: pe.actor?.role || 'SYSTEM',
          actorId: pe.actor?.userId ? String(pe.actor.userId) : 'SYSTEM',
          occurredAt: new Date(pe.occurredAt || Date.now()),
          description: `Pickup transitioned to ${pe.toStatus}.`,
        });
      }
    }

    for (const rev of reviews) {
      events.push({
        id: `rev-${rev.reviewId}`,
        category: 'EXCEPTIONS',
        eventType: `ADMIN_REVIEW_${rev.outcome}`,
        actorType: rev.reviewerRole,
        actorId: rev.reviewerUserId,
        occurredAt: new Date(rev.reviewedAtServer),
        description: `Admin review (${rev.exceptionCode}): ${rev.notes}`,
      });
    }

    events.sort((a, b) => a.occurredAt.getTime() - b.occurredAt.getTime());
    const filtered = category === 'ALL' ? events : events.filter((e) => e.category === category);
    return { pickupId: String(pickup._id), events: filtered };
  }

  async getEmployeeEvidenceMedia(pickupId: string, evidenceId: string, actor: CurrentUserPayload) {
    const pickup = await this.assertPickupAccess(pickupId, actor);
    const ev = await this.employeeEvidenceModel.findOne({ pickupId: String(pickup._id), evidenceId });
    if (!ev || !['VERIFIED', 'FINALIZED'].includes(ev.status) || !ev.cloudinaryAssetId || !ev.cloudinaryVersion || !ev.cloudinaryFormat) {
      throw new NotFoundException('Verified employee evidence media not found.');
    }
    const url = authenticatedPurchaseEvidenceUrl({
      assetId: ev.cloudinaryAssetId,
      version: ev.cloudinaryVersion,
      format: ev.cloudinaryFormat,
    });
    if (!url) throw new ServiceUnavailableException('Cloudinary media URL could not be signed.');
    let response: Response;
    try {
      response = await fetch(url, { signal: AbortSignal.timeout(10000) });
    } catch {
      throw new ServiceUnavailableException('Cloudinary evidence media is temporarily unavailable.');
    }
    if (!response.ok) throw new ServiceUnavailableException(`Cloudinary evidence media returned HTTP ${response.status}.`);
    const bytes = Buffer.from(await response.arrayBuffer());
    return {
      contentType: CONTENT_TYPES[ev.cloudinaryFormat.toLowerCase()] || 'application/octet-stream',
      bytes,
    };
  }

  async recordEvidenceReview(
    pickupId: string,
    actor: CurrentUserPayload,
    input: { exceptionCode: string; outcome: 'REVIEWED' | 'INVESTIGATING' | 'RESOLVED_NO_ACTION'; notes: string },
  ) {
    const pickup = await this.assertPickupAccess(pickupId, actor);
    if (!input.exceptionCode?.trim() || !input.notes?.trim() || input.notes.trim().length < 5) {
      throw new BadRequestException('Exception code and review notes (min 5 chars) are required.');
    }
    const doc = new this.reviewModel({
      pickupId: String(pickup._id),
      divisionId: String(pickup.divisionId),
      exceptionCode: input.exceptionCode.trim(),
      outcome: input.outcome,
      notes: input.notes.trim(),
      reviewerUserId: actor.userId,
      reviewerRole: actor.staffRole || 'ADMIN',
      reviewedAtServer: new Date(),
    });
    return doc.save();
  }
}
