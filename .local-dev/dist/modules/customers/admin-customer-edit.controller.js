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
import { BadRequestException, Body, ConflictException, Controller, NotFoundException, Param, Patch, ServiceUnavailableException, UseGuards } from '@nestjs/common';
import { InjectModel, Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Model, isValidObjectId } from 'mongoose';
import { IsDateString, IsEmail, IsOptional, IsString, Length, MaxLength } from 'class-validator';
import { Transform } from 'class-transformer';
import { User } from '../identity/schemas/user.schema.js';
import { CustomerProfile } from './schemas/customer-profile.schema.js';
import { TransactionRunner } from '../../common/database/transaction-runner.js';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard.js';
import { RolesGuard } from '../../common/guards/roles.guard.js';
import { Roles, UserRole } from '../../common/decorators/roles.decorator.js';
import { StaffAccess } from '../../common/decorators/staff-access.decorator.js';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
let CustomerAdminEvent = class CustomerAdminEvent {
    customerId;
    actorId;
    eventType;
    changes;
};
__decorate([
    Prop({ required: true, index: true }),
    __metadata("design:type", String)
], CustomerAdminEvent.prototype, "customerId", void 0);
__decorate([
    Prop({ required: true }),
    __metadata("design:type", String)
], CustomerAdminEvent.prototype, "actorId", void 0);
__decorate([
    Prop({ required: true }),
    __metadata("design:type", String)
], CustomerAdminEvent.prototype, "eventType", void 0);
__decorate([
    Prop({ type: Object, required: true }),
    __metadata("design:type", Object)
], CustomerAdminEvent.prototype, "changes", void 0);
CustomerAdminEvent = __decorate([
    Schema({ collection: 'customeradminevents', timestamps: { createdAt: 'occurredAt', updatedAt: false } })
], CustomerAdminEvent);
export { CustomerAdminEvent };
export const CustomerAdminEventSchema = SchemaFactory.createForClass(CustomerAdminEvent);
export class AdminCustomerEditDto {
    fullName;
    email;
    expectedUpdatedAt;
}
__decorate([
    Transform(({ value }) => typeof value === 'string' ? value.trim() : value),
    IsString(),
    Length(1, 120),
    __metadata("design:type", String)
], AdminCustomerEditDto.prototype, "fullName", void 0);
__decorate([
    IsOptional(),
    IsEmail(),
    MaxLength(254),
    __metadata("design:type", String)
], AdminCustomerEditDto.prototype, "email", void 0);
__decorate([
    IsDateString(),
    __metadata("design:type", String)
], AdminCustomerEditDto.prototype, "expectedUpdatedAt", void 0);
let AdminCustomerEditController = class AdminCustomerEditController {
    users;
    profiles;
    events;
    transactions;
    constructor(users, profiles, events, transactions) {
        this.users = users;
        this.profiles = profiles;
        this.events = events;
        this.transactions = transactions;
    }
    async edit(id, dto, actor) {
        if (!isValidObjectId(id))
            throw new BadRequestException('Invalid customer');
        return this.transactions.runInTransaction(async (session) => {
            if (!session)
                throw new ServiceUnavailableException('Profile editing requires transactions');
            const user = await this.users.findOne({ _id: id, roles: 'CUSTOMER' }).session(session);
            if (!user)
                throw new NotFoundException('Customer not found');
            if (user.status === 'DELETED')
                throw new BadRequestException('Deleted accounts cannot be edited');
            const before = await this.profiles.findOne({ userId: id }).session(session).lean();
            if (!before)
                throw new NotFoundException('Customer profile has not been created');
            const updated = await this.profiles.findOneAndUpdate({ userId: id, updatedAt: new Date(dto.expectedUpdatedAt) }, { $set: { fullName: dto.fullName, email: dto.email?.trim().toLowerCase() || null } }, { session, returnDocument: 'after', runValidators: true });
            if (!updated)
                throw new ConflictException('Profile changed. Reload before saving.');
            await this.events.create([{ customerId: id, actorId: actor.userId, eventType: 'PROFILE_UPDATED', changes: { previousName: before.fullName, newName: updated.fullName, emailChanged: before.email !== updated.email } }], { session });
            return { fullName: updated.fullName, email: updated.email };
        });
    }
};
__decorate([
    Patch(':id'),
    __param(0, Param('id')),
    __param(1, Body()),
    __param(2, CurrentUser()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, AdminCustomerEditDto, Object]),
    __metadata("design:returntype", Promise)
], AdminCustomerEditController.prototype, "edit", null);
AdminCustomerEditController = __decorate([
    Controller('api/v1/admin/customer-profiles'),
    UseGuards(JwtAuthGuard, RolesGuard),
    Roles(UserRole.ADMIN),
    StaffAccess({ write: [] }),
    __param(0, InjectModel(User.name)),
    __param(1, InjectModel(CustomerProfile.name)),
    __param(2, InjectModel(CustomerAdminEvent.name)),
    __metadata("design:paramtypes", [Model, Model, Model, TransactionRunner])
], AdminCustomerEditController);
export { AdminCustomerEditController };
//# sourceMappingURL=admin-customer-edit.controller.js.map