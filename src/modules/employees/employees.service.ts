import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
  Logger,
  Optional,
  OnModuleInit,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types, isValidObjectId } from 'mongoose';

import {
  EmployeeProfile,
  EmployeeProfileDocument,
  EmployeeStatus,
} from './schemas/employee-profile.schema.js';
import {
  EmployeeDocument,
  EmployeeDocumentDocument,
  DocType,
  DocumentStatus,
} from './schemas/employee-document.schema.js';
import { User, UserDocument, UserRole, UserStatus } from '../identity/schemas/user.schema.js';
import { Division, DivisionDocument } from '../routing/schemas/division.schema.js';
import {
  CreateEmployeeProfileDto,
  UploadEmployeeDocumentDto,
  ReviewDocumentDto,
  ReviewEmployeeStatusDto,
} from './dto/employee.dto.js';
import { SequenceService } from '../../common/database/sequence.service.js';
import { Pickup, PickupDocument } from '../pickups/schemas/pickup.schema.js';
import { PickupStatus } from '../pickups/schemas/pickup-status.enum.js';
import { PickupEvent, PickupEventDocument } from '../pickups/schemas/pickup-event.schema.js';
import { Session, SessionDocument } from '../identity/schemas/session.schema.js';
import { maxPickupsPerEmployeePerDay } from '../../common/utils/capacity.util.js';
import { signCatalogImageUpload, verifyCatalogImageUpload, type CatalogCloudinaryResponse } from '../../common/utils/cloudinary.util.js';

/** Pickups still open with their employee: assigned and not yet finished or closed. */
const OPEN_PICKUP_STATUSES = [
  PickupStatus.ASSIGNED,
  PickupStatus.ON_THE_WAY,
  PickupStatus.ARRIVED,
  PickupStatus.VERIFIED,
  PickupStatus.IN_PROGRESS,
  PickupStatus.MEASURED,
  PickupStatus.SUMMARY_READY,
  PickupStatus.CUSTOMER_CONFIRMED,
  PickupStatus.PAYMENT_PENDING,
  PickupStatus.SETTLED,
  PickupStatus.OTP_VERIFIED,
  PickupStatus.INVOICED,
];
const IN_PROGRESS_PICKUP_STATUSES = OPEN_PICKUP_STATUSES.filter((status) => status !== PickupStatus.ASSIGNED);
/** Pickups that take up an employee's day: everything assigned to them except cancelled / failed ones. */
const DAY_LOAD_STATUSES = [...OPEN_PICKUP_STATUSES, PickupStatus.COMPLETED];
const FINISHED_PICKUP_STATUSES = new Set<string>([
  PickupStatus.COMPLETED,
  PickupStatus.INVOICED,
  PickupStatus.OTP_VERIFIED,
  PickupStatus.SETTLED,
]);
const BUSINESS_TIMEZONE = 'Asia/Kolkata';
import { CryptoUtil } from '../../common/utils/crypto.util.js';
import { AuditLog, AuditLogDocument } from '../../common/audit/audit-log.schema.js';
import { OutboxService } from '../outbox/outbox.service.js';

@Injectable()
export class EmployeesService implements OnModuleInit {
  private readonly logger = new Logger(EmployeesService.name);

  constructor(
    @InjectModel(EmployeeProfile.name)
    private readonly profileModel: Model<EmployeeProfileDocument>,
    @InjectModel(EmployeeDocument.name)
    private readonly documentModel: Model<EmployeeDocumentDocument>,
    @InjectModel(User.name)
    private readonly userModel: Model<UserDocument>,
    @InjectModel(AuditLog.name)
    private readonly auditLogModel: Model<AuditLogDocument>,
    private readonly sequenceService: SequenceService,
    @Optional() private readonly outboxService?: OutboxService,
    @Optional() @InjectModel(Pickup.name) private readonly pickupModel?: Model<PickupDocument>,
    @Optional() @InjectModel(Session.name) private readonly sessionModel?: Model<SessionDocument>,
    @Optional() @InjectModel(PickupEvent.name) private readonly pickupEventModel?: Model<PickupEventDocument>,
    @Optional() @InjectModel(Division.name) private readonly divisionModel?: Model<DivisionDocument>,
  ) {}

  async authorizeProfilePhoto(userId: string) {
    const profile = await this.profileModel.findOne({ userId }).select('_id');
    if (!profile) throw new NotFoundException('Employee profile not found');
    const signed = signCatalogImageUpload('EMPLOYEE', String(profile._id));
    if (!signed) throw new BadRequestException('Employee profile image storage is not configured.');
    return signed;
  }

  async confirmProfilePhoto(userId: string, response: CatalogCloudinaryResponse) {
    const profile = await this.profileModel.findOne({ userId });
    if (!profile) throw new NotFoundException('Employee profile not found');
    const verified = verifyCatalogImageUpload(response, 'EMPLOYEE', String(profile._id));
    if (!verified.valid) throw new BadRequestException(verified.reason);
    const currentPublicId = profile.profilePhotoAsset?.publicId;
    if (currentPublicId === verified.asset.publicId) return profile;
    if (await this.profileModel.exists({ 'profilePhotoAsset.publicId': verified.asset.publicId, _id: { $ne: profile._id } })) {
      throw new BadRequestException('This image is already assigned to another employee.');
    }
    const updated = await this.profileModel.findOneAndUpdate(
      { _id: profile._id, 'profilePhotoAsset.publicId': currentPublicId || null },
      { $set: { profilePhotoUrl: response.secureUrl, profilePhotoAsset: verified.asset } },
      { new: true, runValidators: true },
    );
    if (!updated) throw new BadRequestException('Profile photo changed during upload. Refresh and try again.');
    return updated;
  }

  async onModuleInit() {
    // Demo employees are opt-in (SEED_DEMO_DATA=true in .env). Normally employees come from the
    // database: approved picker requests and the admin Workforce screen.
    if (process.env.SEED_DEMO_DATA !== 'true') return;
    try {
      const demoEmployees = [
        {
          mobile: '9848011111',
          code: 'EMP-001',
          fullName: 'Ramesh Kumar',
          vehicleType: 'Tata Ace Gold (Diesel)',
          vehicleNumber: 'AP 16 TX 4920',
        },
        {
          mobile: '9848022222',
          code: 'EMP-002',
          fullName: 'Suresh Babu',
          vehicleType: 'Electric 3-Wheeler Cargo',
          vehicleNumber: 'AP 16 EV 0482',
        },
      ];

      for (const d of demoEmployees) {
        let user = await this.userModel.findOne({
          mobile: { $in: [d.mobile, `+91${d.mobile}`] },
        });
        if (!user) {
          user = await this.userModel.create({
            mobile: d.mobile,
            roles: [UserRole.EMPLOYEE],
            status: UserStatus.ACTIVE,
            lastLoginAt: new Date(),
          });
        }

        const existingProfile = await this.profileModel.findOne({ userId: user._id.toString() });
        if (!existingProfile) {
          await this.profileModel.create({
            userId: user._id.toString(),
            employeeCode: d.code,
            fullName: d.fullName,
            status: EmployeeStatus.APPROVED,
            vehicleType: d.vehicleType,
            vehicleNumber: d.vehicleNumber,
            approvedAt: new Date(),
          });
          this.logger.log(`Default employee profile seeded: ${d.fullName} (${d.mobile})`);
        }
      }
    } catch (err: any) {
      this.logger.warn(`Employee auto-seed deferred: ${err.message}`);
    }
  }

