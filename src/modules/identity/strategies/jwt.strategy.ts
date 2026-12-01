import { Injectable, UnauthorizedException } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { InjectModel } from '@nestjs/mongoose';
import { Model, isValidObjectId } from 'mongoose';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { ConfigService } from '@nestjs/config';
import { AdminCredential, AdminCredentialDocument } from '../schemas/admin-credential.schema.js';
import { isStaffRole } from '../../../common/decorators/staff-access.decorator.js';
import { UserRole } from '../../../common/decorators/roles.decorator.js';
import { User, UserDocument, UserStatus } from '../schemas/user.schema.js';
import { Session, SessionDocument } from '../schemas/session.schema.js';

export interface JwtPayload {
  sub: string;
  mobile?: string;
  email?: string;
  roles: string[];
  sessionId?: string;
  staffRole?: string;
}

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(
    configService: ConfigService,
    @InjectModel(AdminCredential.name)
    private readonly adminModel: Model<AdminCredentialDocument>,
    @InjectModel(User.name) private readonly userModel: Model<UserDocument>,
    @InjectModel(Session.name) private readonly sessionModel: Model<SessionDocument>,
  ) {
    const issuer = typeof configService.get === 'function' ? configService.get<string>('JWT_ISSUER')?.trim() : undefined;
    const audience = typeof configService.get === 'function' ? configService.get<string>('JWT_AUDIENCE')?.trim() : undefined;
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: configService.getOrThrow<string>('JWT_ACCESS_SECRET'),
      algorithms: ['HS256'],
      ...(issuer ? { issuer } : {}),
      ...(audience ? { audience } : {}),
    });
  }

  async validate(payload: JwtPayload) {
    if (!isValidObjectId(payload.sub) || !payload.sessionId || !isValidObjectId(payload.sessionId) || !Array.isArray(payload.roles)) {
      throw new UnauthorizedException('Invalid token payload');
    }

    const [user, session] = await Promise.all([
      this.userModel.findById(payload.sub).select('roles status').lean(),
      this.sessionModel.findOne({ _id: payload.sessionId, userId: payload.sub, revokedAt: null, expiresAt: { $gt: new Date() } }).select('_id createdAt reauthenticatedAt').lean(),
    ]);
    if (!user || user.status !== UserStatus.ACTIVE || !session || !Array.isArray(user.roles)) {
      throw new UnauthorizedException('Session is no longer active');
    }
    const roles = user.roles.filter((role) => payload.roles.includes(role));
    if (!roles.length) throw new UnauthorizedException('Session is no longer active');

    // The staff role (Super Admin / Yard Manager / ...) is read from the database on every
    // request, not trusted from the token, so changing or removing a staff member takes
    // effect immediately instead of when their token expires.
    let staffRole: string | undefined;
    let productAnalyticsRead = false;
    if (roles.includes(UserRole.ADMIN)) {
      const cred = await this.adminModel.findOne({ userId: payload.sub }).select('role productAnalyticsRead').lean();
      if (cred && isStaffRole(cred.role)) staffRole = cred.role;
      if (cred && isStaffRole(cred.role)) productAnalyticsRead = cred.productAnalyticsRead === true;
    }

    const authTs = session.createdAt ? new Date(session.createdAt).toISOString() : undefined;
    const reauthTs = session.reauthenticatedAt ? new Date(session.reauthenticatedAt).toISOString() : null;

    return {
      userId: payload.sub,
      mobile: payload.mobile,
      email: payload.email,
      roles,
      sessionId: payload.sessionId,
      staffRole,
      productAnalyticsRead,
      authenticatedAt: authTs,
      reauthenticatedAt: reauthTs,
    };
  }
}
