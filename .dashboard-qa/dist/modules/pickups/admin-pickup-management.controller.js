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
import { BadRequestException, Controller, Get, Query, UseGuards, ForbiddenException, } from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import { Types } from 'mongoose';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard.js';
import { RolesGuard } from '../../common/guards/roles.guard.js';
import { Roles, UserRole } from '../../common/decorators/roles.decorator.js';
import { StaffAccess, StaffRole, } from '../../common/decorators/staff-access.decorator.js';
import { CurrentUser, } from '../../common/decorators/current-user.decorator.js';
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
const active = open.slice(3);
const filters = {
    unassigned: {
        status: { $in: ['REQUESTED', 'SCHEDULED'] },
        'assignment.employeeProfileId': null,
    },
    assigned: { status: 'ASSIGNED' },
    scheduled: { status: 'SCHEDULED' },
    in_progress: { status: { $in: active } },
    completed: { status: 'COMPLETED' },
    cancelled: { status: 'CANCELLED' },
    failed: { status: 'FAILED' },
    needs_attention: {
        status: {
            $in: [
                'REQUESTED',
                'SCHEDULED',
                'SUMMARY_READY',
                'PAYMENT_PENDING',
                'FAILED',
            ],
        },
    },
};
const fields = [
    'createdAt',
    'requestedAt',
    'scheduledDate',
    'status',
    'customerName',
    'completedAt',
    'locationName',
    'assignmentStatus',
];
const date = (value) => !value ||
    (/^\d{4}-\d{2}-\d{2}$/.test(value) &&
        !Number.isNaN(Date.parse(value)) &&
        new Date(value).toISOString().slice(0, 10) === value);
