import { BadRequestException } from '@nestjs/common';
import { Types } from 'mongoose';
import { PickupStatus } from './schemas/pickup-status.enum.js';

export interface EvidenceReportFilters {
  divisionId?: string | null;
  page?: number;
  limit?: number;
  status?: string;
  employeeProfileId?: string;
  capturingEmployeeId?: string;
  dateFrom?: string;
  dateTo?: string;
  q?: string;
  evidenceStatus?: string;
  customerPhotos?: 'has' | 'none';
  sortBy?: string;
  sortDirection?: string;
  allowCustomerPhoneSearch?: boolean;
}

export function evidenceObjectId(value: string): Types.ObjectId {
  if (!/^[0-9a-fA-F]{24}$/.test(value)) throw new BadRequestException('A valid Service Location or employee ID is required.');
  return new Types.ObjectId(value);
}

const size = (input: unknown) => ({ $size: input });
const filtered = (input: unknown, as: string, cond: unknown) => ({ $filter: { input, as, cond } });
const countState = (state: string) => size(filtered('$lineStates', 'state', { $eq: ['$$state', state] }));
const activeCustomerPhotos = filtered('$customerPhotos', 'photo', { $eq: ['$$photo.status', 'VERIFIED'] });
const failedCustomerPhotos = filtered('$customerPhotos', 'photo', { $eq: ['$$photo.status', 'FAILED'] });

const activeDraftLines = filtered(
  { $ifNull: ['$purchaseDraftLines', []] },
  'line',
  { $eq: [{ $ifNull: ['$$line.removedAt', null] }, null] },
);

const applicableLineIds = {
  $cond: [
    { $gt: [size({ $ifNull: ['$items', []] }), 0] },
    {
      $map: {
        input: { $range: [0, size('$items')] },
        as: 'index',
        in: { $let: {
          vars: {
            item: { $arrayElemAt: ['$items', '$$index'] },
            draft: { $arrayElemAt: ['$activeDraftLines', '$$index'] },
          },
          in: { $ifNull: [
            '$$item.lineItemId',
            { $ifNull: ['$$draft.lineItemId', { $concat: ['line-', { $toString: '$$index' }] }] },
          ] },
        } },
      },
    },
    '$activeDraftLines.lineItemId',
  ],
};

function lineHasStatus(statuses: string[]) {
  return {
    $gt: [
      size(filtered('$$records', 'record', { $in: ['$$record.status', statuses] })),
      0,
    ],
  };
}

const lineStates = {
  $map: {
    input: '$applicableLineIds',
    as: 'lineId',
    in: {
      $let: {
        vars: {
          records: filtered('$employeeEvidence', 'evidence', { $eq: ['$$evidence.lineItemId', '$$lineId'] }),
        },
        in: {
          $switch: {
            branches: [
              { case: lineHasStatus(['FINALIZED']), then: 'FINALIZED' },
              { case: lineHasStatus(['VERIFIED']), then: 'VERIFIED' },
              { case: lineHasStatus(['PENDING', 'UPLOADED']), then: 'PENDING' },
              { case: lineHasStatus(['FAILED']), then: 'FAILED' },
            ],
            default: 'MISSING',
          },
        },
      },
    },
  },
};

const validAssets = filtered('$employeeEvidence', 'evidence', {
  $and: [
    { $in: ['$$evidence.status', ['VERIFIED', 'FINALIZED']] },
    { $ne: [{ $ifNull: ['$$evidence.cloudinaryAssetId', null] }, null] },
  ],
});

const lastActivityDates = {
  $concatArrays: [
    {
      $map: {
        input: '$customerPhotos', as: 'photo',
        in: { $ifNull: ['$$photo.verifiedAtServer', { $ifNull: ['$$photo.uploadedAtServer', '$$photo.createdAtServer'] }] },
      },
    },
    {
      $map: {
        input: '$employeeEvidence', as: 'evidence',
        in: { $ifNull: ['$$evidence.finalizedAtServer', { $ifNull: ['$$evidence.verifiedAtServer', { $ifNull: ['$$evidence.uploadedAtServer', '$$evidence.createdAtServer'] }] }] },
      },
    },
  ],
};

