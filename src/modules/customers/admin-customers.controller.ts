import { BadRequestException, Controller, Get, NotFoundException, Param, Query, UseGuards } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, isValidObjectId } from 'mongoose';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard.js';
import { RolesGuard } from '../../common/guards/roles.guard.js';
import { Roles, UserRole } from '../../common/decorators/roles.decorator.js';
import { StaffAccess, StaffRole } from '../../common/decorators/staff-access.decorator.js';
import { User, UserDocument } from '../identity/schemas/user.schema.js';
import { CustomerProfile, CustomerProfileDocument } from './schemas/customer-profile.schema.js';
import { Address, AddressDocument } from './schemas/address.schema.js';
import { Pickup, PickupDocument } from '../pickups/schemas/pickup.schema.js';
import { PickupStatus } from '../pickups/schemas/pickup-status.enum.js';

@Controller('api/v1/admin/customers')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.ADMIN)
@StaffAccess({ read: [StaffRole.DISPATCHER] })
export class AdminCustomersController {
  constructor(
    @InjectModel(User.name) private readonly users: Model<UserDocument>,
    @InjectModel(CustomerProfile.name) private readonly profiles: Model<CustomerProfileDocument>,
    @InjectModel(Address.name) private readonly addresses: Model<AddressDocument>,
    @InjectModel(Pickup.name) private readonly pickups: Model<PickupDocument>,
  ) {}

  @Get()
  async list(@Query('page') page?: string, @Query('limit') limit?: string, @Query('q') q?: string) {
    const p = page === undefined ? 1 : Number(page);
    const n = limit === undefined ? 20 : Number(limit);
    if (!Number.isInteger(p) || p < 1 || p > 10000 || !Number.isInteger(n) || n < 1 || n > 100) throw new BadRequestException('Invalid pagination');
    if ((q?.length ?? 0) > 80) throw new BadRequestException('Search is too long');
    const filter: Record<string, unknown> = { roles: UserRole.CUSTOMER };
    const term = q?.trim();
    if (term) {
      const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const profiles = await this.profiles.find({ fullName: { $regex: escaped, $options: 'i' } }).select('userId').lean();
      const conditions: Record<string, unknown>[] = [{ mobile: { $regex: escaped, $options: 'i' } }, { _id: { $in: profiles.map((profile) => profile.userId) } }];
      if (isValidObjectId(term)) conditions.push({ _id: term });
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

  @Get(':id/pickups')
  async history(@Param('id') id: string, @Query('page') page?: string, @Query('limit') limit?: string, @Query('status') status?: string, @Query('date') date?: string) {
    if (!isValidObjectId(id)) throw new NotFoundException('Customer not found');
    const p = page === undefined ? 1 : Number(page);
    const n = limit === undefined ? 20 : Number(limit);
    if (!Number.isInteger(p) || p < 1 || p > 10000 || !Number.isInteger(n) || n < 1 || n > 100) throw new BadRequestException('Invalid pagination');
    if (status && !Object.values(PickupStatus).includes(status as PickupStatus)) throw new BadRequestException('Invalid pickup status');
    if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new BadRequestException('Invalid date');
    const user = await this.users.exists({ _id: id, roles: UserRole.CUSTOMER });
    if (!user) throw new NotFoundException('Customer not found');
    const filter: Record<string, unknown> = { customerId: id };
    if (status) filter.status = status;
    if (date) filter.scheduledDate = date;
    const [items, total] = await Promise.all([
      this.pickups.find(filter).select('pickupCode status createdAt scheduledDate timeSlotSnapshot pickupSize assignment.employeeName totals.netWeightGrams').sort({ createdAt: -1, _id: -1 }).skip((p - 1) * n).limit(n).lean(),
      this.pickups.countDocuments(filter),
    ]);
    return { items, total, page: p, limit: n };
  }

  @Get(':id')
  async details(@Param('id') id: string) {
    if (!isValidObjectId(id)) throw new NotFoundException('Customer not found');
    const user = await this.users.findOne({ _id: id, roles: UserRole.CUSTOMER }).select('mobile status createdAt').lean();
    if (!user) throw new NotFoundException('Customer not found');
    const [profile, addresses, pickups] = await Promise.all([
      this.profiles.findOne({ userId: id }).select('fullName email updatedAt').lean(),
      this.addresses.find({ userId: id }).select('label labelName line1 line2 houseNumber city state pincode isDefault').lean(),
      this.pickups.find({ customerId: id }).select('pickupCode status scheduledDate pickupSize').sort({ createdAt: -1 }).limit(50).lean(),
    ]);
    return { id: String(user._id), mobile: user.mobile, status: user.status, createdAt: (user as unknown as { createdAt?: Date }).createdAt, profileUpdatedAt: (profile as unknown as { updatedAt?: Date } | null)?.updatedAt, fullName: profile?.fullName || null, email: profile?.email || null, addresses, pickups };
  }
}
