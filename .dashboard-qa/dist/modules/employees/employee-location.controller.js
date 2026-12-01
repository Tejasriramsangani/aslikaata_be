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
import { BadRequestException, Body, Controller, ForbiddenException, Get, Param, Patch, Post, Query, UseGuards, } from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import { Types } from 'mongoose';
import { IsMongoId, IsOptional, IsString, Length, Matches, } from 'class-validator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard.js';
import { RolesGuard } from '../../common/guards/roles.guard.js';
import { Roles, UserRole } from '../../common/decorators/roles.decorator.js';
import { StaffAccess, StaffRole, } from '../../common/decorators/staff-access.decorator.js';
import { CurrentUser, } from '../../common/decorators/current-user.decorator.js';
import { TransactionRunner } from '../../common/database/transaction-runner.js';
import { SequenceService } from '../../common/database/sequence.service.js';
class AllocationDto {
    divisionId;
    fullName;
    mobile;
}
__decorate([
    IsMongoId(),
    __metadata("design:type", String)
], AllocationDto.prototype, "divisionId", void 0);
__decorate([
    IsOptional(),
    IsString(),
    Length(2, 100),
    __metadata("design:type", String)
], AllocationDto.prototype, "fullName", void 0);
__decorate([
    IsOptional(),
    Matches(/^[6-9]\d{9}$/),
    __metadata("design:type", String)
], AllocationDto.prototype, "mobile", void 0);
let EmployeeLocationController = class EmployeeLocationController {
    connection;
    transactions;
    sequence;
    constructor(connection, transactions, sequence) {
        this.connection = connection;
        this.transactions = transactions;
        this.sequence = sequence;
    }
    async allowed(user, divisionId) {
        if (!/^[a-f\d]{24}$/i.test(divisionId))
            throw new BadRequestException('Select a valid Service Location.');
        if (user.staffRole !== 'SUPER_ADMIN') {
            const credential = await this.connection
                .db.collection('admincredentials')
                .findOne({ userId: new Types.ObjectId(user.userId) });
            if (String(credential?.divisionId) !== divisionId)
                throw new ForbiddenException('Service Location is outside your allocation.');
        }
        if (!(await this.connection
            .db.collection('divisions')
            .findOne({ _id: new Types.ObjectId(divisionId), isActive: true })))
            throw new BadRequestException('Choose an active Service Location.');
    }
    async list(user, location) {
        if (user.staffRole !== 'SUPER_ADMIN' || location)
            await this.allowed(user, location || '');
        return this.connection
            .db.collection('employeeprofiles')
            .find(location ? { divisionId: new Types.ObjectId(location) } : {}, {
            projection: { fullName: 1, employeeCode: 1, divisionId: 1, status: 1 },
        })
            .sort({ fullName: 1 })
            .limit(500)
            .toArray();
    }
    async create(user, dto) {
        await this.allowed(user, dto.divisionId);
        if (!dto.mobile || !dto.fullName?.trim())
            throw new BadRequestException('Name and mobile number are required.');
        const db = this.connection.db;
        const code = await this.sequence.generateEmployeeCode(async (employeeCode) => !!(await db.collection('employeeprofiles').findOne({ employeeCode })));
        return this.transactions.runInTransaction(async (session) => {
            if (!session)
                throw new BadRequestException('Employee creation requires a transaction.');
            let account = await db
                .collection('users')
                .findOne({ mobile: { $in: [dto.mobile, '+91' + dto.mobile] } }, { session });
            const now = new Date();
            if (account &&
                (!account.roles?.includes('EMPLOYEE') || account.status !== 'ACTIVE'))
                throw new BadRequestException('Existing account requires the current employee approval workflow.');
            if (!account) {
                const _id = new Types.ObjectId();
                await db.collection('users').insertOne({
                    _id,
                    mobile: dto.mobile,
                    roles: ['EMPLOYEE'],
                    status: 'ACTIVE',
                    createdAt: now,
                    updatedAt: now,
                }, { session });
                account = { _id };
            }
            if (await db
                .collection('employeeprofiles')
                .findOne({ userId: account._id }, { session }))
                throw new BadRequestException('Employee already exists. Use Edit Employee.');
            const profile = {
                _id: new Types.ObjectId(),
                userId: account._id,
                fullName: dto.fullName.trim(),
                employeeCode: code,
                divisionId: new Types.ObjectId(dto.divisionId),
                status: 'ONBOARDING',
                onDuty: false,
                createdAt: now,
                updatedAt: now,
            };
            await db.collection('employeeprofiles').insertOne(profile, { session });
            await db.collection('auditlogs').insertOne({
                action: 'EMPLOYEE_CREATED',
                actorId: new Types.ObjectId(user.userId),
                actorRole: user.staffRole,
                resource: 'EmployeeProfile',
                resourceId: String(profile._id),
                createdAt: now,
                entityId: profile._id,
                divisionId: profile.divisionId,
                occurredAt: now,
            }, { session });
            return profile;
        });
    }
    async edit(user, id, dto) {
        if (!/^[a-f\d]{24}$/i.test(id))
            throw new BadRequestException('Invalid employee.');
        await this.allowed(user, dto.divisionId);
        return this.transactions.runInTransaction(async (session) => {
            if (!session)
                throw new BadRequestException('Employee edit requires a transaction.');
            const db = this.connection.db;
            const existing = await db
                .collection('employeeprofiles')
                .findOne({ _id: new Types.ObjectId(id) }, { session });
            if (!existing)
                throw new BadRequestException('Employee no longer exists.');
            if (user.staffRole !== 'SUPER_ADMIN' &&
                String(existing.divisionId) !== dto.divisionId)
                throw new ForbiddenException('Cross-location relocation requires Super Admin.');
            const patch = {
                divisionId: new Types.ObjectId(dto.divisionId),
                ...(dto.fullName?.trim() ? { fullName: dto.fullName.trim() } : {}),
                updatedAt: new Date(),
            };
            await db
                .collection('employeeprofiles')
                .updateOne({ _id: existing._id }, { $set: patch }, { session });
            await db.collection('auditlogs').insertOne({
                action: 'EMPLOYEE_LOCATION_CHANGED',
                actorId: new Types.ObjectId(user.userId),
                actorRole: user.staffRole,
                resource: 'EmployeeProfile',
                resourceId: String(existing._id),
                createdAt: new Date(),
                entityId: existing._id,
                beforeDivisionId: existing.divisionId || null,
                divisionId: patch.divisionId,
                occurredAt: new Date(),
            }, { session });
            return { ...existing, ...patch };
        });
    }
};
__decorate([
    Get(),
    StaffAccess({ read: [StaffRole.DISPATCHER] }),
    __param(0, CurrentUser()),
    __param(1, Query('location')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String]),
    __metadata("design:returntype", Promise)
], EmployeeLocationController.prototype, "list", null);
__decorate([
    Post(),
    StaffAccess({ write: [StaffRole.DISPATCHER] }),
    __param(0, CurrentUser()),
    __param(1, Body()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, AllocationDto]),
    __metadata("design:returntype", Promise)
], EmployeeLocationController.prototype, "create", null);
__decorate([
    Patch(':id'),
    StaffAccess({ write: [StaffRole.DISPATCHER] }),
    __param(0, CurrentUser()),
    __param(1, Param('id')),
    __param(2, Body()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String, AllocationDto]),
    __metadata("design:returntype", Promise)
], EmployeeLocationController.prototype, "edit", null);
EmployeeLocationController = __decorate([
    Controller('api/v1/admin/employee-allocations'),
    UseGuards(JwtAuthGuard, RolesGuard),
    Roles(UserRole.ADMIN),
    __param(0, InjectConnection()),
    __metadata("design:paramtypes", [Function, TransactionRunner,
        SequenceService])
], EmployeeLocationController);
export { EmployeeLocationController };
//# sourceMappingURL=employee-location.controller.js.map