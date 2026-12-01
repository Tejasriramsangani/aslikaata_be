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
import { BadRequestException, Controller, Get, NotFoundException, Param, Query, UseGuards } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, isValidObjectId } from 'mongoose';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard.js';
import { RolesGuard } from '../../common/guards/roles.guard.js';
import { Roles, UserRole } from '../../common/decorators/roles.decorator.js';
import { StaffAccess, StaffRole } from '../../common/decorators/staff-access.decorator.js';
import { User } from '../identity/schemas/user.schema.js';
import { CustomerProfile } from './schemas/customer-profile.schema.js';
import { Address } from './schemas/address.schema.js';
import { Pickup } from '../pickups/schemas/pickup.schema.js';
import { PickupStatus } from '../pickups/schemas/pickup-status.enum.js';
let AdminCustomersController = class AdminCustomersController {
    users;
    profiles;
    addresses;
    pickups;
    constructor(users, profiles, addresses, pickups) {
        this.users = users;
        this.profiles = profiles;
        this.addresses = addresses;
        this.pickups = pickups;
    }
    async list(page, limit, q) {
        const p = page === undefined ? 1 : Number(page);
        const n = limit === undefined ? 20 : Number(limit);
        if (!Number.isInteger(p) || p < 1 || p > 10000 || !Number.isInteger(n) || n < 1 || n > 100)
            throw new BadRequestException('Invalid pagination');
        if ((q?.length ?? 0) > 80)
            throw new BadRequestException('Search is too long');
        const filter = { roles: UserRole.CUSTOMER };
        const term = q?.trim();
        if (term) {
            const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            const profiles = await this.profiles.find({ fullName: { $regex: escaped, $options: 'i' } }).select('userId').lean();
            const conditions = [{ mobile: { $regex: escaped, $options: 'i' } }, { _id: { $in: profiles.map((profile) => profile.userId) } }];
            if (isValidObjectId(term))
                conditions.push({ _id: term });
            filter.$or = conditions;
        }
        const [users, total] = await Promise.all([
            this.users.find(filter).select('mobile status createdAt').sort({ createdAt: -1, _id: -1 }).skip((p - 1) * n).limit(n).lean(),
            this.users.countDocuments(filter),
        ]);
        const profiles = await this.profiles.find({ userId: { $in: users.map((user) => String(user._id)) } }).select('userId fullName').lean();
        const names = new Map(profiles.map((profile) => [String(profile.userId), profile.fullName]));
        return { items: users.map((user) => ({ id: String(user._id), mobile: user.mobile, status: user.status, fullName: names.get(String(user._id)) || null })), total, page: p, limit: n };
    }
    async history(id, page, limit, status, date) {
        if (!isValidObjectId(id))
            throw new NotFoundException('Customer not found');
        const p = page === undefined ? 1 : Number(page);
        const n = limit === undefined ? 20 : Number(limit);
        if (!Number.isInteger(p) || p < 1 || p > 10000 || !Number.isInteger(n) || n < 1 || n > 100)
            throw new BadRequestException('Invalid pagination');
        if (status && !Object.values(PickupStatus).includes(status))
            throw new BadRequestException('Invalid pickup status');
        if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date))
            throw new BadRequestException('Invalid date');
        const user = await this.users.exists({ _id: id, roles: UserRole.CUSTOMER });
        if (!user)
            throw new NotFoundException('Customer not found');
        const filter = { customerId: id };
        if (status)
            filter.status = status;
        if (date)
            filter.scheduledDate = date;
        const [items, total] = await Promise.all([
            this.pickups.find(filter).select('pickupCode status createdAt scheduledDate timeSlotSnapshot pickupSize assignment.employeeName totals.netWeightGrams').sort({ createdAt: -1, _id: -1 }).skip((p - 1) * n).limit(n).lean(),
            this.pickups.countDocuments(filter),
        ]);
        return { items, total, page: p, limit: n };
    }
    async details(id) {
        if (!isValidObjectId(id))
            throw new NotFoundException('Customer not found');
        const user = await this.users.findOne({ _id: id, roles: UserRole.CUSTOMER }).select('mobile status createdAt').lean();
        if (!user)
            throw new NotFoundException('Customer not found');
        const [profile, addresses, pickups] = await Promise.all([
            this.profiles.findOne({ userId: id }).select('fullName email updatedAt').lean(),
            this.addresses.find({ userId: id }).select('label labelName line1 line2 houseNumber city state pincode isDefault').lean(),
            this.pickups.find({ customerId: id }).select('pickupCode status scheduledDate pickupSize').sort({ createdAt: -1 }).limit(50).lean(),
        ]);
        return { id: String(user._id), mobile: user.mobile, status: user.status, createdAt: user.createdAt, profileUpdatedAt: profile?.updatedAt, fullName: profile?.fullName || null, email: profile?.email || null, addresses, pickups };
    }
};
__decorate([
    Get(),
    __param(0, Query('page')),
    __param(1, Query('limit')),
    __param(2, Query('q')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, String, String]),
    __metadata("design:returntype", Promise)
], AdminCustomersController.prototype, "list", null);
__decorate([
    Get(':id/pickups'),
    __param(0, Param('id')),
    __param(1, Query('page')),
    __param(2, Query('limit')),
    __param(3, Query('status')),
    __param(4, Query('date')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, String, String, String, String]),
    __metadata("design:returntype", Promise)
], AdminCustomersController.prototype, "history", null);
__decorate([
    Get(':id'),
    __param(0, Param('id')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String]),
    __metadata("design:returntype", Promise)
], AdminCustomersController.prototype, "details", null);
AdminCustomersController = __decorate([
    Controller('api/v1/admin/customers'),
    UseGuards(JwtAuthGuard, RolesGuard),
    Roles(UserRole.ADMIN),
    StaffAccess({ read: [StaffRole.DISPATCHER] }),
    __param(0, InjectModel(User.name)),
    __param(1, InjectModel(CustomerProfile.name)),
    __param(2, InjectModel(Address.name)),
    __param(3, InjectModel(Pickup.name)),
    __metadata("design:paramtypes", [Model,
        Model,
        Model,
        Model])
], AdminCustomersController);
export { AdminCustomersController };
//# sourceMappingURL=admin-customers.controller.js.map