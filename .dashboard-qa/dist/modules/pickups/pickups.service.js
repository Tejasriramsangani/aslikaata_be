var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __metadata = (this && this.__metadata) || function (k, v) {
    if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
};
var __param = (this && this.__param) || function (paramIndex, decorator) {
    return function (target, key) { decorator(target, key, paramIndex); }
};
var PickupsService_1;
import { Injectable, NotFoundException, BadRequestException, ForbiddenException, Logger, Optional, ServiceUnavailableException, } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, isValidObjectId } from 'mongoose';
import { DispatchPermission, ProductionDispatchPermission } from '../../common/security/dispatch-permission.js';
import { StaffRole } from '../../common/decorators/staff-access.decorator.js';
import { operationalPickupView } from './admin-pickup-projection.js';
import { Pickup } from './schemas/pickup.schema.js';
import { PickupEvent } from './schemas/pickup-event.schema.js';
import { PickupStatus } from './schemas/pickup-status.enum.js';
import { PickupQrToken } from './schemas/pickup-qr-token.schema.js';
import { PickupStateMachineService } from './pickup-state-machine.service.js';
import { SequenceService } from '../../common/database/sequence.service.js';
import { TransactionRunner } from '../../common/database/transaction-runner.js';
import { Address } from '../customers/schemas/address.schema.js';
import { CustomerProfile } from '../customers/schemas/customer-profile.schema.js';
import { User } from '../identity/schemas/user.schema.js';
import { TimeSlot } from '../catalog/schemas/time-slot.schema.js';
import { maxPickupsPerEmployeePerDay } from '../../common/utils/capacity.util.js';
import { MAX_PICKUP_PHOTOS, isTrustedPhotoUrl } from '../../common/utils/cloudinary.util.js';
import { WeightRange } from '../catalog/schemas/weight-range.schema.js';
import { EmployeeProfile, EmployeeStatus, } from '../employees/schemas/employee-profile.schema.js';
import { EmployeeDocument, DocumentStatus, } from '../employees/schemas/employee-document.schema.js';
import { CatalogService } from '../catalog/catalog.service.js';
import { CryptoUtil } from '../../common/utils/crypto.util.js';
import { WeightUtil } from '../../common/utils/weight.util.js';
import { CurrencyUtil } from '../../common/utils/currency.util.js';
import { OrderClassificationService } from '../routing/services/order-classification.service.js';
import { BulkAutoAssignService } from '../routing/services/bulk-auto-assign.service.js';
import { RouteRunsService } from '../routing/services/route-runs.service.js';
import { DivisionService } from '../routing/services/division.service.js';
import { AppSettingsService } from '../routing/services/app-settings.service.js';
import { HolidayService } from '../routing/services/holiday.service.js';
import { UserRole } from '../../common/decorators/roles.decorator.js';
import { OutboxService } from '../outbox/outbox.service.js';
import { DailyStatsService } from '../analytics/daily-stats.service.js';
import { Vehicle, VehicleStatus } from '../routing/schemas/vehicle.schema.js';
let PickupsService = PickupsService_1 = class PickupsService {
    pickupModel;
    qrTokenModel;
    addressModel;
    slotModel;
    weightRangeModel;
    employeeProfileModel;
    employeeDocModel;
    catalogService;
    stateMachine;
    sequenceService;
    outboxService;
    dailyStatsService;
    classificationService;
    bulkAutoAssignService;
    routeRunsService;
    divisionService;
    customerProfileModel;
    userModel;
    settingsService;
    holidayService;
    transactionRunner;
    pickupEventModel;
    dispatchPermission;
    vehicleModel;
    logger = new Logger(PickupsService_1.name);
    constructor(pickupModel, qrTokenModel, addressModel, slotModel, weightRangeModel, employeeProfileModel, employeeDocModel, catalogService, stateMachine, sequenceService, outboxService, dailyStatsService, classificationService, bulkAutoAssignService, routeRunsService, divisionService, customerProfileModel, userModel, settingsService, holidayService, transactionRunner, pickupEventModel, dispatchPermission, vehicleModel) {
        this.pickupModel = pickupModel;
        this.qrTokenModel = qrTokenModel;
        this.addressModel = addressModel;
        this.slotModel = slotModel;
        this.weightRangeModel = weightRangeModel;
        this.employeeProfileModel = employeeProfileModel;
        this.employeeDocModel = employeeDocModel;
        this.catalogService = catalogService;
        this.stateMachine = stateMachine;
        this.sequenceService = sequenceService;
        this.outboxService = outboxService;
        this.dailyStatsService = dailyStatsService;
        this.classificationService = classificationService;
        this.bulkAutoAssignService = bulkAutoAssignService;
        this.routeRunsService = routeRunsService;
        this.divisionService = divisionService;
        this.customerProfileModel = customerProfileModel;
        this.userModel = userModel;
        this.settingsService = settingsService;
        this.holidayService = holidayService;
        this.transactionRunner = transactionRunner;
        this.pickupEventModel = pickupEventModel;
        this.dispatchPermission = dispatchPermission;
        this.vehicleModel = vehicleModel;
    }
    async validateManualAssignmentVehicle(pickup, vehicleType, vehicleNumber, session) {
        if (!this.vehicleModel)
            throw new ServiceUnavailableException('Vehicle registry is unavailable.');
        if (!pickup.divisionId)
            throw new BadRequestException('Pickup has no Service Location allocation.');
        const registration = vehicleNumber.trim().toUpperCase();
        await this.sequenceService.getNextSequence(`vehicle-assignment:${registration}:${pickup.scheduledDate}`, 0, session);
        const vehicle = await this.vehicleModel.findOne({ registrationNumber: registration }).session(session);
        if (!vehicle)
            throw new BadRequestException('Selected vehicle is not registered.');
        if (vehicle.status !== VehicleStatus.ACTIVE)
            throw new BadRequestException('Selected vehicle is not active.');
        if (!vehicle.divisionId || String(vehicle.divisionId) !== String(pickup.divisionId)) {
            throw new BadRequestException('Selected vehicle belongs to a different Service Location.');
        }
        if (vehicle.vehicleType !== vehicleType.trim())
            throw new BadRequestException('Selected vehicle type does not match the registry.');
        const assigned = await this.pickupModel.find({
            _id: { $ne: pickup._id },
            scheduledDate: pickup.scheduledDate,
            'assignment.vehicleNumber': registration,
            status: { $nin: [PickupStatus.REQUESTED, PickupStatus.SCHEDULED, PickupStatus.CANCELLED, PickupStatus.FAILED] },
        }).select('estimatedWeightSnapshot.maxGrams').session(session);
        if (assigned.length >= vehicle.maxStops)
            throw new BadRequestException('Selected vehicle has reached its daily stop limit.');
        const estimates = [pickup, ...assigned].map((record) => record.estimatedWeightSnapshot?.maxGrams);
        if (estimates.some((grams) => !Number.isFinite(grams) || Number(grams) <= 0)) {
            throw new BadRequestException('Vehicle capacity cannot be verified without pickup weight estimates.');
        }
        const estimatedKg = estimates.reduce((sum, grams) => sum + Number(grams) / 1000, 0);
        if (estimatedKg > vehicle.capacityKg)
            throw new BadRequestException('Selected vehicle capacity would be exceeded.');
        return vehicle;
    }
    async withEmployeePhone(pickup) {
        const plain = typeof pickup.toObject === 'function' ? pickup.toObject() : pickup;
        const profileId = plain.assignment?.employeeProfileId;
        if (!profileId || plain.assignment.employeePhone || !this.userModel)
            return plain;
        const profile = await this.employeeProfileModel.findById(profileId).select('userId');
        const user = profile ? await this.userModel.findById(profile.userId).select('mobile') : null;
        return user?.mobile ? { ...plain, assignment: { ...plain.assignment, employeePhone: user.mobile } } : plain;
    }
    async withCustomerContact(pickups) {
        const ids = [...new Set(pickups.map((p) => String(p.customerId)).filter(Boolean))];
        const [profiles, users] = ids.length && this.customerProfileModel && this.userModel
            ? await Promise.all([
                this.customerProfileModel.find({ userId: { $in: ids } }).select('userId fullName'),
                this.userModel.find({ _id: { $in: ids } }).select('mobile'),
            ])
            : [[], []];
        const nameById = new Map(profiles.map((p) => [String(p.userId), p.fullName]));
        const phoneById = new Map(users.map((u) => [String(u._id), u.mobile]));
        return pickups.map((p) => ({
            ...(typeof p.toObject === 'function' ? p.toObject() : p),
            customerName: nameById.get(String(p.customerId)) || null,
            customerPhone: phoneById.get(String(p.customerId)) || null,
        }));
    }
    async requestPickup(customerId, dto, actor) {
        const address = (dto.addressId && isValidObjectId(dto.addressId))
            ? await this.addressModel.findOne({ _id: dto.addressId, userId: customerId })
            : null;
        if (!address)
            throw new BadRequestException('Select a valid pickup address.');
        if (!this.settingsService || !this.holidayService)
            throw new ServiceUnavailableException('Pickup scheduling is unavailable.');
        const requested = new Date(`${dto.scheduledDate}T00:00:00.000Z`);
        if (Number.isNaN(requested.getTime()) || requested.toISOString().slice(0, 10) !== dto.scheduledDate)
            throw new BadRequestException('Select a valid pickup date.');
        const days = await this.settingsService.getWorkingDays();
        if (!days.includes(requested.getUTCDay() || 7))
            throw new BadRequestException('Pickup service is closed on the selected day.');
        const division = this.divisionService ? await this.divisionService.findDivisionForAddress({ pincode: address.pincode, location: address.location }) : null;
        if (this.divisionService && !division)
            throw new BadRequestException('This pickup address is outside our configured service coverage.');
        if (await this.holidayService.isHoliday(dto.scheduledDate, undefined, division?._id?.toString()))
            throw new BadRequestException('Pickup service is closed on the selected holiday.');
        const slot = (dto.timeSlotId && isValidObjectId(dto.timeSlotId))
            ? await this.slotModel.findById(dto.timeSlotId)
            : null;
        if (!slot || !slot.isActive)
            throw new BadRequestException('Select an available pickup time slot.');
        const weightRange = (dto.estimatedWeightRangeId && isValidObjectId(dto.estimatedWeightRangeId))
            ? await this.weightRangeModel.findById(dto.estimatedWeightRangeId)
            : null;
        if (!weightRange || !weightRange.isActive)
            throw new BadRequestException('Select an available estimated weight range.');
        const activeCats = await this.catalogService.listCategories(true);
        const activeCatIdSet = new Set(activeCats.map((c) => c._id.toString()));
        const categoryIds = (dto.categoryIds || []).filter((id) => isValidObjectId(id) && activeCatIdSet.has(String(id)));
        if (!categoryIds.length || categoryIds.length !== (dto.categoryIds || []).length)
            throw new BadRequestException('Select valid scrap categories.');
        let requestedProductIds = [];
        if (dto.productIds !== undefined) {
            requestedProductIds = Array.from(new Set(dto.productIds.map(String)));
            if (!requestedProductIds.length || requestedProductIds.length !== dto.productIds.length) {
                throw new BadRequestException('Select valid scrap materials.');
            }
            const [activeProducts, activeRates] = await Promise.all([
                this.catalogService.listProducts(undefined, true),
                this.catalogService.getActiveRates(),
            ]);
            const productMap = new Map(activeProducts.map((product) => [product._id.toString(), product]));
            const ratedProductIds = new Set(activeRates.map((rate) => rate.productId.toString()));
            const selectedCategoryIds = new Set(categoryIds.map(String));
            const invalid = requestedProductIds.some((id) => {
                const product = productMap.get(id);
                return !product || !ratedProductIds.has(id) || !selectedCategoryIds.has(product.categoryId.toString());
            });
            if (invalid)
                throw new BadRequestException('One or more scrap materials are no longer available. Refresh the catalog and try again.');
        }
        const photoUrls = Array.from(new Set(dto.photoUrls ?? []));
        if (photoUrls.length > MAX_PICKUP_PHOTOS || !photoUrls.every((url) => isTrustedPhotoUrl(url))) {
            throw new BadRequestException(`Photos must be uploaded through the app (at most ${MAX_PICKUP_PHOTOS}). Please remove them and try again.`);
        }
        const pickupCode = await this.sequenceService.generatePickupCode(async (code) => !!(await this.pickupModel.exists({ pickupCode: code })));
        if (!this.transactionRunner)
            throw new ServiceUnavailableException('Pickup booking transactions are unavailable.');
        const resultPickup = await this.transactionRunner.runInTransaction(async (session) => {
            if (!session)
                throw new ServiceUnavailableException('Pickup booking transactions are unavailable.');
            await this.sequenceService.getNextSequence(`pickup-slot:${dto.scheduledDate}:${slot._id.toString()}`, 0, session);
            const bookedCount = await this.pickupModel.countDocuments({
                scheduledDate: dto.scheduledDate,
                timeSlotId: slot._id.toString(),
                status: { $nin: [PickupStatus.CANCELLED, PickupStatus.FAILED] },
            }).session(session);
            if (bookedCount >= slot.maxPickups)
                throw new BadRequestException('Selected time slot is fully booked for this date. Please choose another slot.');
            const [pickup] = await this.pickupModel.create([{
                    pickupCode,
                    divisionId: division?._id?.toString() || null,
                    pickupSize: dto.pickupSize ?? null,
                    customerId,
                    addressSnapshot: {
                        line1: address.line1,
                        line2: address.line2 || '',
                        houseNumber: address.houseNumber || '',
                        city: address.city,
                        state: address.state,
                        pincode: address.pincode,
                        location: address.location,
                        landmark: address.landmark || null,
                    },
                    scheduledDate: dto.scheduledDate,
                    timeSlotId: slot._id.toString(),
                    timeSlotSnapshot: {
                        startTime: slot.startTime,
                        endTime: slot.endTime,
                        displayLabel: slot.displayLabel,
                    },
                    estimatedWeightRangeId: weightRange._id.toString(),
                    estimatedWeightSnapshot: {
                        name: weightRange.name,
                        displayLabel: weightRange.displayLabel,
                        minGrams: weightRange.minGrams,
                        maxGrams: weightRange.maxGrams,
                    },
                    categories: categoryIds,
                    requestedProducts: requestedProductIds,
                    settlementPreference: dto.settlementPreference,
                    status: PickupStatus.REQUESTED,
                    preparation: {
                        tools: dto.tools || [],
                        remarks: dto.remarks || '',
                    },
                    photos: photoUrls.map((fileUrl) => ({ fileUrl, uploadedAt: new Date() })),
                    timestamps: {
                        requestedAt: new Date(),
                    },
                }], { session });
            let orderMeta = {
                orderType: 'BULK',
                limitKgApplied: 10,
                rangeMinKg: (weightRange.minGrams || 0) / 1000,
                rangeMaxKg: (weightRange.maxGrams || 0) / 1000,
                decidedAt: new Date(),
            };
            if (this.classificationService) {
                orderMeta = await this.classificationService.classify({
                    minGrams: weightRange.minGrams,
                    maxGrams: weightRange.maxGrams,
                });
            }
            pickup.orderMeta = orderMeta;
            pickup.unassigned = true;
            pickup.needsAdminReview = true;
            await pickup.save({ session });
            const scheduledPickup = await this.stateMachine.transition({
                pickup,
                toStatus: PickupStatus.SCHEDULED,
                actor: actor ?? { userId: customerId, role: 'SYSTEM', name: 'System Scheduler' },
                payload: {
                    bookedSlot: slot.displayLabel,
                    scheduledDate: dto.scheduledDate,
                    awaitAdminAssign: true,
                    orderType: orderMeta.orderType,
                },
                session,
            });
            if (this.outboxService) {
                await this.outboxService.createEvent('pickup.requested', {
                    pickupId: scheduledPickup._id.toString(),
                    pickupCode: scheduledPickup.pickupCode,
                    customerId: scheduledPickup.customerId,
                    scheduledDate: scheduledPickup.scheduledDate,
                    timeSlotId: scheduledPickup.timeSlotId,
                    orderType: orderMeta.orderType,
                    pincode: scheduledPickup.addressSnapshot?.pincode,
                }, session);
            }
            return scheduledPickup;
        });
        return resultPickup;
    }
    async updatePreparation(pickupId, customerId, dto) {
        if (!isValidObjectId(pickupId))
            throw new BadRequestException('Invalid pickup ID');
        const allowedTools = ['Cutting Tools', 'Ladder', 'Rope / Ties', 'Trolley', 'Gloves'];
        if (dto.tools !== undefined && (!Array.isArray(dto.tools) || dto.tools.length > 5 || dto.tools.some(tool => !allowedTools.includes(tool))))
            throw new BadRequestException('Invalid pickup requirements');
        if (dto.remarks !== undefined && (typeof dto.remarks !== 'string' || dto.remarks.length > 300))
            throw new BadRequestException('Remarks must be at most 300 characters');
        const update = async (session) => {
            const query = this.pickupModel.findOne({ _id: pickupId, customerId });
            const pickup = await (session ? query.session(session) : query);
            if (!pickup)
                throw new NotFoundException('Pickup not found');
            if (![PickupStatus.REQUESTED, PickupStatus.SCHEDULED, PickupStatus.ASSIGNED, PickupStatus.ON_THE_WAY, PickupStatus.ARRIVED, PickupStatus.VERIFIED].includes(pickup.status))
                throw new BadRequestException('Pickup instructions can no longer be changed');
            const before = { tools: [...(pickup.preparation?.tools || [])], remarks: pickup.preparation?.remarks || '' };
            if (!pickup.preparation)
                pickup.preparation = { tools: [], remarks: '' };
            if (dto.tools !== undefined)
                pickup.preparation.tools = Array.from(new Set(dto.tools));
            if (dto.remarks !== undefined)
                pickup.preparation.remarks = dto.remarks;
            if (dto.photoUrls?.length) {
                if (pickup.photos.length + dto.photoUrls.length > MAX_PICKUP_PHOTOS || !dto.photoUrls.every(isTrustedPhotoUrl))
                    throw new BadRequestException('Invalid pickup photos');
                pickup.photos.push(...dto.photoUrls.map(fileUrl => ({ fileUrl, uploadedAt: new Date() })));
            }
            await pickup.save(session ? { session } : undefined);
            if (this.pickupEventModel && (JSON.stringify(before) !== JSON.stringify(pickup.preparation) || dto.photoUrls?.length)) {
                await this.pickupEventModel.create([{
                        pickupId: pickup._id.toString(), eventType: 'PREPARATION_UPDATED', fromStatus: pickup.status, toStatus: pickup.status,
                        actor: { userId: customerId, role: UserRole.CUSTOMER }, payload: { before, after: { tools: [...pickup.preparation.tools], remarks: pickup.preparation.remarks } },
                    }], session ? { session } : {});
            }
            return pickup;
        };
        return this.transactionRunner ? this.transactionRunner.runInTransaction(session => update(session)) : update();
    }
    async reschedulePickup(pickupId, customerId, dto) {
        const pickup = await this.pickupModel.findOne({ _id: pickupId, customerId });
        if (!pickup) {
            throw new NotFoundException('Pickup not found');
        }
        return this.applyReschedule(pickup, dto, 'CUSTOMER');
    }
    async adminReschedulePickup(pickupId, adminUserId, dto) {
        const pickup = await this.pickupModel.findById(pickupId);
        if (!pickup) {
            throw new NotFoundException('Pickup not found');
        }
        return this.applyReschedule(pickup, dto, 'ADMIN', adminUserId);
    }
    async applyReschedule(pickup, dto, actor, adminUserId) {
        const lockedStatuses = [
            PickupStatus.ON_THE_WAY,
            PickupStatus.ARRIVED,
            PickupStatus.VERIFIED,
            PickupStatus.IN_PROGRESS,
            PickupStatus.CUSTOMER_CONFIRMED,
            PickupStatus.SETTLED,
            PickupStatus.COMPLETED,
            PickupStatus.CANCELLED,
            PickupStatus.FAILED,
        ];
        if (lockedStatuses.includes(pickup.status)) {
            throw new BadRequestException(`Cannot reschedule pickup in ${pickup.status} status`);
        }
        if (!this.transactionRunner || !this.settingsService || !this.holidayService)
            throw new ServiceUnavailableException('Pickup scheduling is unavailable.');
        const requested = new Date(`${dto.scheduledDate}T00:00:00.000Z`);
        if (Number.isNaN(requested.getTime()) || requested.toISOString().slice(0, 10) !== dto.scheduledDate)
            throw new BadRequestException('Select a valid pickup date.');
        if (!(await this.settingsService.getWorkingDays()).includes(requested.getUTCDay() || 7))
            throw new BadRequestException('Pickup service is closed on the selected day.');
        const division = this.divisionService ? await this.divisionService.findDivisionForAddress(pickup.addressSnapshot) : null;
        if (await this.holidayService.isHoliday(dto.scheduledDate, undefined, division?._id?.toString()))
            throw new BadRequestException('Pickup service is closed on the selected holiday.');
        const slotId = dto.timeSlotId || String(pickup.timeSlotId);
        if (!isValidObjectId(slotId))
            throw new BadRequestException('Select a valid pickup time slot.');
        return this.transactionRunner.runInTransaction(async (session) => {
            if (!session)
                throw new ServiceUnavailableException('Pickup scheduling is unavailable.');
            await this.sequenceService.getNextSequence(`pickup-slot:${dto.scheduledDate}:${slotId}`, 0, session);
            const latest = await this.pickupModel.findById(pickup._id).session(session);
            if (!latest)
                throw new NotFoundException('Pickup not found');
            if (lockedStatuses.includes(latest.status))
                throw new BadRequestException(`Cannot reschedule pickup in ${latest.status} status`);
            if (actor === 'CUSTOMER' && String(latest.customerId) !== String(pickup.customerId))
                throw new ForbiddenException('Access denied');
            if (!dto.timeSlotId && String(latest.timeSlotId) !== slotId)
                throw new BadRequestException('Pickup slot changed. Please refresh and try again.');
            pickup = latest;
            const slot = await this.slotModel.findById(slotId).session(session);
            if (!slot || !slot.isActive)
                throw new BadRequestException('Select an available pickup time slot.');
            const booked = await this.pickupModel.countDocuments({ _id: { $ne: pickup._id }, scheduledDate: dto.scheduledDate, timeSlotId: slotId, status: { $nin: [PickupStatus.CANCELLED, PickupStatus.FAILED] } }).session(session);
            if (booked >= slot.maxPickups)
                throw new BadRequestException('Selected time slot is fully booked for this date. Please choose another slot.');
            pickup.scheduledDate = dto.scheduledDate;
            pickup.timeSlotId = slot._id.toString();
            pickup.timeSlotSnapshot = { startTime: slot.startTime, endTime: slot.endTime, displayLabel: slot.displayLabel };
            if (pickup.status === PickupStatus.REQUESTED ||
                pickup.status === PickupStatus.SCHEDULED) {
                pickup.unassigned = true;
                pickup.needsAdminReview = true;
            }
            if (!pickup.timestamps.scheduledAt) {
                pickup.timestamps.scheduledAt = new Date();
            }
            await pickup.save({ session });
            if (this.outboxService) {
                await this.outboxService.createEvent('pickup.status_changed', {
                    pickupId: pickup._id.toString(),
                    pickupCode: pickup.pickupCode,
                    customerId: pickup.customerId.toString(),
                    status: pickup.status,
                    scheduledDate: pickup.scheduledDate,
                    timeSlot: pickup.timeSlotSnapshot?.displayLabel,
                    action: 'RESCHEDULED',
                    actor,
                    adminUserId,
                    reason: dto.reason || '',
                }, session);
            }
            return pickup;
        });
    }
    async updateCategories(pickupId, customerId, dto) {
        const pickup = await this.pickupModel.findOne({ _id: pickupId, customerId });
        if (!pickup) {
            throw new NotFoundException('Pickup not found');
        }
        const lockedStatuses = [
            PickupStatus.VERIFIED,
            PickupStatus.IN_PROGRESS,
            PickupStatus.CUSTOMER_CONFIRMED,
            PickupStatus.SETTLED,
            PickupStatus.COMPLETED,
            PickupStatus.CANCELLED,
            PickupStatus.FAILED,
        ];
        if (lockedStatuses.includes(pickup.status)) {
            throw new BadRequestException(`Cannot modify categories in ${pickup.status} status`);
        }
        const validCategoryIds = (dto.categoryIds || []).filter((id) => isValidObjectId(id));
        if (validCategoryIds.length > 0) {
            pickup.categories = validCategoryIds;
        }
        await pickup.save();
        return pickup;
    }
    async assignPickup(pickupId, adminUserId, dto) {
        await (this.dispatchPermission ?? new ProductionDispatchPermission()).assertAllowed('assignment', { pickupId, adminUserId, employeeProfileId: dto.employeeProfileId });
        if (!this.transactionRunner)
            throw new ServiceUnavailableException('Pickup assignment transactions are unavailable.');
        return this.transactionRunner.runInTransaction(async (session) => {
            if (!session)
                throw new ServiceUnavailableException('Pickup assignment transactions are unavailable.');
            const initial = await this.pickupModel.findById(pickupId).session(session);
            if (!initial)
                throw new NotFoundException('Pickup not found');
            if (![PickupStatus.REQUESTED, PickupStatus.SCHEDULED].includes(initial.status) || initial.assignment?.employeeProfileId) {
                throw new BadRequestException(initial.assignment?.employeeProfileId
                    ? 'Pickup is already assigned. Use reassignment to change the assigned employee.'
                    : `Cannot assign pickup in ${initial.status} status. Only unassigned REQUESTED or SCHEDULED pickups can be assigned.`);
            }
            await this.sequenceService.getNextSequence(`employee-assignment:${dto.employeeProfileId}:${initial.scheduledDate}`, 0, session);
            const pickup = await this.pickupModel.findById(pickupId).session(session);
            if (!pickup) {
                throw new NotFoundException('Pickup not found');
            }
            if (![PickupStatus.REQUESTED, PickupStatus.SCHEDULED].includes(pickup.status) || pickup.assignment?.employeeProfileId) {
                throw new BadRequestException(pickup.assignment?.employeeProfileId
                    ? 'Pickup was already assigned by another session. Refresh and try again.'
                    : `Pickup changed to ${pickup.status} status. Refresh and try again.`);
            }
            const employee = await this.employeeProfileModel.findById(dto.employeeProfileId).session(session);
            if (!employee) {
                throw new NotFoundException('Employee profile not found');
            }
            if (employee.status !== EmployeeStatus.APPROVED) {
                throw new BadRequestException(`Cannot assign employee: status is ${employee.status}. Only APPROVED employees can be assigned.`);
            }
            if (!employee.onDuty)
                throw new BadRequestException('Cannot assign employee: they are currently off duty.');
            if (!pickup.divisionId || !employee.divisionId || String(pickup.divisionId) !== String(employee.divisionId)) {
                throw new BadRequestException('The employee is allocated to a different Service Location.');
            }
            const activeDocs = await this.employeeDocModel.find({
                employeeProfileId: dto.employeeProfileId,
                isCurrent: true,
                status: DocumentStatus.VERIFIED,
            }).session(session);
            const now = new Date();
            const hasExpired = activeDocs.some((d) => d.expiresOn && d.expiresOn < now);
            if (hasExpired) {
                throw new BadRequestException('Cannot assign employee: one or more required documents have expired.');
            }
            const dailyLimit = maxPickupsPerEmployeePerDay();
            const alreadyThatDay = await this.pickupModel.countDocuments({
                _id: { $ne: pickup._id },
                'assignment.employeeProfileId': employee._id.toString(),
                scheduledDate: pickup.scheduledDate,
                status: {
                    $in: [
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
                        PickupStatus.COMPLETED,
                    ],
                },
            }).session(session);
            if (alreadyThatDay >= dailyLimit) {
                throw new BadRequestException(`${employee.fullName} already has ${alreadyThatDay} pickups on ${pickup.scheduledDate} (limit ${dailyLimit} per day). Choose another employee or reschedule the order.`);
            }
            if (pickup.timeSlotId) {
                const slotBookings = await this.pickupModel.countDocuments({
                    _id: { $ne: pickup._id },
                    'assignment.employeeProfileId': employee._id.toString(),
                    scheduledDate: pickup.scheduledDate,
                    timeSlotId: pickup.timeSlotId,
                    status: {
                        $in: [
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
                            PickupStatus.COMPLETED,
                        ],
                    },
                }).session(session);
                if (slotBookings >= 2) {
                    throw new BadRequestException(`${employee.fullName} already has ${slotBookings} pickups scheduled in this time slot on ${pickup.scheduledDate}. Choose another employee or reschedule the order.`);
                }
            }
            const vehicle = await this.validateManualAssignmentVehicle(pickup, dto.vehicleType, dto.vehicleNumber, session);
            pickup.assignment = {
                employeeProfileId: employee._id.toString(),
                employeeCode: employee.employeeCode,
                employeeName: employee.fullName,
                vehicleType: vehicle.vehicleType,
                vehicleNumber: vehicle.registrationNumber,
                assignedAt: now,
                assignedBy: adminUserId,
                method: 'ADMIN',
            };
            pickup.unassigned = false;
            const assignedPickup = await this.stateMachine.transition({
                pickup,
                toStatus: PickupStatus.ASSIGNED,
                actor: { userId: adminUserId, role: UserRole.ADMIN, name: 'Operations Admin' },
                payload: {
                    employeeCode: employee.employeeCode,
                    employeeName: employee.fullName,
                    vehicleNumber: vehicle.registrationNumber,
                },
                session,
            });
            if (this.outboxService) {
                await this.outboxService.createEvent('pickup.assigned', {
                    pickupId: assignedPickup._id.toString(),
                    pickupCode: assignedPickup.pickupCode,
                    customerId: assignedPickup.customerId,
                    employeeUserId: employee.userId,
                    employeeProfileId: employee._id.toString(),
                }, session);
            }
            return assignedPickup;
        });
    }
    async unassignPickup(pickupId, adminUserId, reason) {
        if (typeof reason !== 'string' || !reason.trim() || reason.trim().length > 300)
            throw new BadRequestException('A reason is required to remove an assignment.');
        await (this.dispatchPermission ?? new ProductionDispatchPermission()).assertAllowed('unassignment', { pickupId, adminUserId });
        if (!this.transactionRunner)
            throw new ServiceUnavailableException('Pickup assignment transactions are unavailable.');
        return this.transactionRunner.runInTransaction(async (session) => {
            if (!session)
                throw new ServiceUnavailableException('Pickup assignment transactions are unavailable.');
            const pickup = await this.pickupModel.findById(pickupId).session(session);
            if (!pickup)
                throw new NotFoundException('Pickup not found');
            if (pickup.status !== PickupStatus.ASSIGNED || !pickup.assignment?.employeeProfileId)
                throw new BadRequestException('Only an assigned pickup that has not started can be unassigned.');
            const previousEmployeeId = String(pickup.assignment.employeeProfileId);
            await this.sequenceService.getNextSequence(`employee-assignment:${previousEmployeeId}:${pickup.scheduledDate}`, 0, session);
            pickup.assignment = null;
            pickup.unassigned = true;
            pickup.needsAdminReview = true;
            return this.stateMachine.transition({ pickup, toStatus: PickupStatus.SCHEDULED, actor: { userId: adminUserId, role: UserRole.ADMIN, name: 'Operations Admin' }, reason: reason.trim(), payload: { previousEmployeeProfileId: previousEmployeeId, action: 'UNASSIGNED' }, session });
        });
    }
    async reassignPickup(pickupId, adminUserId, dto) {
        await (this.dispatchPermission ?? new ProductionDispatchPermission()).assertAllowed('reassignment', { pickupId, adminUserId, employeeProfileId: dto.employeeProfileId });
        if (!this.transactionRunner)
            throw new ServiceUnavailableException('Pickup assignment transactions are unavailable.');
        if (!dto.reason?.trim() || dto.reason.trim().length > 300)
            throw new BadRequestException('A reason of up to 300 characters is required.');
        return this.transactionRunner.runInTransaction(async (session) => {
            if (!session)
                throw new ServiceUnavailableException('Pickup assignment transactions are unavailable.');
            const initial = await this.pickupModel.findById(pickupId).session(session);
            if (!initial)
                throw new NotFoundException('Pickup not found');
            if (initial.status !== PickupStatus.ASSIGNED || !initial.assignment?.employeeProfileId) {
                throw new BadRequestException('Only an assigned pickup that has not started can be reassigned.');
            }
            const previousEmployeeId = String(initial.assignment.employeeProfileId);
            const nextEmployeeId = String(dto.employeeProfileId);
            if (!isValidObjectId(nextEmployeeId))
                throw new BadRequestException('Employee profile ID is invalid.');
            if (previousEmployeeId === nextEmployeeId)
                throw new BadRequestException('Choose a different employee for reassignment.');
            for (const employeeId of [previousEmployeeId, nextEmployeeId].sort()) {
                await this.sequenceService.getNextSequence(`employee-assignment:${employeeId}:${initial.scheduledDate}`, 0, session);
            }
            const pickup = await this.pickupModel.findById(pickupId).session(session);
            if (!pickup)
                throw new NotFoundException('Pickup not found');
            if (pickup.status !== PickupStatus.ASSIGNED || String(pickup.assignment?.employeeProfileId || '') !== previousEmployeeId) {
                throw new BadRequestException('Pickup assignment changed. Refresh and try again.');
            }
            const employee = await this.employeeProfileModel.findById(nextEmployeeId).session(session);
            if (!employee)
                throw new NotFoundException('Employee profile not found');
            if (employee.status !== EmployeeStatus.APPROVED)
                throw new BadRequestException(`Cannot assign employee: status is ${employee.status}. Only APPROVED employees can be assigned.`);
            if (!employee.onDuty)
                throw new BadRequestException('Cannot assign employee: they are currently off duty.');
            if (!pickup.divisionId || !employee.divisionId || String(pickup.divisionId) !== String(employee.divisionId)) {
                throw new BadRequestException('The employee is allocated to a different Service Location.');
            }
            const activeDocs = await this.employeeDocModel.find({ employeeProfileId: nextEmployeeId, isCurrent: true, status: DocumentStatus.VERIFIED }).session(session);
            if (activeDocs.some((document) => document.expiresOn && document.expiresOn < new Date())) {
                throw new BadRequestException('Cannot assign employee: one or more required documents have expired.');
            }
            const activeStatuses = [PickupStatus.ASSIGNED, PickupStatus.ON_THE_WAY, PickupStatus.ARRIVED, PickupStatus.VERIFIED, PickupStatus.IN_PROGRESS, PickupStatus.MEASURED, PickupStatus.SUMMARY_READY, PickupStatus.CUSTOMER_CONFIRMED, PickupStatus.PAYMENT_PENDING, PickupStatus.SETTLED, PickupStatus.OTP_VERIFIED, PickupStatus.INVOICED, PickupStatus.COMPLETED];
            const alreadyThatDay = await this.pickupModel.countDocuments({
                _id: { $ne: pickup._id },
                'assignment.employeeProfileId': nextEmployeeId,
                scheduledDate: pickup.scheduledDate,
                status: { $in: activeStatuses },
            }).session(session);
            const dailyLimit = maxPickupsPerEmployeePerDay();
            if (alreadyThatDay >= dailyLimit)
                throw new BadRequestException(`${employee.fullName} already has ${alreadyThatDay} pickups on ${pickup.scheduledDate} (limit ${dailyLimit} per day). Choose another employee or reschedule the order.`);
            if (pickup.timeSlotId) {
                const slotBookings = await this.pickupModel.countDocuments({
                    _id: { $ne: pickup._id },
                    'assignment.employeeProfileId': nextEmployeeId,
                    scheduledDate: pickup.scheduledDate,
                    timeSlotId: pickup.timeSlotId,
                    status: { $in: activeStatuses },
                }).session(session);
                if (slotBookings >= 2) {
                    throw new BadRequestException(`${employee.fullName} already has ${slotBookings} pickups scheduled in this time slot on ${pickup.scheduledDate}. Choose another employee or reschedule the order.`);
                }
            }
            const vehicle = await this.validateManualAssignmentVehicle(pickup, dto.vehicleType, dto.vehicleNumber, session);
            pickup.assignment = {
                employeeProfileId: employee._id.toString(),
                employeeCode: employee.employeeCode,
                employeeName: employee.fullName,
                vehicleType: vehicle.vehicleType,
                vehicleNumber: vehicle.registrationNumber,
                assignedAt: new Date(),
                assignedBy: adminUserId,
                method: 'ADMIN',
            };
            await pickup.save({ session });
            if (!this.pickupEventModel)
                throw new ServiceUnavailableException('Pickup assignment history is unavailable.');
            await this.pickupEventModel.create([{
                    pickupId: pickup._id.toString(), eventType: 'ASSIGNMENT_REASSIGNED', fromStatus: PickupStatus.ASSIGNED, toStatus: PickupStatus.ASSIGNED,
                    actor: { userId: adminUserId, role: UserRole.ADMIN, name: 'Operations Admin' },
                    payload: {
                        action: 'REASSIGNED', reason: dto.reason.trim(),
                        previousEmployeeProfileId: previousEmployeeId, previousEmployeeName: initial.assignment.employeeName,
                        employeeProfileId: employee._id.toString(), employeeName: employee.fullName, employeeCode: employee.employeeCode,
                        vehicleNumber: vehicle.registrationNumber,
                    },
                }], { session });
            if (this.outboxService) {
                await this.outboxService.createEvent('pickup.assigned', {
                    pickupId: pickup._id.toString(), pickupCode: pickup.pickupCode, customerId: pickup.customerId,
                    employeeUserId: employee.userId, employeeProfileId: employee._id.toString(),
                    previousEmployeeProfileId: previousEmployeeId, reassigned: true,
                }, session);
            }
            return pickup;
        });
    }
    async startJourney(pickupId, employeeUserId) {
        const employee = await this.employeeProfileModel.findOne({ userId: employeeUserId });
        if (!employee) {
            throw new NotFoundException('Employee profile not found');
        }
        const pickup = await this.pickupModel.findById(pickupId);
        if (!pickup) {
            throw new NotFoundException('Pickup not found');
        }
        return this.stateMachine.transition({
            pickup,
            toStatus: PickupStatus.ON_THE_WAY,
            actor: {
                userId: employeeUserId,
                role: UserRole.EMPLOYEE,
                name: employee.fullName,
            },
            payload: { employeeProfileId: employee._id.toString() },
        });
    }
    async markArrived(pickupId, employeeUserId) {
        const employee = await this.employeeProfileModel.findOne({ userId: employeeUserId });
        if (!employee) {
            throw new NotFoundException('Employee profile not found');
        }
        const pickup = await this.pickupModel.findById(pickupId);
        if (!pickup) {
            throw new NotFoundException('Pickup not found');
        }
        return this.stateMachine.transition({
            pickup,
            toStatus: PickupStatus.ARRIVED,
            actor: {
                userId: employeeUserId,
                role: UserRole.EMPLOYEE,
                name: employee.fullName,
            },
            payload: { employeeProfileId: employee._id.toString() },
        });
    }
    async generateQrToken(pickupId, customerId) {
        const pickup = await this.pickupModel.findOne({ _id: pickupId, customerId });
        if (!pickup) {
            throw new NotFoundException('Pickup not found');
        }
        const validStatuses = [PickupStatus.ASSIGNED, PickupStatus.ON_THE_WAY, PickupStatus.ARRIVED];
        if (!validStatuses.includes(pickup.status)) {
            throw new BadRequestException(`QR token cannot be generated for pickup with status ${pickup.status}. Employee must be assigned or en route.`);
        }
        const rawToken = `AK-QR-${CryptoUtil.generateRandomToken(20)}-${Date.now()}`;
        const tokenHash = CryptoUtil.hashSha256(rawToken, pickup._id.toString());
        const expiresAt = new Date(Date.now() + 30 * 60 * 1000);
        await this.qrTokenModel.updateMany({ pickupId, usedAt: null }, { usedAt: new Date(0) });
        await this.qrTokenModel.create({
            pickupId,
            tokenHash,
            expiresAt,
        });
        return {
            qrToken: rawToken,
            expiresAt,
            pickupCode: pickup.pickupCode,
        };
    }
    async verifyQrToken(pickupId, employeeUserId, dto) {
        const employee = await this.employeeProfileModel.findOne({ userId: employeeUserId });
        if (!employee) {
            throw new NotFoundException('Employee profile not found');
        }
        const pickup = await this.pickupModel.findById(pickupId);
        if (!pickup) {
            throw new NotFoundException('Pickup not found');
        }
        if (!pickup.assignment?.employeeProfileId || String(pickup.assignment.employeeProfileId) !== String(employee._id)) {
            throw new ForbiddenException('Access denied');
        }
        if (pickup.status !== PickupStatus.ARRIVED) {
            throw new BadRequestException(`Cannot verify QR token: pickup must be in ARRIVED status, but is currently ${pickup.status}`);
        }
        const tokenHash = CryptoUtil.hashSha256(dto.qrToken, pickup._id.toString());
        const now = new Date();
        const validToken = await this.qrTokenModel.findOne({
            pickupId: pickup._id.toString(),
            tokenHash,
            usedAt: null,
            expiresAt: { $gt: now },
        });
        if (!validToken) {
            throw new BadRequestException('Invalid, expired, or already used QR token');
        }
        validToken.usedAt = now;
        await validToken.save();
        return this.stateMachine.transition({
            pickup,
            toStatus: PickupStatus.VERIFIED,
            actor: {
                userId: employeeUserId,
                role: UserRole.EMPLOYEE,
                name: employee.fullName,
            },
            payload: { employeeProfileId: employee._id.toString(), verifiedTokenId: validToken._id.toString() },
        });
    }
    async startPickup(pickupId, employeeUserId) {
        const employee = await this.employeeProfileModel.findOne({ userId: employeeUserId });
        if (!employee) {
            throw new NotFoundException('Employee profile not found');
        }
        const pickup = await this.pickupModel.findById(pickupId);
        if (!pickup) {
            throw new NotFoundException('Pickup not found');
        }
        return this.stateMachine.transition({
            pickup,
            toStatus: PickupStatus.IN_PROGRESS,
            actor: {
                userId: employeeUserId,
                role: UserRole.EMPLOYEE,
                name: employee.fullName,
            },
            payload: { employeeProfileId: employee._id.toString() },
        });
    }
    async recordItems(pickupId, employeeUserId, dto) {
        const employee = await this.employeeProfileModel.findOne({ userId: employeeUserId });
        if (!employee) {
            throw new NotFoundException('Employee profile not found');
        }
        const pickup = await this.pickupModel.findById(pickupId);
        if (!pickup) {
            throw new NotFoundException('Pickup not found');
        }
        if (!pickup.assignment?.employeeProfileId || String(pickup.assignment.employeeProfileId) !== String(employee._id)) {
            throw new ForbiddenException('Access denied');
        }
        const allowedEntryStatuses = [
            PickupStatus.IN_PROGRESS,
            PickupStatus.MEASURED,
            PickupStatus.SUMMARY_READY,
            PickupStatus.CUSTOMER_CONFIRMED,
        ];
        if (!allowedEntryStatuses.includes(pickup.status)) {
            throw new BadRequestException(`Cannot record measurements when pickup is in ${pickup.status} status. Pickup must be started first.`);
        }
        const processedItems = [];
        let grossTotal = 0;
        let wastageTotal = 0;
        let netTotal = 0;
        let grandAmountTotal = 0;
        for (const itemInput of dto.items) {
            const netWeightGrams = WeightUtil.calculateNetWeight(itemInput.grossWeightGrams, itemInput.wastageGrams || 0);
            const activeRate = await this.catalogService.getActiveRateForProduct(itemInput.productId);
            const product = await this.catalogService.listProducts();
            const matchedProduct = product.find((p) => p._id.toString() === itemInput.productId);
            if (!matchedProduct) {
                throw new NotFoundException(`Product ${itemInput.productId} not found in catalog`);
            }
            const amountPaise = CurrencyUtil.calculateAmount(netWeightGrams, activeRate.ratePerKg);
            processedItems.push({
                productId: matchedProduct._id.toString(),
                productName: matchedProduct.name,
                categoryId: matchedProduct.categoryId.toString(),
                grossWeightGrams: itemInput.grossWeightGrams,
                wastageGrams: itemInput.wastageGrams || 0,
                netWeightGrams,
                wastageReason: itemInput.wastageReason || null,
                rateId: activeRate._id.toString(),
                ratePerKgSnapshot: activeRate.ratePerKg,
                amount: amountPaise,
            });
            grossTotal += itemInput.grossWeightGrams;
            wastageTotal += (itemInput.wastageGrams || 0);
            netTotal += netWeightGrams;
            grandAmountTotal += amountPaise;
        }
        pickup.items = processedItems;
        pickup.totals = {
            grossWeightGrams: grossTotal,
            wastageGrams: wastageTotal,
            netWeightGrams: netTotal,
            totalAmount: grandAmountTotal,
        };
        const summaryPayload = {
            pickupCode: pickup.pickupCode,
            itemCount: processedItems.length,
            netWeightGrams: netTotal,
            totalAmountPaise: grandAmountTotal,
            items: processedItems.map((i) => ({
                p: i.productId,
                net: i.netWeightGrams,
                rate: i.ratePerKgSnapshot,
                amt: i.amount,
            })),
        };
        const summaryHash = CryptoUtil.hashSha256(JSON.stringify(summaryPayload), pickup.pickupCode);
        pickup.confirmation = {
            confirmedBy: null,
            method: 'IN_APP',
            summaryHash,
            confirmedAt: null,
        };
        if (pickup.status === PickupStatus.IN_PROGRESS) {
            await this.stateMachine.transition({
                pickup,
                toStatus: PickupStatus.MEASURED,
                actor: { userId: employeeUserId, role: UserRole.EMPLOYEE, name: employee.fullName },
                payload: { employeeProfileId: employee._id.toString(), grossTotal, netTotal },
            });
        }
        const summaryReadyPickup = await this.stateMachine.transition({
            pickup,
            toStatus: PickupStatus.SUMMARY_READY,
            actor: { userId: null, role: 'SYSTEM', name: 'Measurement Calculator' },
            payload: { summaryHash, totalAmount: grandAmountTotal },
        });
        if (this.outboxService) {
            await this.outboxService.createEvent('summary.ready', {
                pickupId: summaryReadyPickup._id.toString(),
                pickupCode: summaryReadyPickup.pickupCode,
                customerId: summaryReadyPickup.customerId,
                grossWeightGrams: summaryReadyPickup.totals.grossWeightGrams,
                wastageGrams: summaryReadyPickup.totals.wastageGrams,
                netWeightGrams: summaryReadyPickup.totals.netWeightGrams,
                totalAmount: summaryReadyPickup.totals.totalAmount,
                summaryHash,
            });
        }
        return summaryReadyPickup;
    }
    async getSummary(pickupId, customerId) {
        const pickup = await this.pickupModel.findOne({ _id: pickupId, customerId });
        if (!pickup) {
            throw new NotFoundException('Pickup not found');
        }
        return {
            pickupCode: pickup.pickupCode,
            status: pickup.status,
            summaryHash: pickup.confirmation?.summaryHash || null,
            isApproved: !!pickup.confirmation?.confirmedAt,
            items: pickup.items.map((item) => ({
                productName: item.productName,
                grossWeightGrams: item.grossWeightGrams,
                grossWeightKg: WeightUtil.toKgString(item.grossWeightGrams),
                wastageGrams: item.wastageGrams,
                wastageKg: WeightUtil.toKgString(item.wastageGrams),
                netWeightGrams: item.netWeightGrams,
                netWeightKg: WeightUtil.toKgString(item.netWeightGrams),
                wastageReason: item.wastageReason,
                ratePerKgPaise: item.ratePerKgSnapshot,
                ratePerKgRupees: CurrencyUtil.toRupeesString(item.ratePerKgSnapshot),
                amountPaise: item.amount,
                amountRupees: CurrencyUtil.toRupeesString(item.amount),
            })),
            totals: {
                grossWeightGrams: pickup.totals.grossWeightGrams,
                grossWeightKg: WeightUtil.toKgString(pickup.totals.grossWeightGrams),
                wastageGrams: pickup.totals.wastageGrams,
                wastageKg: WeightUtil.toKgString(pickup.totals.wastageGrams),
                netWeightGrams: pickup.totals.netWeightGrams,
                netWeightKg: WeightUtil.toKgString(pickup.totals.netWeightGrams),
                totalAmountPaise: pickup.totals.totalAmount,
                totalAmountRupees: CurrencyUtil.toRupeesString(pickup.totals.totalAmount),
            },
        };
    }
    async approveSummary(pickupId, customerId, dto) {
        const pickup = await this.pickupModel.findOne({ _id: pickupId, customerId });
        if (!pickup) {
            throw new NotFoundException('Pickup not found');
        }
        if (pickup.status !== PickupStatus.SUMMARY_READY) {
            throw new BadRequestException(`Cannot approve pickup: status must be SUMMARY_READY, but is currently ${pickup.status}`);
        }
        if (!pickup.confirmation?.summaryHash || pickup.confirmation.summaryHash !== dto.summaryHash) {
            throw new BadRequestException('Summary hash mismatch. The measurement items may have changed. Please refresh and review again.');
        }
        const now = new Date();
        pickup.confirmation = {
            confirmedBy: customerId,
            method: 'IN_APP',
            summaryHash: dto.summaryHash,
            confirmedAt: now,
        };
        return this.stateMachine.transition({
            pickup,
            toStatus: PickupStatus.CUSTOMER_CONFIRMED,
            actor: { userId: customerId, role: UserRole.CUSTOMER },
            payload: { summaryHash: dto.summaryHash, approvedAt: now },
        });
    }
    async cancelPickup(pickupId, userId, role, dto) {
        const pickup = await this.pickupModel.findById(pickupId);
        if (!pickup) {
            throw new NotFoundException('Pickup not found');
        }
        if (role === UserRole.CUSTOMER && pickup.customerId.toString() !== userId) {
            throw new ForbiddenException('You can only cancel your own pickups');
        }
        const cancelled = await this.stateMachine.transition({
            pickup,
            toStatus: PickupStatus.CANCELLED,
            actor: { userId, role },
            reason: dto.reason,
            payload: dto.remarks?.trim() ? { notes: dto.remarks.trim() } : undefined,
        });
        if (this.dailyStatsService) {
            await this.dailyStatsService.recordPickupCancellation(new Date());
        }
        return cancelled;
    }
    async failPickup(pickupId, userId, role, dto) {
        const pickup = await this.pickupModel.findById(pickupId);
        if (!pickup) {
            throw new NotFoundException('Pickup not found');
        }
        if (role === UserRole.EMPLOYEE) {
            const employee = await this.employeeProfileModel.findOne({ userId });
            if (!employee || !pickup.assignment?.employeeProfileId || String(employee._id) !== String(pickup.assignment.employeeProfileId)) {
                throw new ForbiddenException('Access denied');
            }
        }
        else if (role !== UserRole.ADMIN && role !== 'SYSTEM') {
            throw new ForbiddenException('Access denied');
        }
        const failed = await this.stateMachine.transition({
            pickup,
            toStatus: PickupStatus.FAILED,
            actor: { userId, role },
            reason: dto.reason,
        });
        if (this.dailyStatsService) {
            await this.dailyStatsService.recordPickupFailure(new Date());
        }
        return failed;
    }
    async getPickupById(pickupId, user) {
        const query = isValidObjectId(pickupId)
            ? this.pickupModel.findById(pickupId)
            : this.pickupModel.findOne({ pickupCode: pickupId });
        const pickup = typeof query?.populate === 'function' ? await query.populate('categories') : await query;
        if (!pickup) {
            throw new NotFoundException('Pickup not found');
        }
        if (user.roles.includes(UserRole.ADMIN) && user.staffRole) {
            if (user.staffRole === StaffRole.SUPER_ADMIN || user.staffRole === StaffRole.ACCOUNTANT)
                return pickup;
            return operationalPickupView(pickup);
        }
        if (user.roles.includes(UserRole.CUSTOMER)) {
            if (pickup.customerId.toString() !== user.userId) {
                throw new ForbiddenException('Access denied: You do not own this pickup');
            }
            return this.withEmployeePhone(pickup);
        }
        if (user.roles.includes(UserRole.EMPLOYEE)) {
            const employee = await this.employeeProfileModel.findOne({ userId: user.userId });
            if (!employee || pickup.assignment?.employeeProfileId.toString() !== employee._id.toString()) {
                throw new ForbiddenException('Access denied: This pickup is not assigned to you');
            }
            return (await this.withCustomerContact([pickup]))[0];
        }
        throw new ForbiddenException('Access denied');
    }
    async listCustomerPickups(customerId, status) {
        const filter = { customerId };
        if (status)
            filter.status = status;
        const query = this.pickupModel.find(filter).sort({ createdAt: -1 });
        return typeof query?.populate === 'function' ? await query.populate('categories') : await query;
    }
    async listEmployeePickups(employeeUserId, status) {
        const employee = await this.employeeProfileModel.findOne({ userId: employeeUserId });
        if (!employee)
            return [];
        const filter = { 'assignment.employeeProfileId': employee._id.toString() };
        if (status)
            filter.status = status;
        const pickups = await this.pickupModel.find(filter).sort({ scheduledDate: 1, createdAt: -1 });
        return this.withCustomerContact(pickups);
    }
    async listAdminPickups(status, date) {
        const filter = {};
        if (status)
            filter.status = status;
        if (date)
            filter.scheduledDate = date;
        return this.pickupModel.find(filter).sort({ scheduledDate: -1, createdAt: -1 });
    }
    async searchAdminPickups(options) {
        const filter = {};
        if (options.q)
            filter.pickupCode = { $regex: options.q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' };
        if (options.status)
            filter.status = options.status;
        if (options.date)
            filter.scheduledDate = options.date;
        if (options.pickupSize)
            filter.pickupSize = options.pickupSize;
        const [items, total] = await Promise.all([
            this.pickupModel.find(filter).select('pickupCode status pickupSize scheduledDate timeSlotSnapshot estimatedWeightSnapshot addressSnapshot.line1 addressSnapshot.city addressSnapshot.pincode assignment.employeeName').sort({ createdAt: -1, _id: -1 }).skip((options.page - 1) * options.limit).limit(options.limit).lean(),
            this.pickupModel.countDocuments(filter),
        ]);
        return { items, total, page: options.page, limit: options.limit };
    }
};
PickupsService = PickupsService_1 = __decorate([
    Injectable(),
    __param(0, InjectModel(Pickup.name)),
    __param(1, InjectModel(PickupQrToken.name)),
    __param(2, InjectModel(Address.name)),
    __param(3, InjectModel(TimeSlot.name)),
    __param(4, InjectModel(WeightRange.name)),
    __param(5, InjectModel(EmployeeProfile.name)),
    __param(6, InjectModel(EmployeeDocument.name)),
    __param(10, Optional()),
    __param(11, Optional()),
    __param(12, Optional()),
    __param(13, Optional()),
    __param(14, Optional()),
    __param(15, Optional()),
    __param(16, Optional()),
    __param(16, InjectModel(CustomerProfile.name)),
    __param(17, Optional()),
    __param(17, InjectModel(User.name)),
    __param(18, Optional()),
    __param(19, Optional()),
    __param(20, Optional()),
    __param(21, Optional()),
    __param(21, InjectModel(PickupEvent.name)),
    __param(22, Optional()),
    __param(23, InjectModel(Vehicle.name)),
    __metadata("design:paramtypes", [Model,
        Model,
        Model,
        Model,
        Model,
        Model,
        Model,
        CatalogService,
        PickupStateMachineService,
        SequenceService,
        OutboxService,
        DailyStatsService,
        OrderClassificationService,
        BulkAutoAssignService,
        RouteRunsService,
        DivisionService,
        Model,
        Model,
        AppSettingsService,
        HolidayService,
        TransactionRunner,
        Model,
        DispatchPermission,
        Model])
], PickupsService);
export { PickupsService };
//# sourceMappingURL=pickups.service.js.map