  /**
   * Creates or updates the employee profile.
   */
  async createOrUpdateProfile(
    userId: string,
    dto: CreateEmployeeProfileDto,
  ): Promise<EmployeeProfileDocument> {
    let profile = await this.profileModel.findOne({ userId });

    if (!profile) {
      const employeeCode = await this.sequenceService.generateEmployeeCode(
        async (code) => !!(await this.profileModel.exists({ employeeCode: code })),
      );
      const matches = await this.divisionModel?.find({ code: 'VJA_C' }).select('_id isActive').lean();
      if (!matches || matches.length !== 1 || !matches[0].isActive) {
        throw new Error('Canonical active Service Location (VJA_C) is missing, duplicated, or inactive.');
      }
      const defaultDivision = matches[0];
      profile = await this.profileModel.create({
        userId,
        employeeCode,
        divisionId: defaultDivision?._id ? String(defaultDivision._id) : null,
        fullName: dto.fullName,
        dateOfBirth: dto.dateOfBirth ? new Date(dto.dateOfBirth) : null,
        gender: dto.gender || null,
        vehicleType: dto.vehicleType || null,
        vehicleNumber: dto.vehicleNumber || null,
        status: EmployeeStatus.ONBOARDING,
      });
    } else {
      profile.fullName = dto.fullName;
      if (dto.dateOfBirth) profile.dateOfBirth = new Date(dto.dateOfBirth);
      if (dto.gender) profile.gender = dto.gender;
      if (dto.vehicleType) profile.vehicleType = dto.vehicleType;
      if (dto.vehicleNumber) profile.vehicleNumber = dto.vehicleNumber;
      await profile.save();
    }

    return profile;
  }

  async getProfile(userId: string): Promise<EmployeeProfileDocument> {
    const profile = await this.profileModel.findOne({ userId });
    if (!profile) {
      throw new NotFoundException('Employee profile not found');
    }
    return profile;
  }

  /**
   * The signed-in employee's own profile for the app: stored profile + phone number + work stats,
   * all read from the database.
   */
  async getMyProfile(userId: string) {
    const profile = await this.getProfile(userId);
    const [user, pickups] = await Promise.all([
      this.userModel.findById(userId).select('mobile'),
      this.pickupModel
        ? this.pickupModel
            .find({ 'assignment.employeeProfileId': String(profile._id) })
            .select('status totals scheduledDate')
            .lean()
        : Promise.resolve([] as any[]),
    ]);

    const today = new Date().toLocaleDateString('en-CA', { timeZone: BUSINESS_TIMEZONE });
    let completed = 0;
    let openJobs = 0;
    let todayJobs = 0;
    let netGrams = 0;
    let payoutPaise = 0;
    for (const p of pickups as any[]) {
      if (FINISHED_PICKUP_STATUSES.has(p.status)) {
        // Customer has been paid: the collection is done even if the paperwork is still closing.
        completed++;
        netGrams += Number(p.totals?.netWeightGrams || 0);
        payoutPaise += Number(p.totals?.totalAmount || 0);
      } else if (OPEN_PICKUP_STATUSES.includes(p.status)) {
        openJobs++;
      }
      if (p.scheduledDate === today && p.status !== PickupStatus.CANCELLED && p.status !== PickupStatus.FAILED) {
        todayJobs++;
      }
    }

    return {
      ...profile.toObject(),
      mobile: user?.mobile ?? null,
      stats: {
        totalAssigned: pickups.length,
        completed,
        openJobs,
        todayJobs,
        totalWeightKg: Number((netGrams / 1000).toFixed(2)),
        totalPayoutRupees: Number((payoutPaise / 100).toFixed(2)),
      },
    };
  }

  /** Switches the employee's duty on or off (the Duty button in the app header). */
  async setDuty(userId: string, onDuty: boolean): Promise<{ onDuty: boolean; dutyChangedAt: Date }> {
    const profile = await this.getProfile(userId);
    if (onDuty && profile.status !== EmployeeStatus.APPROVED) {
      throw new BadRequestException('Your account must be approved before you can go on duty.');
    }
    profile.onDuty = onDuty;
    profile.dutyChangedAt = new Date();
    await profile.save();
    if (this.outboxService) {
      await this.outboxService.createEvent('employee.duty_changed', {
        employeeProfileId: String(profile._id),
      });
    }
    return { onDuty: profile.onDuty, dutyChangedAt: profile.dutyChangedAt };
  }

  /**
   * Uploads an employee document with AES-256 encrypted identifier & masked string.
   */
  async uploadDocument(
    userId: string,
    dto: UploadEmployeeDocumentDto,
  ): Promise<EmployeeDocumentDocument> {
    const profile = await this.getProfile(userId);

    const identifierEnc = CryptoUtil.encryptAes256(dto.rawIdentifier);
    const identifierMasked = CryptoUtil.maskIdentifier(dto.rawIdentifier);

    // Close any previous active version of this docType
    await this.documentModel.updateMany(
      { employeeProfileId: profile._id.toString(), docType: dto.docType, isCurrent: true },
      { isCurrent: false },
    );

    const doc = await this.documentModel.create({
      employeeProfileId: profile._id.toString(),
      docType: dto.docType,
      identifierEnc,
      identifierMasked,
      fileUrl: dto.fileUrl,
      isCurrent: true,
      status: DocumentStatus.PENDING,
      expiresOn: dto.expiresOn ? new Date(dto.expiresOn) : null,
    });

    if (profile.status === EmployeeStatus.ONBOARDING) {
      profile.status = EmployeeStatus.PENDING_REVIEW;
      await profile.save();
    }

    return doc;
  }

  /**
   * Lists employee's own uploaded documents.
   */
  async getMyDocuments(userId: string): Promise<EmployeeDocumentDocument[]> {
    const profile = await this.getProfile(userId);
    return this.documentModel.find({
      employeeProfileId: profile._id.toString(),
      isCurrent: true,
    });
  }

  // --- Admin Operations ---

  async listPendingKyc(): Promise<EmployeeProfileDocument[]> {
    return this.profileModel.find({
      status: { $in: [EmployeeStatus.PENDING_REVIEW, EmployeeStatus.ONBOARDING] },
    });
  }

