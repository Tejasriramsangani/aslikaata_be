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
import { getSessionPolicy, resolveSessionRole } from '../session-policy.js';

export interface JwtPayload {
  sub: string;
  mobile?: string;
  email?: string;
  roles: string[];
  sessionId?: string;
  staffRole?: string;
  exp?: number;
}

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(
    private readonly configService: ConfigService,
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
    if (!isValidObjectId(payload.sub) || !payload.sessionId || !isValidObjectId(payload.sessionId) ||
        !Array.isArray(payload.roles) || !Number.isSafeInteger(payload.exp) || payload.exp! <= Math.floor(Date.now() / 1000)) {
      throw new UnauthorizedException('Invalid token payload');
    }

    const now = new Date();
    const [user, session] = await Promise.all([
      this.userModel.findById(payload.sub).select('roles status').lean(),
      this.sessionModel.findOne({ _id: payload.sessionId, userId: payload.sub, revokedAt: null, expiresAt: { $gt: now } }).select('_id createdAt familyCreatedAt lastActivityAt absoluteExpiresAt sessionRole reauthenticatedAt').lean(),
    ]);
    if (!user || user.status !== UserStatus.ACTIVE || !session || !Array.isArray(user.roles)) {
      throw new UnauthorizedException('Session is no longer active');
    }
    const sessionRole = resolveSessionRole(session.sessionRole, user.roles);
    if (!sessionRole || !user.roles.includes(sessionRole as UserRole) || !payload.roles.includes(sessionRole)) {
      throw new UnauthorizedException('Session must be reauthenticated for the selected app.');
    }
    const roles = [sessionRole];
    const familyCreatedAt = session.familyCreatedAt || session.createdAt;
    if (!familyCreatedAt) throw new UnauthorizedException('Session is no longer active');
    const policy = getSessionPolicy(sessionRole, (key) => this.configService.get<string>(key));
    const lastActivityAt = session.lastActivityAt || familyCreatedAt;
    const derivedAbsoluteExpiry = new Date(familyCreatedAt.getTime() + policy.absoluteMs);
    const absoluteExpiresAt = session.absoluteExpiresAt && session.absoluteExpiresAt < derivedAbsoluteExpiry
      ? session.absoluteExpiresAt
      : derivedAbsoluteExpiry;
    if (absoluteExpiresAt <= now || lastActivityAt.getTime() + policy.inactivityMs <= now.getTime()) {
      throw new UnauthorizedException('Session expired. Please sign in again.');
    }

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

    // Rotation creates a new session row, but must not make an admin's original
    // authentication appear recent enough for financial step-up checks.
    const authTs = familyCreatedAt.toISOString();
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