export function buildEvidenceReportPipeline(filters: EvidenceReportFilters): Record<string, unknown>[] {
  const match: Record<string, unknown> = {};
  if (filters.divisionId) match.divisionId = evidenceObjectId(filters.divisionId);
  if (filters.status) match.status = filters.status;
  if (filters.employeeProfileId) match['assignment.employeeProfileId'] = evidenceObjectId(filters.employeeProfileId);
  if (filters.dateFrom || filters.dateTo) {
    match.scheduledDate = {
      ...(filters.dateFrom ? { $gte: filters.dateFrom } : {}),
      ...(filters.dateTo ? { $lte: filters.dateTo } : {}),
    };
  }
  const pipeline: Record<string, unknown>[] = [
    { $match: match },
    { $project: {
      pickupCode: 1, status: 1, scheduledDate: 1, customerId: 1, divisionId: 1,
      assignment: 1, purchaseDraftLines: 1, items: 1, createdAt: 1,
    } },
    { $lookup: {
      from: 'customer_pickup_photos', localField: '_id', foreignField: 'pickupId',
      pipeline: [{ $project: { status: 1, verifiedAtServer: 1, uploadedAtServer: 1, createdAtServer: 1 } }],
      as: 'customerPhotos',
    } },
    { $lookup: {
      from: 'scrap_photo_evidence', localField: '_id', foreignField: 'pickupId',
      pipeline: [{ $project: {
        lineItemId: 1, employeeId: 1, status: 1, cloudinaryAssetId: 1,
        finalizedAtServer: 1, verifiedAtServer: 1, uploadedAtServer: 1, createdAtServer: 1,
      } }],
      as: 'employeeEvidence',
    } },
    { $lookup: {
      from: 'users', localField: 'customerId', foreignField: '_id',
      pipeline: [{ $project: { name: 1, mobile: 1 } }], as: 'customerUsers',
    } },
    { $lookup: {
      from: 'employeeprofiles', localField: 'assignment.employeeProfileId', foreignField: '_id',
      pipeline: [{ $project: { fullName: 1, employeeCode: 1 } }], as: 'assignedEmployees',
    } },
    { $set: {
      activeDraftLines,
      customerPhotoCount: size(activeCustomerPhotos),
      customerUploadFailureCount: size(failedCustomerPhotos),
      customerName: { $ifNull: [{ $first: '$customerUsers.name' }, 'Customer'] },
      customerMobile: filters.allowCustomerPhoneSearch
        ? { $ifNull: [{ $first: '$customerUsers.mobile' }, ''] }
        : '',
      assignedEmployeeName: { $first: '$assignedEmployees.fullName' },
      assignedEmployeeCode: { $first: '$assignedEmployees.employeeCode' },
      lastEvidenceActivityAt: { $max: lastActivityDates },
    } },
    { $set: { applicableLineIds } },
    { $set: { lineStates, purchasedLineCount: size('$applicableLineIds') } },
    { $set: {
      verifiedEmployeeLineCount: { $add: [countState('VERIFIED'), countState('FINALIZED')] },
      missingEmployeeLineCount: countState('MISSING'),
      pendingEmployeeLineCount: countState('PENDING'),
      failedEmployeeLineCount: countState('FAILED'),
      finalizedEmployeeEvidenceCount: countState('FINALIZED'),
      duplicateAssetAcrossLines: {
        $gt: [
          size({ $setUnion: [{ $map: {
            input: validAssets, as: 'evidence',
            in: { $concat: ['$$evidence.cloudinaryAssetId', '|', '$$evidence.lineItemId'] },
          } }, []] }),
          size({ $setUnion: [{ $map: {
            input: validAssets, as: 'evidence', in: '$$evidence.cloudinaryAssetId',
          } }, []] }),
        ],
      },
    } },
    { $set: {
      applicabilityStatus: {
        $cond: [
          { $and: [
            { $eq: ['$status', PickupStatus.COMPLETED] },
            { $gt: ['$purchasedLineCount', 0] },
            { $eq: [size('$employeeEvidence'), 0] },
            { $eq: [size('$activeDraftLines'), 0] },
          ] },
          'LEGACY',
          { $cond: [{ $eq: ['$purchasedLineCount', 0] }, 'NOT_APPLICABLE', 'APPLICABLE'] },
        ],
      },
      coveragePercent: {
        $cond: [
          { $eq: ['$purchasedLineCount', 0] }, null,
          { $floor: { $add: [{ $multiply: [{ $divide: ['$verifiedEmployeeLineCount', '$purchasedLineCount'] }, 100] }, 0.5] } },
        ],
      },
    } },
    { $set: {
      evidenceStatus: {
        $switch: {
          branches: [
            { case: { $eq: ['$applicabilityStatus', 'LEGACY'] }, then: 'LEGACY' },
            { case: { $eq: ['$purchasedLineCount', 0] }, then: {
              $cond: [
                { $in: ['$status', [
                  PickupStatus.IN_PROGRESS, PickupStatus.MEASURED, PickupStatus.SUMMARY_READY,
                  PickupStatus.CUSTOMER_CONFIRMED, PickupStatus.SETTLED, PickupStatus.PAYMENT_PENDING,
                  PickupStatus.OTP_VERIFIED, PickupStatus.INVOICED, PickupStatus.COMPLETED,
                ]] },
                'NOT_APPLICABLE', 'NOT_STARTED',
              ],
            } },
            { case: { $or: [
              '$duplicateAssetAcrossLines',
              { $and: [{ $eq: ['$status', PickupStatus.COMPLETED] }, { $gt: ['$missingEmployeeLineCount', 0] }] },
            ] }, then: 'EXCEPTION_DETECTED' },
            { case: { $gt: ['$failedEmployeeLineCount', 0] }, then: 'VERIFICATION_FAILED' },
            { case: { $gt: ['$pendingEmployeeLineCount', 0] }, then: 'PENDING_VERIFICATION' },
            { case: { $eq: ['$verifiedEmployeeLineCount', '$purchasedLineCount'] }, then: 'COMPLETE' },
            { case: { $in: ['$status', [PickupStatus.COMPLETED, PickupStatus.CANCELLED, PickupStatus.FAILED]] }, then: 'INCOMPLETE' },
          ],
          default: 'IN_PROGRESS',
        },
      },
      finalizationStatus: {
        $cond: [
          { $gt: ['$finalizedEmployeeEvidenceCount', 0] }, 'FINALIZED',
          { $cond: [{ $gt: ['$verifiedEmployeeLineCount', 0] }, 'VERIFIED_DRAFT', 'NOT_FINALIZED'] },
        ],
      },
    } },
  ];
  if (filters.capturingEmployeeId) {
    const employeeId = evidenceObjectId(filters.capturingEmployeeId);
    pipeline.splice(1, 0,
      { $lookup: {
        from: 'scrap_photo_evidence', localField: '_id', foreignField: 'pickupId',
        pipeline: [
          { $match: { employeeId, status: { $in: ['PENDING', 'UPLOADED', 'VERIFIED', 'FINALIZED', 'FAILED'] } } },
          { $project: { _id: 1 } },
        ],
        as: 'captureEmployeeMatch',
      } },
      { $match: { captureEmployeeMatch: { $ne: [] } } },
    );
  }
  if (filters.customerPhotos) pipeline.push({ $match: {
    customerPhotoCount: filters.customerPhotos === 'has' ? { $gt: 0 } : 0,
  } });
  if (filters.evidenceStatus) {
    const grouped: Record<string, string[]> = {
      INCOMPLETE_GROUP: ['INCOMPLETE', 'IN_PROGRESS'],
      EXCEPTION_GROUP: ['EXCEPTION_DETECTED', 'VERIFICATION_FAILED'],
    };
    pipeline.push({ $match: { evidenceStatus: { $in: grouped[filters.evidenceStatus] || [filters.evidenceStatus] } } });
  }
  if (filters.q?.trim()) {
    const escaped = filters.q.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    pipeline.push({ $match: { $or: [
      'pickupCode', 'customerName', 'customerMobile', 'assignedEmployeeName', 'assignedEmployeeCode',
    ].map((field) => ({ [field]: { $regex: escaped, $options: 'i' } })) } });
  }
  return pipeline;
}