  /**
   * Bounded Admin employee directory backed by employee profiles, accounts and pickup assignments.
   * Duty is the employee-controlled switch; it is intentionally not inferred from account status,
   * login activity or assignment counts.
   */
  async employeeDirectory(query: {
    divisionId?: string;
    page?: string;
    limit?: string;
    q?: string;
    accountStatus?: string;
    employeeStatus?: string;
    role?: string;
    duty?: string;
    sort?: string;
  }, admin?: { userId: string; staffRole?: string }) {
    let divisionId = query.divisionId || 'all';
    const db = this.profileModel.db;
    if (admin && admin.staffRole !== 'SUPER_ADMIN') {
      const credential = await db.collection('admincredentials').findOne({ userId: new Types.ObjectId(admin.userId) });
      if (!credential?.divisionId) throw new ForbiddenException('Service Location access is not configured.');
      const assigned = await db.collection('divisions').findOne({ _id: credential.divisionId }, { projection: { operationalOwnerDivisionId: 1 } });
      const assignedOwnerId = assigned?.operationalOwnerDivisionId || credential.divisionId;
      if (divisionId !== 'all') {
        if (!Types.ObjectId.isValid(divisionId)) throw new BadRequestException('Invalid Service Location.');
        const selected = await db.collection('divisions').findOne({ _id: new Types.ObjectId(divisionId) }, { projection: { operationalOwnerDivisionId: 1 } });
        const selectedOwnerId = selected?.operationalOwnerDivisionId || new Types.ObjectId(divisionId);
        if (!selected || String(selectedOwnerId) !== String(assignedOwnerId)) throw new ForbiddenException('Service Location access is not configured.');
      }
      divisionId = String(assignedOwnerId);
    }
    if (divisionId !== 'all' && !/^[a-f\d]{24}$/i.test(divisionId)) throw new BadRequestException('Invalid Service Location.');
    let locationScope: Record<string, unknown> = {};
    if (divisionId !== 'all') {
      const requested = db
        ? await db.collection('divisions').findOne({ _id: new Types.ObjectId(divisionId) }, { projection: { _id: 1, isActive: 1, operationalOwnerDivisionId: 1 } })
        : null;
      if (db && !requested) throw new BadRequestException('Service Location no longer exists.');
      const ownerId = requested?.operationalOwnerDivisionId || requested?._id || new Types.ObjectId(divisionId);
      if (db && !(await db.collection('divisions').findOne({ _id: ownerId, isActive: true }, { projection: { _id: 1 } }))) throw new BadRequestException('Canonical Service Location is inactive or missing.');
      const aliases = db
        ? await db.collection('divisions').find({ operationalOwnerDivisionId: ownerId }).project({ _id: 1 }).toArray()
        : [];
      const locationIds = [ownerId, ...aliases.map((alias) => alias._id)];
      locationScope = locationIds.length === 1 ? { divisionId: ownerId } : { divisionId: { $in: locationIds } };
    }
    const page = Number(query.page ?? '1');
    const limit = Number(query.limit ?? '15');
    if (!Number.isInteger(page) || page < 1 || page > 10000 || !Number.isInteger(limit) || limit < 1 || limit > 100) {
      throw new BadRequestException('Invalid employee directory pagination.');
    }
    if ((query.q?.length ?? 0) > 80) throw new BadRequestException('Employee search is too long.');
    if (query.accountStatus && !Object.values(UserStatus).includes(query.accountStatus as UserStatus)) {
      throw new BadRequestException('Invalid employee account status.');
    }
    if (query.employeeStatus && !Object.values(EmployeeStatus).includes(query.employeeStatus as EmployeeStatus)) {
      throw new BadRequestException('Invalid employee profile status.');
    }
    if (query.role && query.role !== UserRole.EMPLOYEE) throw new BadRequestException('Invalid employee role.');
    if (query.duty && !['ON', 'OFF'].includes(query.duty)) throw new BadRequestException('Invalid duty status.');
    if (query.sort && !['name', 'joining-newest', 'joining-oldest', 'completed-desc'].includes(query.sort)) {
      throw new BadRequestException('Invalid employee sort.');
    }

    const today = new Date().toLocaleDateString('en-CA', { timeZone: BUSINESS_TIMEZONE });
    const todayStart = new Date(`${today}T00:00:00+05:30`);
    const tomorrowStart = new Date(todayStart.getTime() + 86_400_000);
    const dailyLimit = maxPickupsPerEmployeePerDay();
    const profileMatch: Record<string, unknown> = {
      ...locationScope,
      ...(query.employeeStatus ? { status: query.employeeStatus } : {}),
      ...(query.duty ? { onDuty: query.duty === 'ON' } : {}),
    };
    const pipeline: any[] = [
      { $match: profileMatch },
      { $lookup: { from: 'divisions', localField: 'divisionId', foreignField: '_id', as: 'primaryLocation' } },
      { $lookup: { from: 'divisions', let: { ownerId: { $arrayElemAt: ['$primaryLocation.operationalOwnerDivisionId', 0] } }, pipeline: [{ $match: { $expr: { $eq: ['$_id', '$$ownerId'] } } }, { $project: { name: 1, _id: 1 } }], as: 'operationalLocation' } },
      {
        $lookup: {
          from: 'users',
          localField: 'userId',
          foreignField: '_id',
          as: 'account',
        },
      },
      {
        $set: {
          accountStatus: { $ifNull: [{ $arrayElemAt: ['$account.status', 0] }, null] },
          mobile: { $ifNull: [{ $arrayElemAt: ['$account.mobile', 0] }, null] },
          accountRoles: { $ifNull: [{ $arrayElemAt: ['$account.roles', 0] }, []] },
        },
      },
      {
        $match: {
          ...(query.accountStatus ? { accountStatus: query.accountStatus } : {}),
          ...(query.role ? { accountRoles: query.role } : {}),
        },
      },
    ];
    if (query.q?.trim()) {
      const escaped = query.q.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      pipeline.push({
        $match: {
          $or: ['fullName', 'employeeCode', 'mobile'].map((field) => ({
            [field]: { $regex: escaped, $options: 'i' },
          })),
        },
      });
    }
    pipeline.push(
      {
        $lookup: {
          from: 'pickups',
          let: { profileId: { $toString: '$_id' } },
          pipeline: [
            { $match: { ...locationScope, $expr: { $eq: [{ $toString: '$assignment.employeeProfileId' }, '$$profileId'] } } },
            {
              $group: {
                _id: null,
                activeAssignments: { $sum: { $cond: [{ $in: ['$status', OPEN_PICKUP_STATUSES] }, 1, 0] } },
                completedPickups: { $sum: { $cond: [{ $eq: ['$status', PickupStatus.COMPLETED] }, 1, 0] } },
                completedToday: {
                  $sum: {
                    $cond: [
                      {
                        $and: [
                          { $eq: ['$status', PickupStatus.COMPLETED] },
                          { $gte: ['$timestamps.completedAt', todayStart] },
                          { $lt: ['$timestamps.completedAt', tomorrowStart] },
                        ],
                      },
                      1,
                      0,
                    ],
                  },
                },
                todayLoad: {
                  $sum: {
                    $cond: [
                      { $and: [{ $eq: ['$scheduledDate', today] }, { $in: ['$status', DAY_LOAD_STATUSES] }] },
                      1,
                      0,
                    ],
                  },
                },
              },
            },
          ],
          as: 'pickupMetrics',
        },
      },
      {
        $set: {
          activeAssignments: { $ifNull: [{ $arrayElemAt: ['$pickupMetrics.activeAssignments', 0] }, 0] },
          completedPickups: { $ifNull: [{ $arrayElemAt: ['$pickupMetrics.completedPickups', 0] }, 0] },
          completedToday: { $ifNull: [{ $arrayElemAt: ['$pickupMetrics.completedToday', 0] }, 0] },
          todayLoad: { $ifNull: [{ $arrayElemAt: ['$pickupMetrics.todayLoad', 0] }, 0] },
        },
      },
      {
        $facet: {
          summary: [
            {
              $group: {
                _id: null,
                total: { $sum: 1 },
                active: {
                  $sum: {
                    $cond: [{ $and: [{ $eq: ['$status', EmployeeStatus.APPROVED] }, { $eq: ['$accountStatus', UserStatus.ACTIVE] }] }, 1, 0],
                  },
                },
                onDuty: {
                  $sum: {
                    $cond: [{ $and: [{ $eq: ['$status', EmployeeStatus.APPROVED] }, { $eq: ['$accountStatus', UserStatus.ACTIVE] }, { $eq: ['$onDuty', true] }] }, 1, 0],
                  },
                },
                offDuty: {
                  $sum: {
                    $cond: [{ $and: [{ $eq: ['$status', EmployeeStatus.APPROVED] }, { $eq: ['$accountStatus', UserStatus.ACTIVE] }, { $ne: ['$onDuty', true] }] }, 1, 0],
                  },
                },
                currentlyAssigned: { $sum: { $cond: [{ $gt: ['$activeAssignments', 0] }, 1, 0] } },
                completedToday: { $sum: '$completedToday' },
              },
            },
          ],
          items: [
            {
              $sort:
                query.sort === 'name'
                  ? { fullName: 1, _id: 1 }
                  : query.sort === 'joining-oldest'
                    ? { createdAt: 1, _id: 1 }
                    : query.sort === 'completed-desc'
                      ? { completedPickups: -1, fullName: 1 }
                      : { createdAt: -1, _id: -1 },
            },
            { $skip: (page - 1) * limit },
            { $limit: limit },
            {
              $project: {
                _id: 0,
                id: { $toString: '$_id' },
                employeeCode: 1,
                fullName: 1,
                mobile: 1,
                role: { $literal: UserRole.EMPLOYEE },
                assignedArea: { $ifNull: [{ $arrayElemAt: ['$operationalLocation.name', 0] }, { $ifNull: [{ $arrayElemAt: ['$primaryLocation.name', 0] }, null] }] },
                operationalDivisionId: { $ifNull: [{ $arrayElemAt: ['$primaryLocation.operationalOwnerDivisionId', 0] }, '$divisionId'] },
                divisionId: 1,
                status: 1,
                accountStatus: 1,
                onDuty: { $eq: ['$onDuty', true] },
                dutyChangedAt: 1,
                activeAssignments: 1,
                completedPickups: 1,
                completedToday: 1,
                todayLoad: 1,
                dailyLimit: { $literal: dailyLimit },
                joinedAt: '$createdAt',
                vehicleType: 1,
                vehicleNumber: 1,
              },
            },
          ],
        },
      },
    );
    const [result] = await this.profileModel.aggregate(pipeline);
    const summary = result?.summary?.[0] ?? { total: 0, active: 0, onDuty: 0, offDuty: 0, currentlyAssigned: 0, completedToday: 0 };
    return { items: result?.items ?? [], total: summary.total, page, limit, summary, scope: { timezone: BUSINESS_TIMEZONE, date: today } };
  }

