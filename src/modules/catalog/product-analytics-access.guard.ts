import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { isValidObjectId, Model } from 'mongoose';
import { StaffRole } from '../../common/decorators/staff-access.decorator.js';
import { AdminCredential, AdminCredentialDocument } from '../identity/schemas/admin-credential.schema.js';
import { User, UserDocument, UserStatus } from '../identity/schemas/user.schema.js';
import { Division, DivisionDocument } from '../routing/schemas/division.schema.js';

/** A per-account grant in addition to the existing staff-role check. */
@Injectable()
export class ProductAnalyticsAccessGuard implements CanActivate {
  constructor(
    @InjectModel(AdminCredential.name) private readonly credentials: Model<AdminCredentialDocument>,
    @InjectModel(User.name) private readonly users: Model<UserDocument>,
    @InjectModel(Division.name) private readonly locations: Model<DivisionDocument>,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const user = context.switchToHttp().getRequest().user;
    if (user?.staffRole === StaffRole.SUPER_ADMIN) return true;
    if (!user?.roles?.includes('ADMIN') || !isValidObjectId(user.userId) ||
      ![StaffRole.ADMIN, StaffRole.ACCOUNTANT].includes(user.staffRole)) {
      throw new ForbiddenException('Product analytics access is not granted to this staff role.');
    }
    const credential = await this.credentials.findOne({ userId: user.userId })
      .select('role divisionId productAnalyticsRead').lean();
    if (!credential || credential.role !== user.staffRole || credential.productAnalyticsRead !== true ||
      !credential.divisionId || !isValidObjectId(credential.divisionId)) {
      throw new ForbiddenException('Product analytics requires an explicit grant and an assigned Service Location.');
    }
    const [activeUser, activeLocation] = await Promise.all([
      this.users.exists({ _id: user.userId, status: UserStatus.ACTIVE }),
      this.locations.exists({ _id: credential.divisionId, isActive: true }),
    ]);
    if (!activeUser || !activeLocation) throw new ForbiddenException('Product analytics access requires an active staff account and Service Location.');
    return true;
  }
}