export function evidenceReportSort(filters: EvidenceReportFilters): Record<string, 1 | -1> {
  const field = filters.sortBy || 'createdAt';
  return { [field]: filters.sortDirection === 'asc' ? 1 : -1, _id: 1 };
}

export const evidenceReportProjection = {
  $project: {
    _id: 0, pickupId: { $toString: '$_id' }, pickupCode: 1, status: 1,
    scheduledDate: 1, customerId: { $toString: '$customerId' },
    customerName: 1, customerMobile: 1,
    assignedEmployeeProfileId: {
      $cond: [{ $gt: [size('$assignedEmployees'), 0] }, { $toString: '$assignment.employeeProfileId' }, null],
    },
    assignedEmployeeName: 1, assignedEmployeeCode: 1,
    customerPhotoCount: 1, activeVerifiedCustomerPhotoCount: '$customerPhotoCount',
    customerUploadFailureCount: 1, purchasedLineCount: 1, mandatoryEvidenceLineCount: '$purchasedLineCount',
    verifiedEmployeeLineCount: 1, missingEmployeeLineCount: 1,
    pendingEmployeeLineCount: 1, failedEmployeeLineCount: 1,
    finalizedEmployeeEvidenceCount: 1, coveragePercent: 1,
    applicabilityStatus: 1, finalizationStatus: 1, evidenceStatus: 1,
    lastEvidenceActivityAt: 1,
  },
};

export const evidenceSummaryGroup = {
  $group: {
    _id: null,
    totalApplicablePickups: { $sum: { $cond: [{ $eq: ['$applicabilityStatus', 'APPLICABLE'] }, 1, 0] } },
    withCustomerPhotos: { $sum: { $cond: [{ $gt: ['$customerPhotoCount', 0] }, 1, 0] } },
    completeEmployeeEvidence: { $sum: { $cond: [{ $eq: ['$evidenceStatus', 'COMPLETE'] }, 1, 0] } },
    incompleteEmployeeEvidence: { $sum: { $cond: [{ $in: ['$evidenceStatus', ['INCOMPLETE', 'IN_PROGRESS']] }, 1, 0] } },
    pendingVerification: { $sum: { $cond: [{ $eq: ['$evidenceStatus', 'PENDING_VERIFICATION'] }, 1, 0] } },
    evidenceExceptions: { $sum: { $cond: [{ $in: ['$evidenceStatus', ['EXCEPTION_DETECTED', 'VERIFICATION_FAILED']] }, 1, 0] } },
  },
};