  async employeeOverview(profileId: string, includeHr = false) {
    if (!isValidObjectId(profileId)) throw new NotFoundException('Employee profile not found.');
    const profile = await this.profileModel.findById(profileId).lean();
    if (!profile) throw new NotFoundException('Employee profile not found.');
    const [account, assignments] = await Promise.all([
      this.userModel.findById(profile.userId).select('mobile status roles lastLoginAt').lean(),
      this.pickupModel
        ? this.pickupModel
            .find({ 'assignment.employeeProfileId': profileId, status: { $in: OPEN_PICKUP_STATUSES } })
            .select('pickupCode status scheduledDate timeSlotSnapshot.displayLabel addressSnapshot.city assignment.assignedAt')
            .sort({ scheduledDate: 1, 'timeSlotSnapshot.startTime': 1 })
            .limit(50)
            .lean()
        : Promise.resolve([]),
    ]);
    const today = new Date().toLocaleDateString('en-CA', { timeZone: BUSINESS_TIMEZONE });
    const todayLoad = this.pickupModel
      ? await this.pickupModel.countDocuments({
          'assignment.employeeProfileId': profileId,
          scheduledDate: today,
          status: { $in: DAY_LOAD_STATUSES },
        })
      : 0;
    return {
      id: String(profile._id),
      employeeCode: profile.employeeCode,
      fullName: profile.fullName,
      mobile: account?.mobile ?? null,
      role: UserRole.EMPLOYEE,
      status: profile.status,
      accountStatus: account?.status ?? null,
      onDuty: Boolean(profile.onDuty),
      dutyChangedAt: profile.dutyChangedAt ?? null,
      joinedAt: (profile as any).createdAt ?? null,
      vehicleType: profile.vehicleType ?? null,
      vehicleNumber: profile.vehicleNumber ?? null,
      assignedArea: null,
      hr: includeHr
        ? {
            dateOfBirth: profile.dateOfBirth ?? null,
            gender: profile.gender ?? null,
            approvedAt: profile.approvedAt ?? null,
            suspendedReason: profile.suspendedReason ?? null,
          }
        : null,
      activeAssignments: assignments,
      availability: {
        date: today,
        timezone: BUSINESS_TIMEZONE,
        todayLoad,
        dailyLimit: maxPickupsPerEmployeePerDay(),
        dutyEligible: profile.status === EmployeeStatus.APPROVED && account?.status === UserStatus.ACTIVE && Boolean(profile.onDuty),
      },
    };
  }

  private async assertEmployee(profileId: string) {
    if (!isValidObjectId(profileId)) throw new NotFoundException('Employee profile not found.');
    const profile = await this.profileModel.findById(profileId).lean();
    if (!profile) throw new NotFoundException('Employee profile not found.');
    return profile;
  }

  /** Distinct pickups ever associated with the employee, including preserved reassignment events. */
  private async employeePickupIds(profileId: string): Promise<string[]> {
    if (!this.pickupModel) return [];
    const [current, eventIds] = await Promise.all([
      this.pickupModel.distinct('_id', { 'assignment.employeeProfileId': profileId }),
      this.pickupEventModel
        ? this.pickupEventModel.distinct('pickupId', {
            $or: [
              { 'payload.employeeProfileId': profileId },
              { 'payload.previousEmployeeProfileId': profileId },
            ],
          })
        : Promise.resolve([]),
    ]);
    return [...new Set([...current, ...eventIds].map(String))];
  }