let AdminPickupManagementController = class AdminPickupManagementController {
    connection;
    constructor(connection) {
        this.connection = connection;
    }
    async list(user, q) {
        const db = this.connection.db;
        const page = Number(q.page || '1'), limit = Number(q.limit || '20');
        if (!Number.isInteger(page) ||
            page < 1 ||
            page > 100000 ||
            ![10, 20, 50].includes(limit) ||
            (q.search?.length || 0) > 80 ||
            !['', 'asc', 'desc'].includes(q.direction || '') ||
            (q.sort && !fields.includes(q.sort)) ||
            (q.quick &&
                q.quick !== 'all' &&
                q.quick !== 'overdue' &&
                !filters[q.quick]) ||
            (q.status &&
                ![...open, 'COMPLETED', 'CANCELLED', 'FAILED'].includes(q.status)) ||
            (q.assignment && !['assigned', 'unassigned'].includes(q.assignment)) ||
            (q.employee && !Types.ObjectId.isValid(q.employee)) ||
            (q.category && !Types.ObjectId.isValid(q.category)) ||
            (q.paymentStatus &&
                !['COMPLETED', 'PENDING', 'FAILED'].includes(q.paymentStatus)) ||
            (q.vehicle && q.vehicle.length > 32))
            throw new BadRequestException('Invalid pickup filters.');
        for (const key of [
            'requestedFrom',
            'requestedTo',
            'scheduledFrom',
            'scheduledTo',
            'createdFrom',
            'createdTo',
            'completedFrom',
            'completedTo',
        ])
            if (!date(q[key]))
                throw new BadRequestException('Invalid pickup date.');
        let location = q.location || 'all';
        if (user.staffRole !== 'SUPER_ADMIN') {
            const staff = await db
                .collection('admincredentials')
                .findOne({ userId: new Types.ObjectId(user.userId) });
            if (!staff?.divisionId ||
                (location !== 'all' && String(staff.divisionId) !== location))
                throw new ForbiddenException('Service Location access is not configured.');
            location = String(staff.divisionId);
        }
        if (location !== 'all' && !Types.ObjectId.isValid(location))
            throw new BadRequestException('Invalid Service Location.');
        const scope = location === 'all' ? {} : { divisionId: new Types.ObjectId(location) };
        const match = {
            ...scope,
            ...filters[q.quick],
        };
        if (q.quick === 'overdue') {
            match.status = { $in: open };
            match.scheduledDate = {
                $lt: new Intl.DateTimeFormat('en-CA', {
                    timeZone: 'Asia/Kolkata',
                    year: 'numeric',
                    month: '2-digit',
                    day: '2-digit',
                }).format(new Date()),
            };
        }
        if (q.status)
            match.status = q.status;
        if (q.assignment === 'unassigned')
            match['assignment.employeeProfileId'] = null;
        if (q.assignment === 'assigned')
            match['assignment.employeeProfileId'] = { $ne: null };
        if (q.employee && Types.ObjectId.isValid(q.employee))
            match['assignment.employeeProfileId'] = new Types.ObjectId(q.employee);
        if (q.vehicle)
            match['assignment.vehicleNumber'] = q.vehicle;
        if (q.category && Types.ObjectId.isValid(q.category))
            match.categories = new Types.ObjectId(q.category);
        const range = (field, from, to) => {
            if (from || to)
                match[field] = {
                    ...(from ? { $gte: from } : {}),
                    ...(to ? { $lte: to } : {}),
                };
        };
        range('scheduledDate', q.scheduledFrom, q.scheduledTo);
        for (const [field, from, to] of [
            ['createdAt', 'createdFrom', 'createdTo'],
            ['timestamps.completedAt', 'completedFrom', 'completedTo'],
            ['timestamps.requestedAt', 'requestedFrom', 'requestedTo'],
        ])
            if (q[from] || q[to])
                match[field] = {
                    ...(q[from] ? { $gte: new Date(q[from] + 'T00:00:00+05:30') } : {}),
                    ...(q[to]
                        ? {
                            $lt: new Date(new Date(q[to] + 'T00:00:00+05:30').getTime() + 86400000),
                        }
                        : {}),
                };
        const join = [
            {
                $lookup: {
                    from: 'customerprofiles',
                    localField: 'customerId',
                    foreignField: 'userId',
                    as: 'customer',
                },
            },
            {
                $lookup: {
                    from: 'users',
                    localField: 'customerId',
                    foreignField: '_id',
                    as: 'account',
                },
            },
            {
                $lookup: {
                    from: 'divisions',
                    localField: 'divisionId',
                    foreignField: '_id',
                    as: 'location',
                },
            },
            {
                $lookup: {
                    from: 'scrapcategories',
                    localField: 'categories',
                    foreignField: '_id',
                    as: 'categoryRecords',
                },
            },
            {
                $set: {
                    categoryNames: '$categoryRecords.name',
                    customerName: {
                        $ifNull: [{ $arrayElemAt: ['$customer.fullName', 0] }, 'Customer'],
                    },
                    customerPhone: { $arrayElemAt: ['$account.mobile', 0] },
                    locationName: {
                        $ifNull: [{ $arrayElemAt: ['$location.name', 0] }, 'Unallocated'],
                    },
                    completedAt: '$timestamps.completedAt',
                    assignmentStatus: {
                        $cond: [
                            { $ifNull: ['$assignment.employeeProfileId', false] },
                            'Assigned',
                            'Unassigned',
                        ],
                    },
                },
            },
        ];
        const search = q.search?.trim();
        const escaped = search?.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const stages = [{ $match: match }, ...join];
        if (escaped)
            stages.push({
                $match: {
                    $or: [
                        'pickupCode',
                        'customerName',
                        ...(['SUPER_ADMIN', 'DISPATCHER'].includes(user.staffRole || '')
                            ? ['customerPhone']
                            : []),
                        'addressSnapshot.line1',
                        'addressSnapshot.line2',
                        'addressSnapshot.city',
                        'assignment.employeeName',
                        'assignment.vehicleNumber',
                    ].map((f) => ({ [f]: { $regex: escaped, $options: 'i' } })),
                },
            });
        if (q.paymentStatus)
            stages.push({
                $lookup: {
                    from: 'settlements',
                    localField: '_id',
                    foreignField: 'pickupId',
                    as: 'settlement',
                },
            }, { $match: { 'settlement.status': q.paymentStatus } });
        const sortField = {
            requestedAt: 'timestamps.requestedAt',
            customerName: 'customerName',
            completedAt: 'completedAt',
            locationName: 'locationName',
            assignmentStatus: 'assignmentStatus',
        };
        const sort = sortField[q.sort] || q.sort || 'createdAt';
        const [result] = await db
            .collection('pickups')
            .aggregate([
            ...stages,
            {
                $facet: {
                    count: [{ $count: 'total' }],
                    items: [
                        { $sort: { [sort]: q.direction === 'asc' ? 1 : -1, _id: -1 } },
                        { $skip: (page - 1) * limit },
                        { $limit: limit },
                        {
                            $project: {
                                customer: 0,
                                account: 0,
                                location: 0,
                                categoryRecords: 0,
                                settlement: 0,
                            },
                        },
                    ],
                },
            },
        ])
            .toArray();
        const summary = await db
            .collection('pickups')
            .aggregate([
            { $match: scope },
            {
                $group: {
                    _id: null,
                    total: { $sum: 1 },
                    unassigned: {
                        $sum: {
                            $cond: [
                                {
                                    $and: [
                                        { $in: ['$status', ['REQUESTED', 'SCHEDULED']] },
                                        { $not: ['$assignment.employeeProfileId'] },
                                    ],
                                },
                                1,
                                0,
                            ],
                        },
                    },
                    assigned: {
                        $sum: { $cond: [{ $eq: ['$status', 'ASSIGNED'] }, 1, 0] },
                    },
                    inProgress: {
                        $sum: { $cond: [{ $in: ['$status', active] }, 1, 0] },
                    },
                    completed: {
                        $sum: { $cond: [{ $eq: ['$status', 'COMPLETED'] }, 1, 0] },
                    },
                    cancelled: {
                        $sum: { $cond: [{ $eq: ['$status', 'CANCELLED'] }, 1, 0] },
                    },
                    needsAttention: {
                        $sum: {
                            $cond: [
                                {
                                    $in: [
                                        '$status',
                                        [
                                            'REQUESTED',
                                            'SCHEDULED',
                                            'SUMMARY_READY',
                                            'PAYMENT_PENDING',
                                            'FAILED',
                                        ],
                                    ],
                                },
                                1,
                                0,
                            ],
                        },
                    },
                },
            },
        ])
            .toArray();
        const items = result?.items || [];
        if (!['SUPER_ADMIN', 'DISPATCHER'].includes(user.staffRole || ''))
            for (const item of items)
                delete item.customerPhone;
        return {
            items,
            total: result?.count?.[0]?.total || 0,
            page,
            limit,
            summary: summary[0] || {
                total: 0,
                unassigned: 0,
                assigned: 0,
                inProgress: 0,
                completed: 0,
                cancelled: 0,
                needsAttention: 0,
            },
            location,
        };
    }
};
__decorate([
    Get(),
    StaffAccess({
        read: [StaffRole.DISPATCHER, StaffRole.ACCOUNTANT, StaffRole.YARD_MANAGER],
    }),
    __param(0, CurrentUser()),
    __param(1, Query()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object]),
    __metadata("design:returntype", Promise)
], AdminPickupManagementController.prototype, "list", null);
AdminPickupManagementController = __decorate([
    Controller('api/v1/admin/pickups/management'),
    UseGuards(JwtAuthGuard, RolesGuard),
    Roles(UserRole.ADMIN),
    __param(0, InjectConnection()),
    __metadata("design:paramtypes", [Function])
], AdminPickupManagementController);
export { AdminPickupManagementController };
//# sourceMappingURL=admin-pickup-management.controller.js.map