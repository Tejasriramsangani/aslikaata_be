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
import { IsMongoId } from 'class-validator';
import { TransactionRunner } from '../../common/database/transaction-runner.js';
class StaffLocationDto {
    divisionId;
}
__decorate([
    IsMongoId(),
    __metadata("design:type", String)
], StaffLocationDto.prototype, "divisionId", void 0);
import { dashboardOperations } from './dashboard-operations.js';
import { BadRequestException, Controller, ForbiddenException, Get, Injectable, Query, Body, Param, Patch, Optional, UseGuards, } from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import { Types } from 'mongoose';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard.js';
import { RolesGuard } from '../../common/guards/roles.guard.js';
import { Roles, UserRole } from '../../common/decorators/roles.decorator.js';
import { StaffAccess, ALL_STAFF, StaffRole, } from '../../common/decorators/staff-access.decorator.js';
import { CurrentUser, } from '../../common/decorators/current-user.decorator.js';
export function dashboardRange(from, to) {
    const valid = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s) &&
        !Number.isNaN(Date.parse(s)) &&
        new Date(s).toISOString().slice(0, 10) === s;
    if (!valid(from) || !valid(to) || from > to)
        throw new BadRequestException('Select a valid date range.');
    const start = new Date(`${from}T00:00:00+05:30`);
    const end = new Date(new Date(`${to}T00:00:00+05:30`).getTime() + 86400000);
    if (end.getTime() - start.getTime() > 366 * 86400000)
        throw new BadRequestException('Select at most 366 days.');
    return { start, end };
}
const open = [
    'REQUESTED',
    'SCHEDULED',
    'ASSIGNED',
    'ON_THE_WAY',
    'ARRIVED',
    'VERIFIED',
    'IN_PROGRESS',
    'MEASURED',
    'SUMMARY_READY',
    'CUSTOMER_CONFIRMED',
    'PAYMENT_PENDING',
    'SETTLED',
    'OTP_VERIFIED',
    'INVOICED',
];
const warningStatuses = open.filter((s) => !['REQUESTED', 'SCHEDULED', 'SUMMARY_READY', 'PAYMENT_PENDING'].includes(s));
const key = (field) => ({
    $dateToString: { date: field, format: '%Y-%m-%d', timezone: 'Asia/Kolkata' },
});
const unavailable = (reason) => ({ available: false, reason });
let DashboardService = class DashboardService {
    connection;
    transactions;
    constructor(connection, transactions) {
        this.connection = connection;
        this.transactions = transactions;
    }
    async scope(user, location) {
        const db = this.connection.db;
        const superAdmin = user.staffRole === 'SUPER_ADMIN';
        let scope = {};
        if (location === 'all') {
            if (!superAdmin)
                throw new ForbiddenException('Consolidated dashboard is available to Super Admin only.');
        }
        else {
            if (!/^[a-f\d]{24}$/i.test(location))
                throw new BadRequestException('Invalid Service Location ID.');
            const divisionId = new Types.ObjectId(location);
            if (!superAdmin) {
                const staff = await db
                    .collection('admincredentials')
                    .findOne({ userId: new Types.ObjectId(user.userId) }, { projection: { divisionId: 1 } });
                if (String(staff?.divisionId) !== location)
                    throw new ForbiddenException('Canonical Service Location access is not configured for this account.');
            }
            if (!(await db.collection('divisions').findOne({ _id: divisionId })))
                throw new BadRequestException('Service Location no longer exists.');
            scope = { divisionId };
        }
        return scope;
    }
    async staffLocation(user, credentialId, divisionId) {
        if (user.staffRole !== 'SUPER_ADMIN')
            throw new ForbiddenException('Only Super Admin can allocate staff access.');
        if (!/^[a-f\d]{24}$/i.test(credentialId) ||
            !/^[a-f\d]{24}$/i.test(divisionId))
            throw new BadRequestException('Invalid staff or Service Location.');
        if (!this.transactions)
            throw new BadRequestException('Transactional staff allocation is unavailable.');
        return this.transactions.runInTransaction(async (session) => {
            if (!session)
                throw new BadRequestException('Staff allocation requires a transaction.');
            const db = this.connection.db;
            if (!(await db
                .collection('divisions')
                .findOne({ _id: new Types.ObjectId(divisionId), isActive: true }, { session })))
                throw new BadRequestException('Choose an active Service Location.');
            const staff = await db
                .collection('admincredentials')
                .findOne({ _id: new Types.ObjectId(credentialId) }, { session });
            if (!staff)
                throw new BadRequestException('Staff account no longer exists.');
            await db
                .collection('admincredentials')
                .updateOne({ _id: staff._id }, { $set: { divisionId: new Types.ObjectId(divisionId) } }, { session });
            await db.collection('auditlogs').insertOne({
                actorId: new Types.ObjectId(user.userId),
                actorRole: user.staffRole,
                action: 'STAFF_LOCATION_CHANGED',
                resource: 'AdminCredential',
                resourceId: credentialId,
                metadata: {
                    beforeDivisionId: staff.divisionId || null,
                    divisionId,
                },
                createdAt: new Date(),
            }, { session });
            return { id: credentialId, divisionId };
        });
    }
    async locations(user) {
        const db = this.connection.db;
        if (user.staffRole === 'SUPER_ADMIN')
            return {
                canConsolidate: true,
                items: await db
                    .collection('divisions')
                    .find({}, { projection: { name: 1, isActive: 1 } })
                    .sort({ name: 1 })
                    .toArray(),
            };
        const credential = await db
            .collection('admincredentials')
            .findOne({ userId: new Types.ObjectId(user.userId) });
        const id = String(credential?.divisionId || '');
        return {
            canConsolidate: false,
            items: /^[a-f\d]{24}$/i.test(id)
                ? await db
                    .collection('divisions')
                    .find({ _id: new Types.ObjectId(id) }, { projection: { name: 1 } })
                    .toArray()
                : [],
        };
    }
    async calendar(user, from, to, location) {
        dashboardRange(from, to);
        const scope = await this.scope(user, location);
        const db = this.connection.db;
        const filter = {
            ...scope,
            scheduledDate: { $gte: from, $lte: to },
            status: { $in: open },
        };
        const vehicles = await db
            .collection('vehicles')
            .find(scope, { projection: { _id: 1 } })
            .toArray();
        const holidays = await db
            .collection('holidays')
            .find({
            date: { $gte: from, $lte: to },
            ...(location === 'all'
                ? {}
                : {
                    $or: [
                        { scope: 'ALL' },
                        {
                            scope: 'DIVISIONS',
                            divisionIds: new Types.ObjectId(location),
                        },
                        {
                            scope: 'VEHICLES',
                            vehicleIds: { $in: vehicles.map((v) => v._id) },
                        },
                    ],
                }),
        })
            .sort({ date: 1 })
            .toArray();
        const [items, total, statuses] = await Promise.all([
            db
                .collection('pickups')
                .find(filter, {
                projection: {
                    pickupCode: 1,
                    status: 1,
                    scheduledDate: 1,
                    timeSlotSnapshot: 1,
                    'assignment.employeeName': 1,
                },
            })
                .sort({ scheduledDate: 1, 'timeSlotSnapshot.startTime': 1 })
                .limit(500)
                .toArray(),
            db.collection('pickups').countDocuments(filter),
            db
                .collection('pickups')
                .aggregate([
                { $match: filter },
                { $group: { _id: '$status', count: { $sum: 1 } } },
            ])
                .toArray(),
        ]);
        const today = new Intl.DateTimeFormat('en-CA', {
            timeZone: 'Asia/Kolkata',
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
        }).format(new Date());
        const horizon = new Date(today + 'T00:00:00Z');
        horizon.setUTCDate(horizon.getUTCDate() + 30);
        const upcomingFilter = {
            date: { $gte: today, $lte: horizon.toISOString().slice(0, 10) },
            ...(location === 'all'
                ? {}
                : {
                    $or: [
                        { scope: 'ALL' },
                        { scope: 'DIVISIONS', divisionIds: new Types.ObjectId(location) },
                        {
                            scope: 'VEHICLES',
                            vehicleIds: { $in: vehicles.map((v) => v._id) },
                        },
                    ],
                }),
        };
        const upcomingHolidays = await db
            .collection('holidays')
            .find(upcomingFilter)
            .sort({ date: 1 })
            .limit(20)
            .toArray();
        return {
            items,
            total,
            truncated: total > items.length,
            holidays,
            upcomingHolidays,
            statuses,
            from,
            to,
            location,
        };
    }
    async settlementExceptions(user, location, page) {
        if (!['SUPER_ADMIN', 'ACCOUNTANT'].includes(user.staffRole || ''))
            throw new ForbiddenException('Finance access required.');
        const scope = await this.scope(user, location);
        if (!/^\d+$/.test(page) || Number(page) < 1 || Number(page) > 1000000)
            throw new BadRequestException('Invalid page.');
        const rows = await this.connection
            .db.collection('settlements')
            .aggregate([
            { $match: { status: { $in: ['FAILED', 'PENDING'] } } },
            {
                $lookup: {
                    from: 'pickups',
                    localField: 'pickupId',
                    foreignField: '_id',
                    as: 'pickup',
                },
            },
            { $unwind: '$pickup' },
            ...(Object.keys(scope).length
                ? [{ $match: { 'pickup.divisionId': scope.divisionId } }]
                : []),
            {
                $facet: {
                    items: [
                        { $sort: { updatedAt: 1, _id: 1 } },
                        { $skip: (Number(page) - 1) * 20 },
                        { $limit: 20 },
                        {
                            $project: {
                                status: 1,
                                amount: 1,
                                type: 1,
                                updatedAt: 1,
                                code: '$pickup.pickupCode',
                            },
                        },
                    ],
                    totals: [{ $count: 'count' }],
                },
            },
        ])
            .toArray();
        return {
            items: rows[0]?.items || [],
            total: rows[0]?.totals?.[0]?.count || 0,
        };
    }
    async inventoryRecords(user, location, kind, page) {
        const scope = await this.scope(user, location);
        const collections = {
            stock: 'operations_yard_stock',
            shortages: 'operations_yard_reconciliations',
            inward: 'operations_inward_vouchers',
            outward: 'operations_outward_dispatches',
        };
        if (!collections[kind] ||
            !/^\d+$/.test(page) ||
            Number(page) < 1 ||
            Number(page) > 1000000)
            throw new BadRequestException('Invalid inventory filter.');
        const filter = {
            ...(Object.keys(scope).length
                ? scope
                : { divisionId: { $type: 'objectId' } }),
            ...(kind === 'shortages' ? { status: 'WEIGHT_SHORTAGE_FLAGGED' } : {}),
        };
        const db = this.connection.db;
        const collection = db.collection(collections[kind]);
        const [items, total] = await Promise.all([
            collection
                .find(filter, {
                projection: {
                    voucherNumber: 1,
                    gatePassNumber: 1,
                    vehicleReg: 1,
                    date: 1,
                    createdAt: 1,
                    status: 1,
                    categoryName: 1,
                    productName: 1,
                    currentTonnageKg: 1,
                    totalNetKg: 1,
                    dispatchedWeightKg: 1,
                    weightVarianceKg: 1,
                    physicalYardScaleKg: 1,
                },
            })
                .sort({ createdAt: -1, _id: 1 })
                .skip((Number(page) - 1) * 20)
                .limit(20)
                .toArray(),
            collection.countDocuments(filter),
        ]);
        return { items, total, page: Number(page), kind, location };
    }
    async records(user, location, status, page) {
        const scope = await this.scope(user, location);
        if (![...open, 'OVERDUE'].includes(status))
            throw new BadRequestException('Invalid dashboard record filter.');
        const today = new Intl.DateTimeFormat('en-CA', {
            timeZone: 'Asia/Kolkata',
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
        }).format(new Date());
        const filter = status === 'OVERDUE'
            ? {
                ...scope,
                status: { $in: warningStatuses },
                scheduledDate: { $lt: today },
            }
            : { ...scope, status };
        if (!/^\d+$/.test(page) || Number(page) < 1 || Number(page) > 1000000)
            throw new BadRequestException('Invalid page.');
        const index = Number(page);
        const db = this.connection.db;
        const [items, total] = await Promise.all([
            db
                .collection('pickups')
                .find(filter, {
                projection: {
                    pickupCode: 1,
                    status: 1,
                    scheduledDate: 1,
                    timeSlotSnapshot: 1,
                    addressSnapshot: 1,
                    'assignment.employeeName': 1,
                    'assignment.vehicleNumber': 1,
                    preparation: 1,
                },
            })
                .sort({ createdAt: 1 })
                .skip((index - 1) * 20)
                .limit(20)
                .toArray(),
            db.collection('pickups').countDocuments(filter),
        ]);
        return { items, total, page: index };
    }
    async overview(user, from, to, location = 'all') {
        const { start, end } = dashboardRange(from, to);
        const db = this.connection.db;
        const superAdmin = user.staffRole === 'SUPER_ADMIN';
        const financial = superAdmin || user.staffRole === 'ACCOUNTANT';
        const scope = await this.scope(user, location);
        const span = { $gte: start, $lt: end };
        const created = { ...scope, createdAt: span };
        const completed = {
            ...scope,
            status: 'COMPLETED',
            'timestamps.completedAt': span,
        };
        const active = { ...scope, status: { $in: open } };
        const aggregate = (collection, pipeline) => db.collection(collection).aggregate(pipeline).toArray();
        const categoryGroup = (amount) => [
            ...(amount === '$items.amount'
                ? [
                    { $match: scope },
                    {
                        $lookup: {
                            from: 'settlements',
                            localField: '_id',
                            foreignField: 'pickupId',
                            as: 'paid',
                        },
                    },
                    {
                        $match: {
                            paid: {
                                $elemMatch: {
                                    status: 'COMPLETED',
                                    type: { $in: ['CASH', 'UPI'] },
                                    settledAt: span,
                                },
                            },
                        },
                    },
                ]
                : [{ $match: completed }]),
            { $unwind: '$items' },
            { $group: { _id: '$items.categoryId', value: { $sum: amount } } },
            {
                $lookup: {
                    from: 'scrapcategories',
                    localField: '_id',
                    foreignField: '_id',
                    as: 'category',
                },
            },
            {
                $project: {
                    _id: 0,
                    label: {
                        $ifNull: [
                            { $arrayElemAt: ['$category.name', 0] },
                            'Unclassified measured items',
                        ],
                    },
                    value: 1,
                },
            },
            { $sort: { value: -1 } },
            { $limit: 12 },
        ];
        const [period, done, pending, trend, completedTrend, requests, weights, values, productivity, actions, events, missingOwnership,] = await Promise.all([
            db.collection('pickups').countDocuments(created),
            aggregate('pickups', [
                { $match: completed },
                {
                    $group: {
                        _id: null,
                        count: { $sum: 1 },
                        grams: { $sum: '$totals.netWeightGrams' },
                        missingItems: {
                            $sum: {
                                $cond: [
                                    { $gt: [{ $size: { $ifNull: ['$items', []] } }, 0] },
                                    0,
                                    1,
                                ],
                            },
                        },
                    },
                },
            ]),
            db
                .collection('pickups')
                .countDocuments({ ...created, status: { $in: open } }),
            aggregate('pickups', [
                { $match: { ...created, status: { $in: open } } },
                { $group: { _id: key('$createdAt'), value: { $sum: 1 } } },
            ]),
            aggregate('pickups', [
                { $match: completed },
                { $group: { _id: key('$timestamps.completedAt'), value: { $sum: 1 } } },
            ]),
            aggregate('pickups', [
                { $match: created },
                { $unwind: '$categories' },
                { $group: { _id: { pickup: '$_id', category: '$categories' } } },
                { $group: { _id: '$_id.category', value: { $sum: 1 } } },
                {
                    $lookup: {
                        from: 'scrapcategories',
                        localField: '_id',
                        foreignField: '_id',
                        as: 'category',
                    },
                },
                {
                    $project: {
                        _id: 0,
                        label: {
                            $ifNull: [
                                { $arrayElemAt: ['$category.name', 0] },
                                'Unclassified category',
                            ],
                        },
                        value: 1,
                    },
                },
                { $sort: { value: -1 } },
                { $limit: 12 },
            ]),
            aggregate('pickups', categoryGroup('$items.netWeightGrams')),
            financial ? aggregate('pickups', categoryGroup('$items.amount')) : [],
            aggregate('pickups', [
                { $match: completed },
                {
                    $group: {
                        _id: '$assignment.employeeProfileId',
                        label: { $first: '$assignment.employeeName' },
                        value: { $sum: 1 },
                    },
                },
                {
                    $project: {
                        _id: 0,
                        label: { $ifNull: ['$label', 'Unattributed employee'] },
                        value: 1,
                    },
                },
                { $sort: { value: -1 } },
                { $limit: 8 },
            ]),
            aggregate('pickups', [
                { $match: active },
                {
                    $group: {
                        _id: '$status',
                        count: { $sum: 1 },
                        oldest: { $min: '$createdAt' },
                    },
                },
            ]),
            aggregate('pickupevents', [
                { $match: { occurredAt: span } },
                {
                    $lookup: {
                        from: 'pickups',
                        localField: 'pickupId',
                        foreignField: '_id',
                        as: 'pickup',
                    },
                },
                { $unwind: '$pickup' },
                ...(location === 'all'
                    ? []
                    : [
                        { $match: { 'pickup.divisionId': new Types.ObjectId(location) } },
                    ]),
                {
                    $match: {
                        eventType: {
                            $in: [
                                'STATUS_COMPLETED',
                                'STATUS_ASSIGNED',
                                'STATUS_SETTLED',
                                'STATUS_FAILED',
                            ],
                        },
                    },
                },
                { $sort: { occurredAt: -1, _id: -1 } },
                { $limit: 5 },
                {
                    $project: {
                        eventType: 1,
                        occurredAt: 1,
                        pickupId: 1,
                        code: '$pickup.pickupCode',
                    },
                },
            ]),
            superAdmin
                ? db.collection('pickups').countDocuments({ divisionId: null })
                : 0,
        ]);
        const customerMix = await aggregate('pickups', [
            { $match: created },
            { $group: { _id: '$customerId' } },
            {
                $lookup: {
                    from: 'pickups',
                    let: { customer: '$_id' },
                    pipeline: [
                        { $match: { $expr: { $eq: ['$customerId', '$$customer'] } } },
                        { $sort: { createdAt: 1 } },
                        { $limit: 1 },
                        { $project: { createdAt: 1 } },
                    ],
                    as: 'first',
                },
            },
            {
                $group: {
                    _id: {
                        $cond: [
                            { $gte: [{ $arrayElemAt: ['$first.createdAt', 0] }, start] },
                            'First-time requesters',
                            'Returning requesters',
                        ],
                    },
                    value: { $sum: 1 },
                },
            },
            { $project: { _id: 0, label: '$_id', value: 1 } },
        ]);
        const now = new Date();
        const today = new Intl.DateTimeFormat('en-CA', {
            timeZone: 'Asia/Kolkata',
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
        }).format(now);
        const overdue = await db.collection('pickups').countDocuments({
            ...scope,
            status: { $in: warningStatuses },
            scheduledDate: { $lt: today },
        });
        const findAction = (statuses) => actions
            .filter((a) => statuses.includes(a._id))
            .reduce((n, a) => n + a.count, 0);
        const attention = [
            'REQUESTED',
            'SCHEDULED',
            'SUMMARY_READY',
            'PAYMENT_PENDING',
        ]
            .map((status) => ({
            id: status,
            label: {
                REQUESTED: 'New pickup requests',
                SCHEDULED: 'Scheduled pickups awaiting dispatch',
                SUMMARY_READY: 'Customer confirmations pending',
                PAYMENT_PENDING: 'Payments pending',
            }[status],
            count: findAction([status]),
            priority: ['REQUESTED', 'SCHEDULED'].includes(status)
                ? 'High'
                : 'Medium',
            href: '/pickups?status=' + status,
        }))
            .filter((a) => a.count > 0);
        let settlements = unavailable('Finance access required.');
        if (financial) {
            const rows = await aggregate('settlements', [
                {
                    $match: {
                        status: 'COMPLETED',
                        type: { $in: ['CASH', 'UPI'] },
                        settledAt: span,
                    },
                },
                {
                    $lookup: {
                        from: 'pickups',
                        localField: 'pickupId',
                        foreignField: '_id',
                        as: 'pickup',
                    },
                },
                { $unwind: '$pickup' },
                ...(location === 'all'
                    ? []
                    : [
                        { $match: { 'pickup.divisionId': new Types.ObjectId(location) } },
                    ]),
                { $group: { _id: key('$settledAt'), value: { $sum: '$amount' } } },
                { $sort: { _id: 1 } },
            ]);
            settlements = {
                available: true,
                total: rows.reduce((n, r) => n + r.value, 0),
                series: rows.map((r) => ({ label: r._id, value: r.value })),
            };
        }
        const operations = await dashboardOperations(db, scope, start, end, financial);
        const sourcePickups = await db.collection('pickups').countDocuments(scope);
        const emptyMessage = sourcePickups === 0
            ? location === 'all'
                ? 'No pickup records exist yet.'
                : 'No pickup records belong to this Service Location.'
            : 'No records match this date range.';
        const inventoryIssues = operations.inventory.exceptions.reduce((n, r) => n + r.value, 0);
        if (inventoryIssues &&
            ['SUPER_ADMIN', 'YARD_MANAGER', 'ACCOUNTANT'].includes(user.staffRole || ''))
            attention.push({
                id: 'INVENTORY_SHORTAGES',
                label: 'Inventory shortages',
                count: inventoryIssues,
                priority: 'High',
                href: '/inward?dashboardInventory=shortages',
            });
        const financialIssues = operations.paymentIssues.reduce((n, r) => n + r.value, 0);
        const overlap = operations.paymentIssues.reduce((n, r) => n + r.paymentPickupOverlap, 0);
        const pendingPayment = attention.find((a) => a.id === 'PAYMENT_PENDING');
        if (pendingPayment)
            pendingPayment.count = Math.max(0, pendingPayment.count - overlap);
        if (financialIssues)
            attention.push({
                id: 'SETTLEMENT_EXCEPTIONS',
                label: 'Settlement exceptions',
                count: financialIssues,
                priority: 'High',
                href: '/finance?dashboardExceptions=true',
            });
        const timeline = [];
        for (let date = new Date(`${from}T00:00:00Z`); date <= new Date(`${to}T00:00:00Z`); date = new Date(date.getTime() + 86400000)) {
            const day = date.toISOString().slice(0, 10);
            timeline.push({
                label: day,
                completed: completedTrend.find((r) => r._id === day)?.value || 0,
                pending: trend.find((r) => r._id === day)?.value || 0,
            });
        }
        return {
            emptyMessage,
            updatedAt: now.toISOString(),
            from,
            to,
            location,
            missingOwnership,
            definitions: {
                pickups: 'Bookings created in period; pending is their current open status.',
                completed: 'Pickups completed in period, regardless of booking date.',
                collected: 'Authoritative net grams on completed pickups.',
                purchase: 'Completed CASH/UPI settlements by settlement date; donation excluded.',
                current: 'Attention and operational warnings are current snapshots.',
            },
            kpis: {
                total: period,
                completed: done[0]?.count || 0,
                pending,
                netGrams: done[0]?.grams || 0,
                purchasePaise: settlements.available ? settlements.total || 0 : null,
            },
            attention: attention.filter((a) => a.count > 0),
            timeline,
            customerMix,
            requests,
            weights,
            categoryValues: financial ? values : null,
            missingMeasuredPickups: done[0]?.missingItems || 0,
            productivity,
            settlements,
            ...operations,
            events: [
                ...events.map((e) => ({
                    id: String(e._id),
                    label: String(e.eventType)
                        .replace('STATUS_', '')
                        .replaceAll('_', ' '),
                    code: e.code,
                    at: e.occurredAt,
                    href: '/pickups?pickup=' + encodeURIComponent(e.code),
                })),
                ...(['SUPER_ADMIN', 'YARD_MANAGER', 'ACCOUNTANT'].includes(user.staffRole || '')
                    ? operations.activities
                    : []),
            ]
                .sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime())
                .slice(0, 5),
            alerts: overdue > 0
                ? [
                    {
                        id: 'overdue',
                        label: 'Open pickups scheduled before today',
                        count: overdue,
                        priority: 'High',
                        href: '/pickups?status=OVERDUE',
                    },
                ]
                : [],
        };
    }
};
DashboardService = __decorate([
    Injectable(),
    __param(0, InjectConnection()),
    __param(1, Optional()),
    __metadata("design:paramtypes", [Function, TransactionRunner])
], DashboardService);
export { DashboardService };
let DashboardController = class DashboardController {
    dashboard;
    constructor(dashboard) {
        this.dashboard = dashboard;
    }
    settlementExceptions(user, location = 'all', page = '1') {
        return this.dashboard.settlementExceptions(user, location, page);
    }
    inventoryRecords(user, location = 'all', kind = 'stock', page = '1') {
        return this.dashboard.inventoryRecords(user, location, kind, page);
    }
    staffLocation(user, id, dto) {
        return this.dashboard.staffLocation(user, id, dto.divisionId);
    }
    locations(user) {
        return this.dashboard.locations(user);
    }
    calendar(user, from = '', to = '', location = 'all') {
        return this.dashboard.calendar(user, from, to, location);
    }
    records(user, location = 'all', status = '', page = '1') {
        return this.dashboard.records(user, location, status, page);
    }
    overview(user, from = '', to = '', location = 'all') {
        return this.dashboard.overview(user, from, to, location);
    }
};
__decorate([
    Get('settlement-exceptions'),
    StaffAccess({ read: [StaffRole.ACCOUNTANT] }),
    __param(0, CurrentUser()),
    __param(1, Query('location')),
    __param(2, Query('page')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object, Object]),
    __metadata("design:returntype", void 0)
], DashboardController.prototype, "settlementExceptions", null);
__decorate([
    Get('inventory-records'),
    StaffAccess({ read: [StaffRole.YARD_MANAGER, StaffRole.ACCOUNTANT] }),
    __param(0, CurrentUser()),
    __param(1, Query('location')),
    __param(2, Query('kind')),
    __param(3, Query('page')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object, Object, Object]),
    __metadata("design:returntype", void 0)
], DashboardController.prototype, "inventoryRecords", null);
__decorate([
    Patch('staff-location/:id'),
    StaffAccess({ write: [] }),
    __param(0, CurrentUser()),
    __param(1, Param('id')),
    __param(2, Body()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String, StaffLocationDto]),
    __metadata("design:returntype", void 0)
], DashboardController.prototype, "staffLocation", null);
__decorate([
    Get('locations'),
    StaffAccess({ read: ALL_STAFF }),
    __param(0, CurrentUser()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", void 0)
], DashboardController.prototype, "locations", null);
__decorate([
    Get('calendar'),
    StaffAccess({ read: ALL_STAFF }),
    __param(0, CurrentUser()),
    __param(1, Query('from')),
    __param(2, Query('to')),
    __param(3, Query('location')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object, Object, Object]),
    __metadata("design:returntype", void 0)
], DashboardController.prototype, "calendar", null);
__decorate([
    Get('records'),
    StaffAccess({ read: ALL_STAFF }),
    __param(0, CurrentUser()),
    __param(1, Query('location')),
    __param(2, Query('status')),
    __param(3, Query('page')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object, Object, Object]),
    __metadata("design:returntype", void 0)
], DashboardController.prototype, "records", null);
__decorate([
    Get(),
    StaffAccess({ read: ALL_STAFF }),
    __param(0, CurrentUser()),
    __param(1, Query('from')),
    __param(2, Query('to')),
    __param(3, Query('location')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object, Object, Object]),
    __metadata("design:returntype", void 0)
], DashboardController.prototype, "overview", null);
DashboardController = __decorate([
    Controller('api/v1/admin/dashboard'),
    UseGuards(JwtAuthGuard, RolesGuard),
    Roles(UserRole.ADMIN),
    __metadata("design:paramtypes", [DashboardService])
], DashboardController);
export { DashboardController };
//# sourceMappingURL=dashboard.controller.js.map