  async employeePerformance(profileId: string) {
    await this.assertEmployee(profileId);
    if (!this.pickupModel) throw new BadRequestException('Pickup reporting is unavailable.');
    const historicalIds = await this.employeePickupIds(profileId);
    const today = new Date().toLocaleDateString('en-CA', { timeZone: BUSINESS_TIMEZONE });
    const todayStart = new Date(`${today}T00:00:00+05:30`);
    const tomorrowStart = new Date(todayStart.getTime() + 86_400_000);
    const [row] = await this.pickupModel.aggregate([
      { $match: { 'assignment.employeeProfileId': new Types.ObjectId(profileId) } },
      {
        $group: {
          _id: null,
          completed: { $sum: { $cond: [{ $eq: ['$status', PickupStatus.COMPLETED] }, 1, 0] } },
          active: { $sum: { $cond: [{ $in: ['$status', OPEN_PICKUP_STATUSES] }, 1, 0] } },
          cancelled: { $sum: { $cond: [{ $eq: ['$status', PickupStatus.CANCELLED] }, 1, 0] } },
          netWeightGrams: {
            $sum: {
              $cond: [
                { $and: [{ $eq: ['$status', PickupStatus.COMPLETED] }, { $isNumber: '$totals.netWeightGrams' }] },
                '$totals.netWeightGrams',
                0,
              ],
            },
          },
          completedToday: {
            $sum: {
              $cond: [
                {
                  $and: [
                    { $eq: ['$status', PickupStatus.COMPLETED] },
                    { $gte: ['$timestamps.completedAt', todayStart] },
                    { $lt: ['$timestamps.completedAt', tomorrowStart] },
                  ],
                },
                1,
                0,
              ],
            },
          },
        },
      },
    ]);
    return {
      totalAssigned: historicalIds.length,
      completed: row?.completed ?? 0,
      active: row?.active ?? 0,
      cancelled: row?.cancelled ?? 0,
      totalScrapCollectedKg: Number(((row?.netWeightGrams ?? 0) / 1000).toFixed(2)),
      completedToday: row?.completedToday ?? 0,
      scope: {
        timezone: BUSINESS_TIMEZONE,
        date: today,
        attribution: 'Completion, cancellation and weight use the final/current employee assignment; total assigned uses distinct historical assignment records.',
      },
    };
  }

