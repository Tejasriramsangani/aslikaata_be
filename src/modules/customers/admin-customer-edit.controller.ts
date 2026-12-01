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
import type { CurrentUserPayload } from '../../common/decorators/current-user.decorator.js';

@Schema({ collection: 'customeradminevents', timestamps: { createdAt: 'occurredAt', updatedAt: false } })
export class CustomerAdminEvent {
  @Prop({ required: true, index: true }) customerId: string;
  @Prop({ required: true }) actorId: string;
  @Prop({ required: true }) eventType: string;
  @Prop({ type: Object, required: true }) changes: Record<string, unknown>;
}
export const CustomerAdminEventSchema = SchemaFactory.createForClass(CustomerAdminEvent);
export class AdminCustomerEditDto {
  @Transform(({ value }) => typeof value === 'string' ? value.trim() : value)
  @IsString() @Length(1, 120) fullName: string;
  @IsOptional() @IsEmail() @MaxLength(254) email?: string;
  @IsDateString() expectedUpdatedAt: string;
}
@Controller('api/v1/admin/customer-profiles')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.ADMIN)
@StaffAccess({ write: [] })
export class AdminCustomerEditController {
  constructor(@InjectModel(User.name) private readonly users: Model<User>, @InjectModel(CustomerProfile.name) private readonly profiles: Model<CustomerProfile>, @InjectModel(CustomerAdminEvent.name) private readonly events: Model<CustomerAdminEvent>, private readonly transactions: TransactionRunner) {}
  @Patch(':id')
  async edit(@Param('id') id: string, @Body() dto: AdminCustomerEditDto, @CurrentUser() actor: CurrentUserPayload) {
    if (!isValidObjectId(id)) throw new BadRequestException('Invalid customer');
    return this.transactions.runInTransaction(async session => {
      if (!session) throw new ServiceUnavailableException('Profile editing requires transactions');
      const user = await this.users.findOne({ _id: id, roles: 'CUSTOMER' as never }).session(session);
      if (!user) throw new NotFoundException('Customer not found');
      if (user.status === 'DELETED') throw new BadRequestException('Deleted accounts cannot be edited');
      const before = await this.profiles.findOne({ userId: id }).session(session).lean();
      if (!before) throw new NotFoundException('Customer profile has not been created');
      const updated = await this.profiles.findOneAndUpdate({ userId: id, updatedAt: new Date(dto.expectedUpdatedAt) } as never, { $set: { fullName: dto.fullName, email: dto.email?.trim().toLowerCase() || null } }, { session, returnDocument: 'after', runValidators: true });
      if (!updated) throw new ConflictException('Profile changed. Reload before saving.');
      await this.events.create([{ customerId: id, actorId: actor.userId, eventType: 'PROFILE_UPDATED', changes: { previousName: before.fullName, newName: updated.fullName, emailChanged: before.email !== updated.email } }], { session, ordered: true });
      return { fullName: updated.fullName, email: updated.email };
    });
  }
}
