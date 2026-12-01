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
var SettlementsService_1;
import { Injectable, NotFoundException, BadRequestException, ForbiddenException, Logger, Optional, } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { Settlement, SettlementStatus, SettlementType } from './schemas/settlement.schema.js';
import { DonationRecipient } from './schemas/donation-recipient.schema.js';
import { Invoice, InvoiceType } from '../invoices/schemas/invoice.schema.js';
import { Pickup } from '../pickups/schemas/pickup.schema.js';
import { PickupStatus } from '../pickups/schemas/pickup-status.enum.js';
import { OtpChallenge, OtpPurpose } from '../identity/schemas/otp-challenge.schema.js';
import { User } from '../identity/schemas/user.schema.js';
import { CustomerProfile } from '../customers/schemas/customer-profile.schema.js';
import { EmployeeProfile } from '../employees/schemas/employee-profile.schema.js';
import { PickupStateMachineService } from '../pickups/pickup-state-machine.service.js';
import { SequenceService } from '../../common/database/sequence.service.js';
import { TransactionRunner } from '../../common/database/transaction-runner.js';
import { IdentityService } from '../identity/identity.service.js';
import { CryptoUtil } from '../../common/utils/crypto.util.js';
import { UserRole } from '../../common/decorators/roles.decorator.js';
import { OutboxService } from '../outbox/outbox.service.js';
import { DailyStatsService } from '../analytics/daily-stats.service.js';
const CLOSING_CODE_STATUSES = [
    PickupStatus.SUMMARY_READY,
    PickupStatus.CUSTOMER_CONFIRMED,
    PickupStatus.PAYMENT_PENDING,
    PickupStatus.SETTLED,
];
const COMPLETABLE_STATUSES = [
    PickupStatus.SUMMARY_READY,
    PickupStatus.CUSTOMER_CONFIRMED,
    PickupStatus.PAYMENT_PENDING,
    PickupStatus.SETTLED,
];
const CLOSING_CODE_MINUTES = 30;
const CLOSING_CODE_MAX_ATTEMPTS = 5;
let SettlementsService = SettlementsService_1 = class SettlementsService {
    settlementModel;
    donationRecipientModel;
    invoiceModel;
    pickupModel;
    otpModel;
    userModel;
    employeeProfileModel;
    stateMachine;
    sequenceService;
    transactionRunner;
    identityService;
    outboxService;
    dailyStatsService;
    customerProfileModel;
    logger = new Logger(SettlementsService_1.name);
    constructor(settlementModel, donationRecipientModel, invoiceModel, pickupModel, otpModel, userModel, employeeProfileModel, stateMachine, sequenceService, transactionRunner, identityService, outboxService, dailyStatsService, customerProfileModel) {
        this.settlementModel = settlementModel;
        this.donationRecipientModel = donationRecipientModel;
        this.invoiceModel = invoiceModel;
        this.pickupModel = pickupModel;
        this.otpModel = otpModel;
        this.userModel = userModel;
        this.employeeProfileModel = employeeProfileModel;
        this.stateMachine = stateMachine;
        this.sequenceService = sequenceService;
        this.transactionRunner = transactionRunner;
        this.identityService = identityService;
        this.outboxService = outboxService;
        this.dailyStatsService = dailyStatsService;
        this.customerProfileModel = customerProfileModel;
    }
    async applySettlement(pickup, employee, employeeUserId, input, session) {
        if (input.type === SettlementType.DONATE) {
            if (!input.donationRecipientId) {
                throw new BadRequestException('donationRecipientId is required when settlement type is DONATE');
            }
            const recipient = await this.donationRecipientModel.findById(input.donationRecipientId);
            if (!recipient || !recipient.isActive) {
                throw new NotFoundException('Selected donation recipient not found or inactive');
            }
        }
        const settlementAmount = pickup.totals.totalAmount;
        const doc = {
            pickupId: pickup._id.toString(),
            type: input.type,
            amount: settlementAmount,
            status: SettlementStatus.COMPLETED,
            upiReference: input.upiReference || null,
            idempotencyKey: input.idempotencyKey,
            donationRecipientId: input.donationRecipientId || null,
            receiptNumber: input.type === SettlementType.DONATE ? `DON-${Date.now()}` : null,
            settledAt: new Date(),
        };
        const settlement = session
            ? (await this.settlementModel.create([doc], { session }))[0]
            : await this.settlementModel.create(doc);
        await this.stateMachine.transition({
            pickup,
            toStatus: PickupStatus.SETTLED,
            actor: { userId: employeeUserId, role: UserRole.EMPLOYEE, name: employee.fullName },
            payload: {
                employeeProfileId: employee._id.toString(),
                settlementType: input.type,
                amount: settlementAmount,
            },
            session,
        });
        return settlement;
    }
    async recordSettlement(pickupId, employeeUserId, dto) {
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
        if (pickup.status !== PickupStatus.CUSTOMER_CONFIRMED && pickup.status !== PickupStatus.PAYMENT_PENDING) {
            throw new BadRequestException(`Settlement is blocked. Pickup must be in CUSTOMER_CONFIRMED status, but is currently ${pickup.status}. Customer must approve the summary first.`);
        }
        const existing = await this.settlementModel.findOne({ idempotencyKey: dto.idempotencyKey });
        if (existing) {
            if (String(existing.pickupId) !== String(pickup._id))
                throw new ForbiddenException('Access denied');
            return { settlement: existing, message: 'Settlement already recorded (idempotent)' };
        }
        const settlement = await this.transactionRunner.runInTransaction(async (session) => {
            if (!session)
                throw new Error('Transaction session required');
            const result = await this.applySettlement(pickup, employee, employeeUserId, dto, session);
            if (this.outboxService) {
                await this.outboxService.createEvent('settlement.completed', {
                    pickupId: pickup._id.toString(),
                    pickupCode: pickup.pickupCode,
                    customerId: pickup.customerId,
                    amount: pickup.totals.totalAmount,
                    type: dto.type,
                }, session);
            }
            return result;
        });
        return {
            settlement,
            message: 'Payment recorded. Ask the customer for the code shown in their app to complete the pickup.',
        };
    }
    async getClosingCode(pickupId, customerId, opts = {}) {
        const pickup = await this.pickupModel.findOne({ _id: pickupId, customerId });
        if (!pickup) {
            throw new NotFoundException('Pickup not found');
        }
        if (!CLOSING_CODE_STATUSES.includes(pickup.status)) {
            throw new BadRequestException('Your code appears with the weighing summary and stays until the pickup is completed.');
        }
        const customer = await this.userModel.findById(customerId);
        if (!customer) {
            throw new NotFoundException('Customer user record not found');
        }
        const now = new Date();
        const scope = {
            mobile: customer.mobile,
            purpose: OtpPurpose.PICKUP_COMPLETION,
            pickupId: pickup._id.toString(),
            summaryHash: pickup.confirmation?.summaryHash ?? null,
        };
        const active = await this.otpModel
            .findOne({ ...scope, consumedAt: null, expiresAt: { $gt: now } })
            .sort({ createdAt: -1 });
        if (active && active.codeEnc && !opts.refresh && active.attempts < active.maxAttempts) {
            return {
                code: CryptoUtil.decryptAes256(active.codeEnc),
                expiresAt: active.expiresAt,
                pickupCode: pickup.pickupCode,
            };
        }
        await this.otpModel.updateMany({ ...scope, consumedAt: null }, { $set: { consumedAt: now } });
        const code = CryptoUtil.generateOtp(6);
        const expiresAt = new Date(now.getTime() + CLOSING_CODE_MINUTES * 60 * 1000);
        await this.otpModel.create({
            ...scope,
            codeHash: CryptoUtil.hashSha256(code, customer.mobile),
            codeEnc: CryptoUtil.encryptAes256(code),
            channel: 'APP',
            attempts: 0,
            maxAttempts: CLOSING_CODE_MAX_ATTEMPTS,
            expiresAt,
            resendCooldownUntil: now,
        });
        return { code, expiresAt, pickupCode: pickup.pickupCode };
    }
    async resendClosingOtp(pickupId, customerId) {
        return this.getClosingCode(pickupId, customerId, { refresh: true });
    }
    async verifyClosingOtpAndComplete(pickupId, employeeUserId, dto) {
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
        if (!COMPLETABLE_STATUSES.includes(pickup.status)) {
            throw new BadRequestException(`Cannot complete with a code: the weighing summary must be ready first, but the pickup is ${pickup.status}`);
        }
        const customer = await this.userModel.findById(pickup.customerId);
        if (!customer) {
            throw new NotFoundException('Customer not found');
        }
        const now = new Date();
        const challenge = await this.otpModel
            .findOne({
            mobile: customer.mobile,
            purpose: OtpPurpose.PICKUP_COMPLETION,
            pickupId: pickup._id.toString(),
            summaryHash: pickup.confirmation?.summaryHash ?? null,
            consumedAt: null,
            expiresAt: { $gt: now },
        })
            .sort({ createdAt: -1 });
        if (!challenge) {
            throw new BadRequestException('The completion code is missing or has expired (or the amounts changed after the customer saw them). Ask the customer to open their pickup and tap refresh for a new code.');
        }
        if (challenge.attempts >= challenge.maxAttempts) {
            throw new BadRequestException('Too many wrong attempts. Ask the customer to tap refresh in their app for a new completion code.');
        }
        const inputHash = CryptoUtil.hashSha256(dto.code, customer.mobile);
        if (challenge.codeHash !== inputHash) {
            challenge.attempts += 1;
            await challenge.save();
            const remaining = challenge.maxAttempts - challenge.attempts;
            throw new BadRequestException(`Incorrect completion code. ${remaining} attempts remaining.`);
        }
        let settlement = await this.settlementModel.findOne({ pickupId: pickup._id.toString() });
        let settlementIsNew = false;
        if (!settlement && pickup.status === PickupStatus.SETTLED) {
            throw new BadRequestException('Settlement record missing for this pickup');
        }
        const validPickup = pickup;
        const result = await this.transactionRunner.runInTransaction(async (session) => {
            const invoiceNumber = await this.sequenceService.generateInvoiceNumber(session ?? undefined);
            challenge.consumedAt = now;
            await challenge.save(session ? { session } : undefined);
            if (validPickup.status === PickupStatus.SUMMARY_READY) {
                const approvedAt = now;
                validPickup.confirmation = {
                    confirmedBy: String(validPickup.customerId),
                    method: 'COMPLETION_CODE',
                    summaryHash: validPickup.confirmation?.summaryHash ?? null,
                    confirmedAt: approvedAt,
                };
                await this.stateMachine.transition({
                    pickup: validPickup,
                    toStatus: PickupStatus.CUSTOMER_CONFIRMED,
                    actor: { userId: String(validPickup.customerId), role: UserRole.CUSTOMER },
                    payload: { summaryHash: validPickup.confirmation.summaryHash, approvedAt, via: 'COMPLETION_CODE' },
                    session,
                });
            }
            if (!settlement) {
                settlement = await this.applySettlement(validPickup, employee, employeeUserId, {
                    type: dto.paymentType === SettlementType.UPI ? SettlementType.UPI : SettlementType.CASH,
                    idempotencyKey: `completion-${validPickup._id.toString()}`,
                    upiReference: dto.upiReference,
                }, session ?? undefined);
                settlementIsNew = true;
            }
            const recorded = settlement;
            const invoiceType = recorded.type === SettlementType.DONATE
                ? InvoiceType.DONATION_RECEIPT
                : InvoiceType.CUSTOMER_TAX_INVOICE;
            const [invoice] = await this.invoiceModel.create([
                {
                    pickupId: validPickup._id.toString(),
                    invoiceNumber,
                    type: invoiceType,
                    lineItems: validPickup.items.map((i) => ({
                        productId: i.productId,
                        productName: i.productName,
                        grossWeightGrams: i.grossWeightGrams,
                        wastageGrams: i.wastageGrams,
                        netWeightGrams: i.netWeightGrams,
                        ratePerKgSnapshot: i.ratePerKgSnapshot,
                        amount: i.amount,
                    })),
                    grossWeightGrams: validPickup.totals.grossWeightGrams,
                    wastageGrams: validPickup.totals.wastageGrams,
                    netWeightGrams: validPickup.totals.netWeightGrams,
                    totalAmount: validPickup.totals.totalAmount,
                    settlementDetails: {
                        settlementId: recorded._id.toString(),
                        type: recorded.type,
                        upiReference: recorded.upiReference || null,
                        settledAt: recorded.settledAt,
                    },
                    issuedAt: now,
                },
            ], session ? { session } : {});
            const actor = { userId: employeeUserId, role: UserRole.EMPLOYEE, name: employee.fullName };
            const employeeProfileId = employee._id.toString();
            const steps = [
                [PickupStatus.OTP_VERIFIED, { employeeProfileId }],
                [PickupStatus.INVOICED, { employeeProfileId, invoiceNumber }],
                [
                    PickupStatus.COMPLETED,
                    { employeeProfileId, invoiceNumber, totalAmount: validPickup.totals.totalAmount },
                ],
            ];
            for (const [toStatus, payload] of steps) {
                await this.stateMachine.transition({ pickup: validPickup, toStatus, actor, payload, session });
            }
            if (this.dailyStatsService) {
                await this.dailyStatsService.recordPickupCompletion(validPickup, recorded, session ?? undefined);
            }
            return { pickup: validPickup, invoice };
        });
        const outbox = this.outboxService;
        if (outbox && settlementIsNew) {
            await outbox.createEvent('settlement.completed', {
                pickupId: validPickup._id.toString(),
                pickupCode: validPickup.pickupCode,
                customerId: validPickup.customerId,
                amount: validPickup.totals.totalAmount,
                type: settlement?.type,
            });
        }
        if (outbox) {
            await outbox.createEvent('otp.verified', {
                pickupId: validPickup._id.toString(),
                pickupCode: validPickup.pickupCode,
            });
            await outbox.createEvent('pickup.completed', {
                pickupId: validPickup._id.toString(),
                pickupCode: validPickup.pickupCode,
                customerId: validPickup.customerId,
                invoiceNumber: result.invoice.invoiceNumber,
                totalAmount: validPickup.totals.totalAmount,
            });
        }
        return result;
    }
    async getInvoiceForPickup(pickupId, user) {
        const pickup = await this.pickupModel.findById(pickupId);
        if (!pickup) {
            throw new NotFoundException('Pickup not found');
        }
        let authorized = user.roles.includes(UserRole.CUSTOMER) && String(pickup.customerId) === user.userId;
        if (!authorized && user.roles.includes(UserRole.ADMIN) && user.staffRole)
            authorized = true;
        if (!authorized && user.roles.includes(UserRole.EMPLOYEE) && pickup.assignment?.employeeProfileId) {
            const employee = await this.employeeProfileModel.findOne({ userId: user.userId });
            authorized = !!employee && String(employee._id) === String(pickup.assignment.employeeProfileId);
        }
        if (!authorized)
            throw new ForbiddenException('Access denied');
        const invoice = await this.invoiceModel.findOne({ pickupId });
        if (!invoice) {
            throw new NotFoundException('Invoice not found for this pickup. The transaction may not be completed yet.');
        }
        return invoice;
    }
    async listDonationRecipients() {
        return this.donationRecipientModel.find({ isActive: true }).sort({ displayOrder: 1, name: 1 });
    }
    async createDonationRecipient(dto) {
        return this.donationRecipientModel.create({
            name: dto.name,
            registrationNumber: dto.registrationNumber,
            causeDescription: dto.causeDescription || '',
            accountDetails: dto.accountDetails || {},
            isActive: true,
        });
    }
    async querySettlements(dto) {
        const filter = {};
        if (dto.dateFrom || dto.dateTo) {
            const settledAtFilter = {};
            if (dto.dateFrom)
                settledAtFilter.$gte = new Date(`${dto.dateFrom}T00:00:00.000Z`);
            if (dto.dateTo)
                settledAtFilter.$lte = new Date(`${dto.dateTo}T23:59:59.999Z`);
            filter.settledAt = settledAtFilter;
        }
        if (dto.type && dto.type !== 'ALL') {
            filter.type = dto.type;
        }
        if (dto.status && dto.status !== 'ALL') {
            filter.status = dto.status;
        }
        if (dto.search?.trim()) {
            const regex = new RegExp(dto.search.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
            const matchingPickups = await this.pickupModel
                .find({
                $or: [
                    { pickupCode: regex },
                    { 'addressSnapshot.phone': regex },
                    { 'addressSnapshot.name': regex },
                    { 'assignment.employeeName': regex },
                ],
            })
                .select('_id')
                .lean();
            const matchedPickupIds = matchingPickups.map((p) => p._id.toString());
            filter.$or = [
                { upiReference: regex },
                { receiptNumber: regex },
                { pickupId: { $in: matchedPickupIds } },
            ];
        }
        const page = Math.max(1, Number(dto.page) || 1);
        const limit = Math.min(100, Math.max(1, Number(dto.limit) || 25));
        const skip = (page - 1) * limit;
        const [items, total] = await Promise.all([
            this.settlementModel.find(filter).sort({ settledAt: -1, _id: -1 }).skip(skip).limit(limit).lean(),
            this.settlementModel.countDocuments(filter),
        ]);
        const pickupIds = items.map((s) => s.pickupId);
        const pickups = await this.pickupModel
            .find({ _id: { $in: pickupIds } })
            .select('pickupCode customerId status addressSnapshot assignment totals scheduledDate timeSlotSnapshot')
            .lean();
        const pickupMap = new Map(pickups.map((p) => [p._id.toString(), p]));
        const customerIds = [...new Set(pickups.map(p => String(p.customerId)).filter(Boolean))];
        const [profiles, users] = this.customerProfileModel && customerIds.length
            ? await Promise.all([
                this.customerProfileModel.find({ userId: { $in: customerIds } }).select('userId fullName').lean(),
                this.userModel.find({ _id: { $in: customerIds } }).select('mobile').lean(),
            ]) : [[], []];
        const names = new Map(profiles.map(profile => [String(profile.userId), profile.fullName]));
        const phones = new Map(users.map(user => [String(user._id), user.mobile]));
        const enrichedItems = items.map((s) => {
            const p = pickupMap.get(s.pickupId?.toString() || '');
            const addr = p?.addressSnapshot;
            return {
                _id: s._id.toString(),
                pickupId: s.pickupId,
                pickupCode: p?.pickupCode || '—',
                pickupStatus: p?.status || '—',
                customerName: names.get(String(p?.customerId)) || addr?.name || p?.customerName || 'Customer',
                customerPhone: phones.get(String(p?.customerId)) || addr?.phone || p?.customerPhone || '—',
                city: p?.addressSnapshot?.city || '—',
                employeeName: p?.assignment?.employeeName || 'Unassigned',
                employeeCode: p?.assignment?.employeeCode || '—',
                vehicleNumber: p?.assignment?.vehicleNumber || '—',
                type: s.type,
                amount: s.amount,
                amountRupees: (s.amount / 100).toFixed(2),
                status: s.status,
                upiReference: s.upiReference || null,
                receiptNumber: s.receiptNumber || null,
                idempotencyKey: s.idempotencyKey,
                settledAt: s.settledAt,
            };
        });
        return {
            items: enrichedItems,
            total,
            page,
            limit,
            totalPages: Math.ceil(total / limit),
        };
    }
    async getSettlementsSummary(dateFrom, dateTo) {
        const filter = {};
        if (dateFrom || dateTo) {
            const settledAtFilter = {};
            if (dateFrom)
                settledAtFilter.$gte = new Date(`${dateFrom}T00:00:00.000Z`);
            if (dateTo)
                settledAtFilter.$lte = new Date(`${dateTo}T23:59:59.999Z`);
            filter.settledAt = settledAtFilter;
        }
        const settlements = await this.settlementModel.find(filter).lean();
        let totalSettledPaise = 0;
        let completedCount = 0;
        let failedCount = 0;
        let cashPaise = 0;
        let cashCount = 0;
        let upiPaise = 0;
        let upiCount = 0;
        let donatePaise = 0;
        let donateCount = 0;
        for (const s of settlements) {
            if (s.status === SettlementStatus.COMPLETED) {
                totalSettledPaise += s.amount || 0;
                completedCount++;
                if (s.type === SettlementType.CASH) {
                    cashPaise += s.amount || 0;
                    cashCount++;
                }
                else if (s.type === SettlementType.UPI) {
                    upiPaise += s.amount || 0;
                    upiCount++;
                }
                else if (s.type === SettlementType.DONATE) {
                    donatePaise += s.amount || 0;
                    donateCount++;
                }
            }
            else if (s.status === SettlementStatus.FAILED) {
                failedCount++;
            }
        }
        const pendingPickupFilter = {
            status: { $in: [PickupStatus.CUSTOMER_CONFIRMED, PickupStatus.PAYMENT_PENDING] },
        };
        if (dateFrom || dateTo) {
            const scheduledDateFilter = {};
            if (dateFrom)
                scheduledDateFilter.$gte = dateFrom;
            if (dateTo)
                scheduledDateFilter.$lte = dateTo;
            pendingPickupFilter.scheduledDate = scheduledDateFilter;
        }
        const pendingPickups = await this.pickupModel.find(pendingPickupFilter).select('totals').lean();
        let pendingPayoutsPaise = 0;
        for (const p of pendingPickups) {
            pendingPayoutsPaise += p.totals?.totalAmount || 0;
        }
        return {
            totalSettledPaise,
            totalSettledRupees: (totalSettledPaise / 100).toFixed(2),
            completedCount,
            pendingPayoutsPaise,
            pendingPayoutsRupees: (pendingPayoutsPaise / 100).toFixed(2),
            pendingPayoutsCount: pendingPickups.length,
            failedCount,
            byType: {
                CASH: { count: cashCount, amountPaise: cashPaise, amountRupees: (cashPaise / 100).toFixed(2) },
                UPI: { count: upiCount, amountPaise: upiPaise, amountRupees: (upiPaise / 100).toFixed(2) },
                DONATE: { count: donateCount, amountPaise: donatePaise, amountRupees: (donatePaise / 100).toFixed(2) },
            },
        };
    }
};
SettlementsService = SettlementsService_1 = __decorate([
    Injectable(),
    __param(0, InjectModel(Settlement.name)),
    __param(1, InjectModel(DonationRecipient.name)),
    __param(2, InjectModel(Invoice.name)),
    __param(3, InjectModel(Pickup.name)),
    __param(4, InjectModel(OtpChallenge.name)),
    __param(5, InjectModel(User.name)),
    __param(6, InjectModel(EmployeeProfile.name)),
    __param(11, Optional()),
    __param(12, Optional()),
    __param(13, Optional()),
    __param(13, InjectModel(CustomerProfile.name)),
    __metadata("design:paramtypes", [Model,
        Model,
        Model,
        Model,
        Model,
        Model,
        Model,
        PickupStateMachineService,
        SequenceService,
        TransactionRunner,
        IdentityService,
        OutboxService,
        DailyStatsService,
        Model])
], SettlementsService);
export { SettlementsService };
//# sourceMappingURL=settlements.service.js.map