  async employeePickupHistory(
    profileId: string,
    query: { page?: string; limit?: string; q?: string; status?: string; from?: string; to?: string; sort?: string },
    includeFinancial: boolean,
  ) {
    await this.assertEmployee(profileId);
    if (!this.pickupModel) throw new BadRequestException('Pickup reporting is unavailable.');
    const page = Number(query.page ?? '1');
    const limit = Number(query.limit ?? '15');
    if (!Number.isInteger(page) || page < 1 || page > 1000 || !Number.isInteger(limit) || limit < 1 || limit > 50) {
      throw new BadRequestException('Invalid employee pickup pagination.');
    }
    if ((query.q?.length ?? 0) > 80) throw new BadRequestException('Pickup search is too long.');
    if (query.status && !Object.values(PickupStatus).includes(query.status as PickupStatus)) throw new BadRequestException('Invalid pickup status.');
    if (query.sort && !['scheduled-newest', 'scheduled-oldest', 'requested-newest', 'completed-newest'].includes(query.sort)) {
      throw new BadRequestException('Invalid pickup history sort.');
    }
    const validDate = (value?: string) => !value || /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value));
    if (!validDate(query.from) || !validDate(query.to) || query.from && query.to && query.from > query.to) {
      throw new BadRequestException('Invalid pickup date range.');
    }
    const ids = (await this.employeePickupIds(profileId)).filter(isValidObjectId).map((id) => new Types.ObjectId(id));
    if (!ids.length) return { items: [], total: 0, page, limit, paymentVisible: includeFinancial };
    const match: Record<string, unknown> = {
      _id: { $in: ids },
      ...(query.status ? { status: query.status } : {}),
      ...(query.from || query.to ? { scheduledDate: { ...(query.from ? { $gte: query.from } : {}), ...(query.to ? { $lte: query.to } : {}) } } : {}),
    };
    const pipeline: any[] = [
      { $match: match },
      { $lookup: { from: 'users', localField: 'customerId', foreignField: '_id', as: 'customerAccount' } },
      { $lookup: { from: 'customerprofiles', localField: 'customerId', foreignField: 'userId', as: 'customerProfile' } },
      ...(includeFinancial ? [{ $lookup: { from: 'settlements', localField: '_id', foreignField: 'pickupId', as: 'settlement' } }] : []),
      {
        $set: {
          customerName: { $ifNull: [{ $arrayElemAt: ['$customerProfile.fullName', 0] }, null] },
          customerMobile: { $ifNull: [{ $arrayElemAt: ['$customerAccount.mobile', 0] }, null] },
          isCurrentAssignment: { $eq: [{ $toString: '$assignment.employeeProfileId' }, profileId] },
          paymentStatus: includeFinancial ? { $ifNull: [{ $arrayElemAt: ['$settlement.status', 0] }, 'NOT_RECORDED'] } : { $literal: null },
        },
      },
    ];
    if (query.q?.trim()) {
      const escaped = query.q.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      pipeline.push({ $match: { $or: ['pickupCode', 'customerName', 'customerMobile'].map((field) => ({ [field]: { $regex: escaped, $options: 'i' } })) } });
    }
    const sort = query.sort === 'scheduled-oldest'
      ? { scheduledDate: 1, 'timeSlotSnapshot.startTime': 1, _id: 1 }
      : query.sort === 'requested-newest'
        ? { 'timestamps.requestedAt': -1, _id: -1 }
        : query.sort === 'completed-newest'
          ? { 'timestamps.completedAt': -1, _id: -1 }
          : { scheduledDate: -1, 'timeSlotSnapshot.startTime': -1, _id: -1 };
    pipeline.push({ $facet: {
      total: [{ $count: 'count' }],
      items: [
        { $sort: sort }, { $skip: (page - 1) * limit }, { $limit: limit },
        { $project: { _id: 0, id: { $toString: '$_id' }, pickupCode: 1, customerName: 1, customerMobile: 1, scheduledDate: 1, timeSlot: '$timeSlotSnapshot.displayLabel', status: 1, scrapWeightKg: { $cond: [{ $gt: ['$totals.netWeightGrams', 0] }, { $divide: ['$totals.netWeightGrams', 1000] }, null] }, assignment: { employeeProfileId: { $toString: '$assignment.employeeProfileId' }, employeeCode: '$assignment.employeeCode', employeeName: '$assignment.employeeName', assignedAt: '$assignment.assignedAt', relationship: { $cond: ['$isCurrentAssignment', 'CURRENT', 'FORMER'] } }, paymentStatus: 1 } },
      ],
    } });
    const [result] = await this.pickupModel.aggregate(pipeline);
    return { items: result?.items ?? [], total: result?.total?.[0]?.count ?? 0, page, limit, paymentVisible: includeFinancial };
  }

  async employeeActivity(profileId: string, pageValue?: string, limitValue?: string) {
    const profile = await this.assertEmployee(profileId);
    const page = Number(pageValue ?? '1');
    const limit = Number(limitValue ?? '15');
    if (!Number.isInteger(page) || page < 1 || page > 1000 || !Number.isInteger(limit) || limit < 1 || limit > 50) {
      throw new BadRequestException('Invalid employee activity pagination.');
    }
    if (!this.pickupEventModel) return { items: [], total: 0, page, limit, coverage: ['Pickup event reporting is unavailable.'] };
    const profileObjectId = new Types.ObjectId(profileId);
    const pipeline: any[] = [
      { $match: { $or: [
        { 'actor.userId': profile.userId },
        { 'payload.employeeProfileId': profileId },
        { 'payload.previousEmployeeProfileId': profileId },
      ] } },
      { $lookup: { from: 'pickups', localField: 'pickupId', foreignField: '_id', as: 'pickup' } },
      { $project: { source: { $literal: 'PICKUP' }, eventType: 1, occurredAt: 1, actor: 1, fromStatus: 1, toStatus: 1, pickupCode: { $arrayElemAt: ['$pickup.pickupCode', 0] }, details: '$payload' } },
      { $unionWith: { coll: 'auditlogs', pipeline: [
        { $match: { resource: 'employeeprofiles', resourceId: profileId } },
        { $project: { source: { $literal: 'PROFILE' }, eventType: '$action', occurredAt: '$createdAt', actor: { role: '$actorRole', userId: '$actorId' }, details: '$metadata' } },
      ] } },
      { $unionWith: { coll: 'employeeprofiles', pipeline: [
        { $match: { _id: profileObjectId, dutyChangedAt: { $ne: null } } },
        { $project: { source: { $literal: 'DUTY' }, eventType: { $literal: 'LAST_RECORDED_DUTY_CHANGE' }, occurredAt: '$dutyChangedAt', actor: { role: { $literal: 'EMPLOYEE' }, userId: '$userId', name: '$fullName' }, details: { onDuty: '$onDuty' } } },
      ] } },
      { $sort: { occurredAt: -1, _id: -1 } },
      { $facet: { total: [{ $count: 'count' }], items: [{ $skip: (page - 1) * limit }, { $limit: limit }] } },
    ];
    const [result] = await this.pickupEventModel.aggregate(pipeline);
    return { items: result?.items ?? [], total: result?.total?.[0]?.count ?? 0, page, limit, coverage: ['Duty history is not append-only; only the latest persisted duty change is available.', 'Employee profile edits are not separately audited by the current self-service workflow.'] };
  }

  async employeeAssignments(
    profileId: string,
    query: { page?: string; limit?: string; eventPage?: string; q?: string; view?: string },
  ) {
    const profile = await this.assertEmployee(profileId);
    if (!this.pickupModel) throw new BadRequestException('Pickup reporting is unavailable.');
    const page = Number(query.page ?? '1');
    const limit = Number(query.limit ?? '15');
    const eventPage = Number(query.eventPage ?? '1');
    if (!Number.isInteger(page) || page < 1 || page > 1000 || !Number.isInteger(limit) || limit < 1 || limit > 50 || !Number.isInteger(eventPage) || eventPage < 1 || eventPage > 1000) {
      throw new BadRequestException('Invalid assignment pagination.');
    }
    if ((query.q?.length ?? 0) > 80) throw new BadRequestException('Assignment search is too long.');
    const view = query.view ?? 'current';
    if (!['all', 'current', 'upcoming', 'in-progress', 'completed', 'cancelled', 'former'].includes(view)) {
      throw new BadRequestException('Invalid assignment view.');
    }
    const ids = (await this.employeePickupIds(profileId)).filter(isValidObjectId).map((id) => new Types.ObjectId(id));
    const today = new Date().toLocaleDateString('en-CA', { timeZone: BUSINESS_TIMEZONE });
    const todayStart = new Date(`${today}T00:00:00+05:30`);
    const tomorrowStart = new Date(todayStart.getTime() + 86_400_000);
    const dailyLimit = maxPickupsPerEmployeePerDay();
    if (!ids.length) return {
      items: [], total: 0, page, limit, events: { items: [], total: 0, page: eventPage, limit: 15 },
      summary: { totalAssigned: 0, currentAssigned: 0, upcoming: 0, inProgress: 0, completed: 0, cancelled: 0, todayAssigned: 0, todayScheduled: 0, completedToday: 0, dayLoad: 0, remainingCapacity: dailyLimit, collectedKg: 0, completionRate: null, completionRateDenominator: 0 },
      dailyCompletions: [], scope: { date: today, timezone: BUSINESS_TIMEZONE, completionRateDefinition: 'Completed / (completed + cancelled), using final/current assignment attribution.' },
    };
    const viewMatch: Record<string, unknown> = view === 'current'
      ? { isCurrentAssignment: true, status: { $in: OPEN_PICKUP_STATUSES } }
      : view === 'upcoming'
        ? { isCurrentAssignment: true, scheduledDate: { $gte: today }, status: { $in: OPEN_PICKUP_STATUSES } }
        : view === 'in-progress'
          ? { isCurrentAssignment: true, status: { $in: IN_PROGRESS_PICKUP_STATUSES } }
          : view === 'completed'
            ? { isCurrentAssignment: true, status: PickupStatus.COMPLETED }
            : view === 'cancelled'
              ? { isCurrentAssignment: true, status: PickupStatus.CANCELLED }
              : view === 'former'
                ? { isCurrentAssignment: false }
                : {};
    const itemPipeline: any[] = [{ $match: viewMatch }];
    if (query.q?.trim()) {
      const escaped = query.q.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      itemPipeline.push({ $match: { $or: ['pickupCode', 'customerName', 'customerMobile'].map((field) => ({ [field]: { $regex: escaped, $options: 'i' } })) } });
    }
    itemPipeline.push(
      { $sort: { scheduledDate: -1, 'timeSlotSnapshot.startTime': -1, _id: -1 } },
      { $skip: (page - 1) * limit },
      { $limit: limit },
      { $project: { _id: 0, id: { $toString: '$_id' }, pickupCode: 1, customerName: 1, customerMobile: 1, scheduledDate: 1, timeSlot: '$timeSlotSnapshot.displayLabel', status: 1, city: '$addressSnapshot.city', scrapWeightKg: { $cond: [{ $gt: ['$totals.netWeightGrams', 0] }, { $divide: ['$totals.netWeightGrams', 1000] }, null] }, isCurrentAssignment: 1, assignedAt: '$assignment.assignedAt', currentEmployeeName: '$assignment.employeeName', currentEmployeeCode: '$assignment.employeeCode' } },
    );
    const basePipeline: any[] = [
      { $match: { _id: { $in: ids } } },
      { $lookup: { from: 'users', localField: 'customerId', foreignField: '_id', as: 'customerAccount' } },
      { $lookup: { from: 'customerprofiles', localField: 'customerId', foreignField: 'userId', as: 'customerProfile' } },
      { $set: {
        customerName: { $ifNull: [{ $arrayElemAt: ['$customerProfile.fullName', 0] }, null] },
        customerMobile: { $ifNull: [{ $arrayElemAt: ['$customerAccount.mobile', 0] }, null] },
        isCurrentAssignment: { $eq: [{ $toString: '$assignment.employeeProfileId' }, profileId] },
      } },
      { $facet: {
        summary: [{ $group: {
          _id: null,
          totalAssigned: { $sum: 1 },
          currentAssigned: { $sum: { $cond: [{ $and: ['$isCurrentAssignment', { $in: ['$status', OPEN_PICKUP_STATUSES] }] }, 1, 0] } },
          upcoming: { $sum: { $cond: [{ $and: ['$isCurrentAssignment', { $gte: ['$scheduledDate', today] }, { $in: ['$status', OPEN_PICKUP_STATUSES] }] }, 1, 0] } },
          inProgress: { $sum: { $cond: [{ $and: ['$isCurrentAssignment', { $in: ['$status', IN_PROGRESS_PICKUP_STATUSES] }] }, 1, 0] } },
          completed: { $sum: { $cond: [{ $and: ['$isCurrentAssignment', { $eq: ['$status', PickupStatus.COMPLETED] }] }, 1, 0] } },
          cancelled: { $sum: { $cond: [{ $and: ['$isCurrentAssignment', { $eq: ['$status', PickupStatus.CANCELLED] }] }, 1, 0] } },
          todayAssigned: { $sum: { $cond: [{ $and: ['$isCurrentAssignment', { $gte: ['$assignment.assignedAt', todayStart] }, { $lt: ['$assignment.assignedAt', tomorrowStart] }] }, 1, 0] } },
          todayScheduled: { $sum: { $cond: [{ $and: ['$isCurrentAssignment', { $eq: ['$scheduledDate', today] }, { $in: ['$status', DAY_LOAD_STATUSES] }] }, 1, 0] } },
          completedToday: { $sum: { $cond: [{ $and: ['$isCurrentAssignment', { $eq: ['$status', PickupStatus.COMPLETED] }, { $gte: ['$timestamps.completedAt', todayStart] }, { $lt: ['$timestamps.completedAt', tomorrowStart] }] }, 1, 0] } },
          dayLoad: { $sum: { $cond: [{ $and: ['$isCurrentAssignment', { $eq: ['$scheduledDate', today] }, { $in: ['$status', DAY_LOAD_STATUSES] }] }, 1, 0] } },
          collectedGrams: { $sum: { $cond: [{ $and: ['$isCurrentAssignment', { $eq: ['$status', PickupStatus.COMPLETED] }, { $isNumber: '$totals.netWeightGrams' }] }, '$totals.netWeightGrams', 0] } },
        } }],
        total: [...(Object.keys(viewMatch).length ? [{ $match: viewMatch }] : []), ...(query.q?.trim() ? [{ $match: { $or: ['pickupCode', 'customerName', 'customerMobile'].map((field) => ({ [field]: { $regex: query.q!.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' } })) } }] : []), { $count: 'count' }],
        items: itemPipeline,
      } },
    ];
    const trendStart = new Date(todayStart.getTime() - 6 * 86_400_000);
    const [result, dailyCompletions, eventResult] = await Promise.all([
      this.pickupModel.aggregate(basePipeline),
      this.pickupModel.aggregate([
        { $match: { 'assignment.employeeProfileId': new Types.ObjectId(profileId), status: PickupStatus.COMPLETED, 'timestamps.completedAt': { $gte: trendStart, $lt: tomorrowStart } } },
        { $group: { _id: { $dateToString: { date: '$timestamps.completedAt', format: '%Y-%m-%d', timezone: BUSINESS_TIMEZONE } }, completed: { $sum: 1 } } },
        { $sort: { _id: 1 } },
        { $project: { _id: 0, date: '$_id', completed: 1 } },
      ]),
      this.pickupEventModel ? this.pickupEventModel.aggregate([
        { $match: { $and: [
          { $or: [
            { 'payload.employeeProfileId': profileId },
            { 'payload.previousEmployeeProfileId': profileId },
            { 'payload.employeeCode': profile.employeeCode },
          ] },
          { $or: [
            { toStatus: PickupStatus.ASSIGNED },
            { 'payload.action': { $in: ['UNASSIGNED', 'REASSIGNED'] } },
            { eventType: { $in: ['auto_assigned', 'ASSIGNMENT_REASSIGNED'] } },
          ] },
        ] } },
        { $lookup: { from: 'pickups', localField: 'pickupId', foreignField: '_id', as: 'pickup' } },
        { $project: { eventType: 1, occurredAt: 1, actor: 1, fromStatus: 1, toStatus: 1, pickupCode: { $arrayElemAt: ['$pickup.pickupCode', 0] }, action: { $ifNull: ['$payload.action', 'ASSIGNED'] }, reason: '$payload.reason', employeeName: '$payload.employeeName', previousEmployeeName: '$payload.previousEmployeeName' } },
        { $sort: { occurredAt: -1, _id: -1 } },
        { $facet: { total: [{ $count: 'count' }], items: [{ $skip: (eventPage - 1) * 15 }, { $limit: 15 }] } },
      ]) : Promise.resolve([]),
    ]);
    const row = result?.[0];
    const grouped = row?.summary?.[0] ?? { totalAssigned: ids.length, currentAssigned: 0, upcoming: 0, inProgress: 0, completed: 0, cancelled: 0, todayAssigned: 0, todayScheduled: 0, completedToday: 0, dayLoad: 0, collectedGrams: 0 };
    const denominator = grouped.completed + grouped.cancelled;
    const completionByDate = new Map<string, number>(dailyCompletions.map((item: { date: string; completed: number }) => [item.date, item.completed]));
    const sevenDayCompletions = Array.from({ length: 7 }, (_, index) => {
      const instant = new Date(trendStart.getTime() + index * 86_400_000);
      const date = instant.toLocaleDateString('en-CA', { timeZone: BUSINESS_TIMEZONE });
      return { date, completed: completionByDate.get(date) ?? 0 };
    });
    return {
      items: row?.items ?? [], total: row?.total?.[0]?.count ?? 0, page, limit,
      events: { items: eventResult?.[0]?.items ?? [], total: eventResult?.[0]?.total?.[0]?.count ?? 0, page: eventPage, limit: 15 },
      summary: { ...grouped, collectedKg: Number((grouped.collectedGrams / 1000).toFixed(2)), remainingCapacity: Math.max(0, dailyLimit - grouped.dayLoad), completionRate: denominator ? Number(((grouped.completed / denominator) * 100).toFixed(1)) : null, completionRateDenominator: denominator },
      dailyCompletions: sevenDayCompletions,
      scope: { date: today, timezone: BUSINESS_TIMEZONE, completionRateDefinition: 'Completed / (completed + cancelled), using final/current assignment attribution.' },
    };
  }

  /**
   * Employees for the admin screens, with live availability data:
   *  - isLoggedIn: has an active (not logged-out, not expired) session in the app
   *  - activeJobs: pickups still open with them
   *  - jobsByDate: pickups already given to them per scheduled day ("YYYY-MM-DD" -> count)
   *  - dailyLimit: pickups one employee can take in a day
   * An employee is free for an order when logged in AND has fewer than dailyLimit jobs on the
   * order's date. A busy day does not make them busy on other days.
   */
  async listAllEmployees(status?: string): Promise<any[]> {
    const query: any = status ? { status: status as EmployeeStatus } : {};
    const profiles = await this.profileModel.find(query).sort({ createdAt: -1 });
    if (profiles.length === 0) return [];

    const userIds = profiles.map((p) => String(p.userId));
    const profileIds = profiles.map((p) => String(p._id));
    const [users, loggedInIds, openPickups, dayLoadPickups] = await Promise.all([
      this.userModel.find({ _id: { $in: userIds } }).select('mobile lastLoginAt'),
      this.sessionModel
        ? this.sessionModel.distinct('userId', {
            userId: { $in: userIds },
            revokedAt: null,
            expiresAt: { $gt: new Date() },
          })
        : Promise.resolve([] as any[]),
      this.pickupModel
        ? this.pickupModel
            .find({ 'assignment.employeeProfileId': { $in: profileIds }, status: { $in: OPEN_PICKUP_STATUSES } })
            .select('assignment.employeeProfileId')
            .lean()
        : Promise.resolve([] as any[]),
      this.pickupModel
        ? this.pickupModel
            .find({ 'assignment.employeeProfileId': { $in: profileIds }, status: { $in: DAY_LOAD_STATUSES } })
            .select('assignment.employeeProfileId scheduledDate')
            .lean()
        : Promise.resolve([] as any[]),
    ]);

    const userById = new Map(users.map((u) => [String(u._id), u]));
    const loggedIn = new Set((loggedInIds as any[]).map(String));
    const jobsByProfile = new Map<string, number>();
    for (const p of openPickups as any[]) {
      const id = String(p.assignment?.employeeProfileId);
      jobsByProfile.set(id, (jobsByProfile.get(id) || 0) + 1);
    }

    const jobsByDateByProfile = new Map<string, Record<string, number>>();
    for (const p of dayLoadPickups as any[]) {
      const id = String(p.assignment?.employeeProfileId);
      const date = String(p.scheduledDate || '');
      if (!date) continue;
      const days = jobsByDateByProfile.get(id) ?? {};
      days[date] = (days[date] || 0) + 1;
      jobsByDateByProfile.set(id, days);
    }
    const dailyLimit = maxPickupsPerEmployeePerDay();

    return profiles.map((p) => {
      const user = userById.get(String(p.userId));
      return {
        _id: p._id,
        employeeCode: p.employeeCode,
        fullName: p.fullName,
        status: p.status,
        vehicleType: p.vehicleType ?? null,
        vehicleNumber: p.vehicleNumber ?? null,
        mobile: user?.mobile ?? null,
        lastLoginAt: user?.lastLoginAt ?? null,
        isLoggedIn: loggedIn.has(String(p.userId)),
        onDuty: Boolean((p as any).onDuty),
        activeJobs: jobsByProfile.get(String(p._id)) || 0,
        jobsByDate: jobsByDateByProfile.get(String(p._id)) ?? {},
        dailyLimit,
      };
    });
  }

  /**
   * Admin document review with mandatory audit logging.
   */
  async getEmployeeDocumentsForAdmin(
    profileId: string,
    adminUserId: string,
    ipAddress?: string,
  ): Promise<EmployeeDocumentDocument[]> {
    // Audit log this sensitive document inspection
    await this.auditLogModel.create({
      actorId: adminUserId,
      actorRole: 'ADMIN',
      action: 'VIEW_KYC_DOCUMENTS',
      resource: 'employeeprofiles',
      resourceId: profileId,
      ipAddress: ipAddress || null,
      metadata: { timestamp: new Date() },
    });

    return this.documentModel.find({ employeeProfileId: profileId, isCurrent: true });
  }

  async reviewDocument(
    docId: string,
    adminUserId: string,
    dto: ReviewDocumentDto,
  ): Promise<EmployeeDocumentDocument> {
    const doc = await this.documentModel.findById(docId);
    if (!doc) {
      throw new NotFoundException('Document not found');
    }

    doc.status = dto.status;
    doc.rejectionReason = dto.rejectionReason || null;
    doc.reviewedBy = adminUserId;
    doc.reviewedAt = new Date();
    await doc.save();

    if (dto.status === DocumentStatus.REJECTED && this.outboxService) {
      const profile = await this.profileModel.findById(doc.employeeProfileId);
      await this.outboxService.createEvent('employee.document_rejected', {
        employeeProfileId: doc.employeeProfileId,
        employeeUserId: profile?.userId,
        docType: doc.docType,
        rejectionReason: doc.rejectionReason,
      });
    }

    return doc;
  }

  /**
   * Admin approves an employee.
   * Enforces Rule 5.8: requires all required documents verified and not expired.
   */
  async approveEmployee(
    profileId: string,
    adminUserId: string,
  ): Promise<EmployeeProfileDocument> {
    const profile = await this.profileModel.findById(profileId);
    if (!profile) {
      throw new NotFoundException('Employee profile not found');
    }

    const docs = await this.documentModel.find({
      employeeProfileId: profileId,
      isCurrent: true,
    });

    const verifiedDocs = docs.filter((d) => d.status === DocumentStatus.VERIFIED);
    const hasAadhaar = verifiedDocs.some((d) => d.docType === DocType.AADHAAR);
    const hasLicense = verifiedDocs.some((d) => d.docType === DocType.DRIVING_LICENSE);
    const hasRC = verifiedDocs.some((d) => d.docType === DocType.VEHICLE_RC);

    if (!hasAadhaar || !hasLicense || !hasRC) {
      throw new BadRequestException(
        'Cannot approve employee: Aadhaar, Driving License, and Vehicle RC must all be verified.',
      );
    }

    const now = new Date();
    const hasExpired = verifiedDocs.some((d) => d.expiresOn && d.expiresOn < now);
    if (hasExpired) {
      throw new BadRequestException('Cannot approve employee: one or more required documents have expired.');
    }

    profile.status = EmployeeStatus.APPROVED;
    profile.approvedAt = now;
    profile.approvedBy = adminUserId;
    profile.suspendedReason = undefined;
    await profile.save();

    if (this.outboxService) {
      await this.outboxService.createEvent('employee.approved', {
        employeeProfileId: profile._id.toString(),
        employeeUserId: profile.userId,
        employeeCode: profile.employeeCode,
        fullName: profile.fullName,
      });
    }

    return profile;
  }

  async setEmployeeStatus(
    profileId: string,
    adminUserId: string,
    dto: ReviewEmployeeStatusDto,
  ): Promise<EmployeeProfileDocument> {
    const profile = await this.profileModel.findById(profileId);
    if (!profile) {
      throw new NotFoundException('Employee profile not found');
    }

    const priorStatus = profile.status;
    profile.status = dto.status;
    if (dto.status === EmployeeStatus.SUSPENDED) {
      profile.suspendedReason = dto.reason || 'Suspended by admin';
    }
    await profile.save();

    if (dto.status === EmployeeStatus.SUSPENDED || dto.status === EmployeeStatus.REJECTED) {
      if (this.sessionModel && profile.userId) {
        await this.sessionModel.updateMany(
          { userId: String(profile.userId), revokedAt: null },
          { $set: { revokedAt: new Date() } },
        );
      }
      await this.auditLogModel.create({
        actorId: adminUserId,
        actorRole: 'ADMIN',
        action: 'EMPLOYEE_SUSPENDED_OR_REJECTED',
        resource: 'employeeprofiles',
        resourceId: String(profile._id),
        metadata: { priorStatus, newStatus: dto.status, reason: dto.reason || profile.suspendedReason || null },
      });
      if (this.outboxService) {
        await this.outboxService.createEvent('employee.status_changed', {
          employeeProfileId: String(profile._id),
          employeeUserId: String(profile.userId),
          priorStatus,
          status: dto.status,
        });
      }
    }

    return profile;
  }
}
