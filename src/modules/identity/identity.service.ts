import {
  Injectable,
  BadRequestException,
  NotFoundException,
  UnauthorizedException,
  ForbiddenException,
  Inject,
  Logger,
  OnModuleInit,
  ServiceUnavailableException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, isValidObjectId } from 'mongoose';
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import * as bcrypt from 'bcrypt';
import { v4 as uuidv4 } from 'uuid';

import { User, UserDocument, UserStatus } from './schemas/user.schema.js';
import { Session, SessionDocument } from './schemas/session.schema.js';
import { OtpChallenge, OtpChallengeDocument, OtpPurpose } from './schemas/otp-challenge.schema.js';
import { AdminCredential, AdminCredentialDocument } from './schemas/admin-credential.schema.js';
import {
  EmployeeProfile,
  EmployeeProfileDocument,
  EmployeeStatus,
} from '../employees/schemas/employee-profile.schema.js';
import { SendOtpDto } from './dto/send-otp.dto.js';
import { VerifyOtpDto } from './dto/verify-otp.dto.js';
import { AdminLoginDto, RefreshTokenDto } from './dto/admin-login.dto.js';
import { SMS_SERVICE } from './sms/sms.interface.js';
import type { ISmsService } from './sms/sms.interface.js';
import { CryptoUtil } from '../../common/utils/crypto.util.js';
import { UserRole } from '../../common/decorators/roles.decorator.js';
import { isStaffRole } from '../../common/decorators/staff-access.decorator.js';
import { Division, DivisionDocument } from '../routing/schemas/division.schema.js';
import { AuditLog, AuditLogDocument } from '../../common/audit/audit-log.schema.js';
import { TransactionRunner } from '../../common/database/transaction-runner.js';
import {
  getAccessTokenExpiresIn,
  getSessionPolicy,
  resolveSessionRole,
  sessionDeadlines,
  SESSION_ACTIVITY_MIN_WRITE_INTERVAL_MS,
  type IdentitySessionRole,
} from './session-policy.js';

const REFRESH_RESPONSE_RECOVERY_WINDOW_MS = 2 * 60_000;

interface SessionLineage {
  familyId?: string;
  sessionRole: IdentitySessionRole;
  familyCreatedAt?: Date;
  lastActivityAt?: Date;
  absoluteExpiresAt?: Date;
  expiresAt?: Date;
  reauthenticatedAt?: Date | null;
}

@Injectable()
export class IdentityService implements OnModuleInit {
  private readonly logger = new Logger(IdentityService.name);

  constructor(
    @InjectModel(User.name) private readonly userModel: Model<UserDocument>,
    @InjectModel(Session.name) private readonly sessionModel: Model<SessionDocument>,
    @InjectModel(OtpChallenge.name) private readonly otpModel: Model<OtpChallengeDocument>,
    @InjectModel(AdminCredential.name) private readonly adminModel: Model<AdminCredentialDocument>,
    @Inject(SMS_SERVICE) private readonly smsService: ISmsService,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
    @InjectModel(EmployeeProfile.name) private readonly employeeProfileModel: Model<EmployeeProfileDocument>,
    @InjectModel(Division.name) private readonly divisionModel: Model<DivisionDocument>,
    @InjectModel(AuditLog.name) private readonly auditLogModel: Model<AuditLogDocument>,
    private readonly transactionRunner: TransactionRunner,
  ) {}

  async setProductAnalyticsAccess(id: string, enabled: boolean, serviceLocationId: string | undefined, actorUserId: string) {
    if (!isValidObjectId(id) || typeof enabled !== 'boolean') throw new BadRequestException('Invalid analytics access request.');
    return this.transactionRunner.runInTransaction(async (session) => {
      const credential = await this.adminModel.findById(id).session(session);
      if (!credential) throw new NotFoundException('Staff account not found.');
      if (!['ADMIN', 'ACCOUNTANT'].includes(credential.role)) throw new BadRequestException('This staff role cannot receive product analytics access.');
      if (enabled) {
        const locationId = serviceLocationId || credential.divisionId?.toString();
        if (!locationId || !isValidObjectId(locationId) || !await this.divisionModel.exists({ _id: locationId, isActive: true }).session(session)) {
          throw new BadRequestException('An active Service Location is required.');
        }
        if (serviceLocationId && credential.divisionId && String(credential.divisionId) !== serviceLocationId) {
          throw new BadRequestException('Revoke the current grant before changing its Service Location.');
        }
        credential.divisionId = locationId;
      } else if (serviceLocationId !== undefined) {
        throw new BadRequestException('A Service Location cannot be changed when revoking access.');
      }
      const before = { productAnalyticsRead: credential.productAnalyticsRead === true, serviceLocationId: credential.divisionId?.toString() ?? null };
      credential.productAnalyticsRead = enabled;
      await credential.save({ session });
      const after = { productAnalyticsRead: enabled, serviceLocationId: credential.divisionId?.toString() ?? null };
      await this.auditLogModel.create([{
        actorId: actorUserId,
        actorRole: 'SUPER_ADMIN',
        action: enabled ? 'PRODUCT_ANALYTICS_ACCESS_GRANTED' : 'PRODUCT_ANALYTICS_ACCESS_REVOKED',
        resource: 'admincredentials',
        resourceId: credential._id.toString(),
        metadata: { targetUserId: String(credential.userId), targetRole: credential.role, before, after },
      }], { session, ordered: true });
      return { id: credential._id.toString(), role: credential.role, serviceLocationId: after.serviceLocationId, productAnalyticsRead: enabled };
    });
  }

  async onModuleInit() {
    // Controlled staging runs must not create or update any account during startup.
    // This includes first-admin bootstrap as well as opt-in demo fixtures.
    if (process.env.SKIP_STARTUP_SEEDING === 'true') {
      this.logger.log('Identity startup seeding skipped by SKIP_STARTUP_SEEDING.');
      return;
    }
    try {
      // No built-in admin passwords. Staff accounts live in the database and are created with
      // `npm run seed:admins` (or from the Users screen). For a brand-new, empty environment
      // only, a first Super Admin can be bootstrapped from ADMIN_BOOTSTRAP_* env vars.
      await this.bootstrapFirstAdminFromEnv();

      // Demo/test accounts are opt-in (SEED_DEMO_DATA=true in .env); real accounts live in the database.
      if (process.env.SEED_DEMO_DATA !== 'true') return;

      // Seed Test & Employee accounts
      for (const testUser of [
        { mobile: '9999999999', roles: [UserRole.ADMIN, UserRole.CUSTOMER, UserRole.EMPLOYEE] },
        { mobile: '9848011111', roles: [UserRole.EMPLOYEE] },
        { mobile: '9848022222', roles: [UserRole.EMPLOYEE] },
      ]) {
        let u = await this.userModel.findOne({
          mobile: { $in: [testUser.mobile, `+91${testUser.mobile}`] },
        });
        if (!u) {
          await this.userModel.create({
            mobile: testUser.mobile,
            roles: testUser.roles,
            status: UserStatus.ACTIVE,
            lastLoginAt: new Date(),
          });
          this.logger.log(`Test account auto-provisioned: ${testUser.mobile}`);
        } else {
          let updated = false;
          for (const r of testUser.roles) {
            if (!u.roles.includes(r)) {
              u.roles.push(r);
              updated = true;
            }
          }
          if (updated) await u.save();
        }
      }
    } catch (err: any) {
      this.logger.warn(`Default seeding skipped or error: ${err.message}`);
    }
  }

  /**
   * Creates the very first Super Admin from ADMIN_BOOTSTRAP_EMAIL / _PASSWORD (/_NAME, /_MOBILE)
   * but only while no admin credential exists at all. Does nothing otherwise.
   */
  private async bootstrapFirstAdminFromEnv(): Promise<void> {
    const email = this.configService.get<string>('ADMIN_BOOTSTRAP_EMAIL')?.trim();
    const password = this.configService.get<string>('ADMIN_BOOTSTRAP_PASSWORD');
    if (!email || !password) return;
    if ((await this.adminModel.estimatedDocumentCount()) > 0) return;
    if (password.length < 8) {
      this.logger.warn('ADMIN_BOOTSTRAP_PASSWORD must be at least 8 characters; skipped.');
      return;
    }
    await this.createAdminUser({
      name: this.configService.get<string>('ADMIN_BOOTSTRAP_NAME') || 'Super Admin',
      email,
      mobile: this.configService.get<string>('ADMIN_BOOTSTRAP_MOBILE') || '9000000000',
      role: 'SUPER_ADMIN',
      password,
    });
    this.logger.log(`Bootstrapped first Super Admin: ${email.toLowerCase()}`);
  }

  /**
   * Dispatches OTP challenge with rate-limiting and cooldown enforcement.
   */
  /**
   * True only for local development with SMS_PROVIDER=mock (the default) outside production.
   * In that mode no real SMS is sent, so the API hands the generated OTP back to the app.
   */
  private isMockOtpMode(): boolean {
    return (
      this.configService.get<string>('SMS_PROVIDER', 'mock') === 'mock' &&
      process.env.NODE_ENV !== 'production'
    );
  }

  /**
   * Returns the user to log in to the employee app, or throws.
   *
   * A number counts as an employee only when it has the EMPLOYEE role AND an employee profile
   * (created when an admin approves a picker request or adds the employee). The role alone is
   * not enough: older builds handed it to anyone who signed in through the employee app.
   * The same number may be stored as "98..." and "+9198...", so every match is checked.
   */
  private async assertEmployeeAccount(mobile: string): Promise<UserDocument> {
    const users = await this.userModel.find({ mobile: { $in: [mobile, `+91${mobile}`] } });
    const withRole = users.filter((u) => u.roles.includes(UserRole.EMPLOYEE));
    const profiles = withRole.length
      ? await this.employeeProfileModel
          .find({ userId: { $in: withRole.map((u) => String(u._id)) } })
          .select('userId status')
          .lean()
      : [];
    const profileOf = (u: UserDocument) => profiles.find((p: any) => String(p.userId) === String(u._id));
    const employee = withRole.find((u) => profileOf(u));

    const profile = employee ? profileOf(employee) : undefined;
    if (!employee || !profile || profile.status === EmployeeStatus.REJECTED) {
      throw new NotFoundException({
        message: "You don't have an account on this app yet. Raise a request to become a freelance picker.",
        details: { code: 'EMPLOYEE_ACCOUNT_NOT_FOUND' },
      });
    }
    if (employee.status !== UserStatus.ACTIVE || profile.status === EmployeeStatus.SUSPENDED) {
      throw new ForbiddenException({
        message: 'Your account has been suspended. Please contact support.',
        details: { code: 'ACCOUNT_SUSPENDED' },
      });
    }
    return employee;
  }

  async sendOtp(
    dto: SendOtpDto,
  ): Promise<{ message: string; cooldownSeconds: number; devOtp?: string }> {
    const now = new Date();

    // Employee app: do not send an OTP to a number that has no field account. The app then
    // offers "become a freelancer" instead of letting anyone sign themselves up.
    if (dto.loginRole === UserRole.EMPLOYEE) {
      await this.assertEmployeeAccount(dto.mobile);
    }

    // Check existing active challenge to enforce cooldown
    const existing = await this.otpModel
      .findOne({
        mobile: dto.mobile,
        purpose: dto.purpose,
        consumedAt: null,
        expiresAt: { $gt: now },
      })
      .sort({ createdAt: -1 });

    if (existing && existing.resendCooldownUntil > now) {
      const waitSec = Math.ceil((existing.resendCooldownUntil.getTime() - now.getTime()) / 1000);
      throw new BadRequestException(`Please wait ${waitSec} seconds before requesting a new OTP`);
    }

    // Generate fresh 6-digit OTP
    const rawOtp = CryptoUtil.generateOtp(6);
    const codeHash = CryptoUtil.hashSha256(rawOtp, dto.mobile);

    const expiresAt = new Date(now.getTime() + 5 * 60 * 1000); // 5 minutes validity
    const resendCooldownUntil = new Date(now.getTime() + 60 * 1000); // 60 seconds cooldown

    const challenge = await this.otpModel.create({
      mobile: dto.mobile,
      purpose: dto.purpose,
      pickupId: dto.pickupId || null,
      codeHash,
      attempts: 0,
      maxAttempts: 3,
      expiresAt,
      resendCooldownUntil,
    });

    // Customer signup shares the LOGIN challenge/schema. Select its delivery template
    // from backend account existence, never from a client-controlled signup flag.
    let deliveryPurpose: string = dto.purpose;
    if (dto.purpose === OtpPurpose.LOGIN && dto.loginRole !== UserRole.EMPLOYEE &&
        this.configService.get<string>('FAST2SMS_WA_SIGNUP_OTP_ENABLED', 'false') === 'true' &&
        this.configService.get<string>('SMS_PROVIDER') === 'fast2sms' &&
        this.configService.get<string>('FAST2SMS_CHANNEL') === 'whatsapp') {
      const account = await this.userModel.findOne({ mobile: { $in: [dto.mobile, `+91${dto.mobile}`] } });
      if (!account) deliveryPurpose = 'SIGNUP';
    }
    // Provider rejection still invalidates the challenge and fails the OTP request.
    const delivered = await this.smsService.sendOtp(dto.mobile, rawOtp, deliveryPurpose);
    if (!delivered && !this.isMockOtpMode()) {
      // The SMS never left (e.g. low Fast2SMS balance): drop the challenge so the user isn't
      // stuck behind the 60s resend cooldown for a code they never received.
      await this.otpModel.deleteOne({ _id: challenge._id });
      throw new ServiceUnavailableException({
        message: 'We could not send the OTP right now. Please try again in a moment.',
        details: { code: 'OTP_SMS_FAILED' },
      });
    }

    return {
      message: 'OTP sent successfully',
      cooldownSeconds: 60,
      // Never present with a real SMS provider or in production.
      ...(this.isMockOtpMode() ? { devOtp: rawOtp } : {}),
    };
  }

  /**
   * Verifies OTP, provisions or updates user, and returns session tokens.
   */
  async verifyOtp(dto: VerifyOtpDto): Promise<{
    accessToken: string;
    refreshToken: string;
    user: { id: string; mobile: string; roles: string[]; status: string };
  }> {
    const now = new Date();

    // Dev-only shortcut for the mock SMS provider. It used to also accept 123456 for three
    // fixed numbers in production; it is now strictly limited to mock mode outside production.
    const isMasterTestOtp = dto.code === '123456' && this.isMockOtpMode();

    const challenge = await this.otpModel
      .findOne({
        mobile: dto.mobile,
        purpose: dto.purpose,
        consumedAt: null,
        expiresAt: { $gt: now },
      })
      .sort({ createdAt: -1 });

    if (!challenge && !isMasterTestOtp) {
      throw new BadRequestException('Invalid or expired OTP. Please request a new one.');
    }

    if (challenge && challenge.attempts >= challenge.maxAttempts && !isMasterTestOtp) {
      throw new BadRequestException('Maximum verification attempts exceeded. Please request a new OTP.');
    }

    const inputHash = CryptoUtil.hashSha256(dto.code, dto.mobile);
    if (challenge && challenge.codeHash !== inputHash && !isMasterTestOtp) {
      challenge.attempts += 1;
      await challenge.save();
      const remaining = challenge.maxAttempts - challenge.attempts;
      throw new BadRequestException(`Incorrect OTP. ${remaining} attempts remaining.`);
    }

    if (challenge) {
      challenge.consumedAt = now;
      await challenge.save();
    }

    // Self-service OTP sign-in may only ever grant customer / employee access.
    // ADMIN staff are created through admin credentials, never by a client-supplied role.
    if (dto.requestedRole === UserRole.ADMIN) {
      throw new ForbiddenException('The admin role cannot be requested through OTP sign-in');
    }
    // Employee accounts are created by an admin (approved picker request), never by signing in.
    const employeeUser =
      dto.requestedRole === UserRole.EMPLOYEE ? await this.assertEmployeeAccount(dto.mobile) : null;
    const roleToAssign = dto.requestedRole || UserRole.CUSTOMER;
    let user =
      employeeUser ??
      (await this.userModel.findOne({
        mobile: { $in: [dto.mobile, `+91${dto.mobile}`] },
      }));

    if (!user) {
      user = await this.userModel.create({
        mobile: dto.mobile,
        roles: [roleToAssign],
        status: UserStatus.ACTIVE,
        lastLoginAt: now,
      });
    } else {
      user.lastLoginAt = now;
      if (dto.requestedRole && !user.roles.includes(dto.requestedRole)) {
        user.roles.push(dto.requestedRole);
      }
      await user.save();
    }

    if (user.status !== UserStatus.ACTIVE) {
      throw new ForbiddenException('Your account has been suspended. Please contact support.');
    }

    // Generate Token Pair & Session
    const tokens = await this.createSession(user, dto.deviceInfo, {
      sessionRole: dto.requestedRole === UserRole.EMPLOYEE ? 'EMPLOYEE' : 'CUSTOMER',
    });

    return {
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken,
      user: {
        id: user._id.toString(),
        mobile: user.mobile,
        roles: user.roles,
        status: user.status,
      },
    };
  }

  /**
   * Rotates refresh token with reuse detection (Section 9 Security requirements).
   */
  async refreshSession(dto: RefreshTokenDto): Promise<{ accessToken: string; refreshToken: string }> {
    const refreshTokenHash = CryptoUtil.hashSha256(dto.refreshToken);
    // Legacy clients omit requestId; deriving a stable value from the presented
    // refresh token preserves safe recovery for already-installed applications.
    const requestIdHash = CryptoUtil.hashSha256(dto.requestId || `legacy:${refreshTokenHash}`);

    const session = await this.sessionModel.findOne({ refreshTokenHash }).exec();

    if (!session) {
      throw new UnauthorizedException('Invalid refresh token');
    }

    // Reuse detection: if this session was already revoked, someone is reusing a compromised token
    if (session.revokedAt) {
      const withinRecoveryWindow = Date.now() - session.revokedAt.getTime() <= REFRESH_RESPONSE_RECOVERY_WINDOW_MS;
      if (withinRecoveryWindow && session.refreshRequestIdHash === requestIdHash &&
          session.refreshResponseCiphertext && session.refreshSuccessorSessionId) {
        return this.recoverRefreshResponse(session);
      }
      this.logger.warn(`Potential token reuse detected for session family ${session.familyId}! Revoking family.`);
      await this.sessionModel.updateMany({ familyId: session.familyId }, { revokedAt: new Date() });
      throw new UnauthorizedException('Security alert: Token reuse detected. Please log in again.');
    }

    const now = new Date();
    if (session.expiresAt <= now) {
      throw new UnauthorizedException('Refresh token has expired. Please log in again.');
    }

    const user = await this.userModel.findById(session.userId);
    if (!user || user.status !== UserStatus.ACTIVE) {
      await this.sessionModel.updateMany({ familyId: session.familyId, revokedAt: null }, { $set: { revokedAt: now } });
      throw new UnauthorizedException('User account no longer active');
    }

    const sessionRole = resolveSessionRole(session.sessionRole, user.roles);
    if (!sessionRole) {
      await this.sessionModel.updateMany(
        { familyId: session.familyId, revokedAt: null },
        { $set: { revokedAt: now } },
      );
      throw new UnauthorizedException('This older multi-role session must be reauthenticated.');
    }
    if (!user.roles.includes(sessionRole as UserRole)) {
      await this.sessionModel.updateMany({ familyId: session.familyId, revokedAt: null }, { $set: { revokedAt: now } });
      throw new UnauthorizedException('The account no longer has access to this app.');
    }
    if (sessionRole === 'EMPLOYEE') {
      try {
        const employee = await this.assertEmployeeAccount(user.mobile);
        if (String(employee._id) !== String(user._id)) {
          throw new UnauthorizedException('Employee access is no longer active.');
        }
      } catch (error) {
        if (error instanceof NotFoundException || error instanceof ForbiddenException || error instanceof UnauthorizedException) {
          await this.sessionModel.updateMany({ familyId: session.familyId, revokedAt: null }, { $set: { revokedAt: now } });
          throw new UnauthorizedException('Employee access is no longer active. Please sign in again.');
        }
        throw error;
      }
    } else if (sessionRole === 'ADMIN') {
      const admin = await this.adminModel.findOne({ userId: String(user._id) }).select('role').lean().exec();
      if (!admin || !isStaffRole(admin.role)) {
        await this.sessionModel.updateMany({ familyId: session.familyId, revokedAt: null }, { $set: { revokedAt: now } });
        throw new UnauthorizedException('Administrator access is no longer active.');
      }
    }

    // Older session rows lack the policy fields. Their issue time is the only trustworthy
    // inactivity baseline; the first rotation writes a fixed family deadline and carries it
    // forward so repeated refreshes cannot restart the absolute lifetime.
    const familyCreatedAt = session.familyCreatedAt ?? session.createdAt ?? now;
    const legacyActivityAt = session.lastActivityAt ?? familyCreatedAt;
    const policy = getSessionPolicy(sessionRole, (key) => this.configService.get<string>(key));
    const calculated = sessionDeadlines(sessionRole, familyCreatedAt, legacyActivityAt,
      (key) => this.configService.get<string>(key));
    const absoluteExpiresAt = session.absoluteExpiresAt && session.absoluteExpiresAt < calculated.absoluteExpiresAt
      ? session.absoluteExpiresAt
      : calculated.absoluteExpiresAt;
    const idleExpiry = new Date(legacyActivityAt.getTime() + policy.inactivityMs);
    const expiresAt = new Date(Math.min(session.expiresAt.getTime(), idleExpiry.getTime(), absoluteExpiresAt.getTime()));
    if (expiresAt <= now || absoluteExpiresAt <= now) {
      await this.sessionModel.updateMany({ familyId: session.familyId, revokedAt: null }, { $set: { revokedAt: now } });
      throw new UnauthorizedException('Session expired. Please sign in again.');
    }

    // Create the successor before consuming the old row. Its raw refresh token exists only
    // in this stack frame; the database stores a hash. If this process exits before the CAS,
    // the unreachable row expires naturally and no credential was returned.
    const tokens = await this.createSession(user, session.deviceInfo, {
      familyId: session.familyId,
      sessionRole,
      familyCreatedAt,
      lastActivityAt: legacyActivityAt,
      absoluteExpiresAt,
      expiresAt,
      reauthenticatedAt: session.reauthenticatedAt ?? null,
    });
    const successor = await this.sessionModel.findOne({ refreshTokenHash: CryptoUtil.hashSha256(tokens.refreshToken) }).exec();
    if (!successor) throw new UnauthorizedException('Unable to complete session rotation. Please sign in again.');
    const responseCiphertext = this.encryptRefreshResponse(tokens);

    // Atomic consume plus encrypted replay response makes a lost HTTP response recoverable.
    let consumed: SessionDocument | null;
    try {
      consumed = await this.sessionModel.findOneAndUpdate(
        { _id: session._id, refreshTokenHash, revokedAt: null, expiresAt: { $gt: now } },
        { $set: {
          revokedAt: now,
          sessionRole,
          familyCreatedAt,
          absoluteExpiresAt,
          lastActivityAt: legacyActivityAt,
          expiresAt,
          refreshRequestIdHash: requestIdHash,
          refreshResponseCiphertext: responseCiphertext,
          refreshSuccessorSessionId: successor._id,
        } },
        { new: true },
      ).exec();
    } catch (error) {
      // A network error may occur after MongoDB committed the CAS. Re-read and
      // recover only if that exact request was consumed; otherwise discard the
      // unreachable candidate. If the read also fails, leave it to TTL cleanup.
      try {
        const latest = await this.sessionModel.findById(session._id).exec();
        if (latest?.revokedAt && latest.refreshRequestIdHash === requestIdHash &&
            latest.refreshResponseCiphertext && latest.refreshSuccessorSessionId) {
          return this.recoverRefreshResponse(latest);
        }
        await this.sessionModel.deleteOne({ _id: successor._id, refreshTokenHash: CryptoUtil.hashSha256(tokens.refreshToken) }).exec();
      } catch {
        // Do not risk removing the live successor when the CAS result is unknown.
      }
      throw error;
    }
    if (!consumed) {
      await this.sessionModel.deleteOne({ _id: successor._id, refreshTokenHash: CryptoUtil.hashSha256(tokens.refreshToken) }).exec();
      const latest = await this.sessionModel.findById(session._id).exec();
      if (latest?.revokedAt) {
        if (latest.refreshRequestIdHash === requestIdHash && latest.refreshResponseCiphertext && latest.refreshSuccessorSessionId) {
          return this.recoverRefreshResponse(latest);
        }
        this.logger.warn(`Potential token reuse detected for session family ${session.familyId}; revoking family.`);
        await this.sessionModel.updateMany({ familyId: session.familyId }, { $set: { revokedAt: now } });
      }
      throw new UnauthorizedException('Refresh token is no longer active. Please sign in again.');
    }

    return tokens;
  }

  private refreshRecoveryKey(): Buffer {
    const secret = this.configService.get<string>('JWT_ACCESS_SECRET');
    if (!secret) throw new Error('JWT_ACCESS_SECRET is required for refresh response recovery.');
    return createHash('sha256').update('asli-kaata-refresh-recovery-v1\0').update(secret).digest();
  }

  private encryptRefreshResponse(tokens: { accessToken: string; refreshToken: string }): string {
    const nonce = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.refreshRecoveryKey(), nonce);
    const encrypted = Buffer.concat([cipher.update(JSON.stringify(tokens), 'utf8'), cipher.final()]);
    return ['v1', nonce.toString('base64url'), cipher.getAuthTag().toString('base64url'), encrypted.toString('base64url')].join('.');
  }

  private async recoverRefreshResponse(session: SessionDocument): Promise<{ accessToken: string; refreshToken: string }> {
    const now = new Date();
    const successor = session.refreshSuccessorSessionId
      ? await this.sessionModel.findById(session.refreshSuccessorSessionId).exec()
      : null;
    if (!successor || successor.revokedAt || successor.expiresAt <= now) {
      throw new UnauthorizedException('Session rotation already advanced. Use the current session or sign in again.');
    }
    try {
      const [version, nonceText, tagText, ciphertextText] = String(session.refreshResponseCiphertext || '').split('.');
      if (version !== 'v1' || !nonceText || !tagText || !ciphertextText) throw new Error('Invalid response cache');
      const decipher = createDecipheriv('aes-256-gcm', this.refreshRecoveryKey(), Buffer.from(nonceText, 'base64url'));
      decipher.setAuthTag(Buffer.from(tagText, 'base64url'));
      const plaintext = Buffer.concat([
        decipher.update(Buffer.from(ciphertextText, 'base64url')),
        decipher.final(),
      ]).toString('utf8');
      const tokens = JSON.parse(plaintext) as { accessToken?: unknown; refreshToken?: unknown };
      if (typeof tokens.accessToken !== 'string' || typeof tokens.refreshToken !== 'string' ||
          CryptoUtil.hashSha256(tokens.refreshToken) !== successor.refreshTokenHash) {
        throw new Error('Invalid response cache payload');
      }
      return { accessToken: tokens.accessToken, refreshToken: tokens.refreshToken };
    } catch {
      throw new UnauthorizedException('Session recovery is unavailable. Please sign in again.');
    }
  }

  async recordSessionActivity(actor: { userId: string; sessionId?: string; roles?: string[] }): Promise<{
    recorded: boolean;
    expiresAt: string;
    absoluteExpiresAt: string;
  }> {
    if (!actor.sessionId || !isValidObjectId(actor.sessionId)) {
      throw new UnauthorizedException('An active session is required.');
    }
    const now = new Date();
    const session = await this.sessionModel.findOne({
      _id: actor.sessionId,
      userId: actor.userId,
      revokedAt: null,
      expiresAt: { $gt: now },
    }).exec();
    if (!session) throw new UnauthorizedException('Session expired. Please sign in again.');

    const sessionRole = resolveSessionRole(session.sessionRole, actor.roles);
    if (!sessionRole) throw new UnauthorizedException('This older multi-role session must be reauthenticated.');
    const familyCreatedAt = session.familyCreatedAt ?? session.createdAt ?? now;
    const policy = getSessionPolicy(sessionRole, (key) => this.configService.get<string>(key));
    const calculated = sessionDeadlines(sessionRole, familyCreatedAt, now,
      (key) => this.configService.get<string>(key));
    const absoluteExpiresAt = session.absoluteExpiresAt && session.absoluteExpiresAt < calculated.absoluteExpiresAt
      ? session.absoluteExpiresAt
      : calculated.absoluteExpiresAt;
    const expiresAt = new Date(Math.min(now.getTime() + policy.inactivityMs, absoluteExpiresAt.getTime()));
    if (absoluteExpiresAt <= now || expiresAt <= now) {
      throw new UnauthorizedException('Session expired. Please sign in again.');
    }

    const previousActivityAt = session.lastActivityAt ?? familyCreatedAt;
    if (now.getTime() - previousActivityAt.getTime() < SESSION_ACTIVITY_MIN_WRITE_INTERVAL_MS) {
      return { recorded: false, expiresAt: session.expiresAt.toISOString(), absoluteExpiresAt: absoluteExpiresAt.toISOString() };
    }

    const updated = await this.sessionModel.findOneAndUpdate(
      {
        _id: session._id,
        userId: actor.userId,
        revokedAt: null,
        expiresAt: { $gt: now },
        $or: [
          { lastActivityAt: null },
          { lastActivityAt: { $lte: new Date(now.getTime() - SESSION_ACTIVITY_MIN_WRITE_INTERVAL_MS) } },
        ],
      },
      { $set: { sessionRole, familyCreatedAt, lastActivityAt: now, absoluteExpiresAt, expiresAt } },
      { new: true },
    ).exec();
    if (updated) return { recorded: true, expiresAt: updated.expiresAt.toISOString(), absoluteExpiresAt: absoluteExpiresAt.toISOString() };

    // Another request may have recorded activity at the same time. Re-read the current
    // row; never let concurrent activity requests write more often than the server limit.
    const latest = await this.sessionModel.findById(session._id).exec();
    if (!latest || latest.revokedAt || latest.expiresAt <= new Date()) {
      throw new UnauthorizedException('Session expired. Please sign in again.');
    }
    const latestRole = resolveSessionRole(latest.sessionRole, actor.roles);
    if (!latestRole) throw new UnauthorizedException('This older multi-role session must be reauthenticated.');
    const latestFamilyCreatedAt = latest.familyCreatedAt ?? latest.createdAt ?? now;
    const latestDeadlines = sessionDeadlines(latestRole, latestFamilyCreatedAt, latest.lastActivityAt ?? latestFamilyCreatedAt,
      (key) => this.configService.get<string>(key));
    return {
      recorded: false,
      expiresAt: latest.expiresAt.toISOString(),
      absoluteExpiresAt: (latest.absoluteExpiresAt && latest.absoluteExpiresAt < latestDeadlines.absoluteExpiresAt
        ? latest.absoluteExpiresAt
        : latestDeadlines.absoluteExpiresAt).toISOString(),
    };
  }

  /**
   * Admin Email + Password (+ optional TOTP) login
   */
  async adminLogin(dto: AdminLoginDto): Promise<{
    accessToken: string;
    refreshToken: string;
    admin: {
      id: string;
      email: string;
      roles: string[];
      name?: string;
      role?: string;
      mobile?: string;
      assignedDivision?: string;
      productAnalyticsRead?: boolean;
    };
  }> {
    const admin = await this.adminModel.findOne({ email: dto.email.toLowerCase() });
    if (!admin) {
      throw new UnauthorizedException('Invalid email or password');
    }

    if (admin.lockedUntil && admin.lockedUntil > new Date()) {
      throw new UnauthorizedException('Account temporarily locked. Please try again later.');
    }

    const isMatch = await bcrypt.compare(dto.password, admin.passwordHash);
    if (!isMatch) {
      admin.failedLoginAttempts += 1;
      if (admin.failedLoginAttempts >= 5) {
        admin.lockedUntil = new Date(Date.now() + 15 * 60 * 1000); // 15 min lock
      }
      await admin.save();
      throw new UnauthorizedException('Invalid email or password');
    }

    // Reset failed attempts on success
    admin.failedLoginAttempts = 0;
    await admin.save();

    const user = await this.userModel.findById(admin.userId);
    if (!user || user.status !== UserStatus.ACTIVE || !user.roles.includes(UserRole.ADMIN)) {
      await this.auditLogModel.create({
        actorId: admin.userId ? String(admin.userId) : null,
        actorRole: admin.role || 'ADMIN',
        action: 'ADMIN_LOGIN_BLOCKED_INACTIVE',
        resource: 'admincredentials',
        resourceId: String(admin._id),
        metadata: { status: user?.status ?? 'MISSING' },
      });
      throw new ForbiddenException('Administrator account is disabled or unauthorized.');
    }

    const tokens = await this.createSession(user, undefined, { sessionRole: 'ADMIN' });

    return {
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken,
      admin: {
        id: user._id.toString(),
        name: admin.name || 'Admin User',
        email: admin.email,
        mobile: user.mobile,
        role: admin.role || 'SUPER_ADMIN',
        assignedDivision: admin.assignedDivision || 'All Andhra Divisions',
        productAnalyticsRead: admin.productAnalyticsRead === true,
        roles: user.roles,
      },
    };
  }

  /**
   * Fetch all staff & admin users for Admin Panel
   */
  async getAdminUsers(): Promise<any[]> {
    const creds = await this.adminModel.find().lean();
    const results = [];
    for (const cred of creds) {
      const u = await this.userModel.findById(cred.userId).lean();
      results.push({
        id: cred._id.toString(),
        userId: cred.userId ? cred.userId.toString() : '',
        name: cred.name || 'Admin User',
        email: cred.email,
        mobile: u ? u.mobile : '',
        role: cred.role || 'SUPER_ADMIN',
        assignedDivision: cred.assignedDivision || 'All Andhra Divisions',
        serviceLocationId: cred.divisionId?.toString() ?? null,
        productAnalyticsRead: cred.productAnalyticsRead === true,
        status: u ? u.status : 'ACTIVE',
        lastLoginAt: u ? u.lastLoginAt : null,
        createdAt: (cred as any).createdAt,
      });
    }
    return results;
  }

  /**
   * Create a new Admin / Staff User with RBAC role
   */
  async createAdminUser(dto: {
    name: string;
    email: string;
    mobile: string;
    role: string;
    password?: string;
    assignedDivision?: string;
  }): Promise<any> {
    const email = dto.email.toLowerCase().trim();
    if (!dto.password || dto.password.length < 8) {
      throw new BadRequestException('Password is required and must be at least 8 characters');
    }
    // No silent default to SUPER_ADMIN: the role must be an explicit, valid staff role.
    if (!isStaffRole(dto.role)) {
      throw new BadRequestException(
        'Role must be one of SUPER_ADMIN, YARD_MANAGER, DISPATCHER or ACCOUNTANT',
      );
    }
    const existing = await this.adminModel.findOne({ email });
    if (existing) {
      throw new BadRequestException('A user with this email address already exists');
    }

    let user = await this.userModel.findOne({ mobile: dto.mobile.trim() });
    if (!user) {
      user = await this.userModel.create({
        mobile: dto.mobile.trim(),
        roles: [UserRole.ADMIN],
        status: UserStatus.ACTIVE,
      });
    } else if (!user.roles.includes(UserRole.ADMIN)) {
      user.roles.push(UserRole.ADMIN);
      await user.save();
    }

    const passwordHash = await bcrypt.hash(dto.password as string, 10);

    const cred = await this.adminModel.create({
      userId: user._id.toString(),
      email,
      passwordHash,
      name: dto.name.trim(),
      role: dto.role,
      assignedDivision: dto.assignedDivision || 'All Andhra Divisions',
    });

    return {
      id: cred._id.toString(),
      userId: user._id.toString(),
      name: cred.name,
      email: cred.email,
      mobile: user.mobile,
      role: cred.role,
      assignedDivision: cred.assignedDivision,
      status: user.status,
    };
  }

  /**
   * Delete or deactivate an admin user
   */
  async deleteAdminUser(id: string): Promise<{ success: boolean; message: string }> {
    const cred = await this.adminModel.findById(id);
    if (!cred) {
      throw new BadRequestException('User not found');
    }
    if (cred.email === 'admin@aslikaata.com') {
      throw new BadRequestException('Root Super Admin account cannot be deleted');
    }

    await this.adminModel.deleteOne({ _id: id });
    if (cred.userId) {
      await this.sessionModel.updateMany(
        { userId: String(cred.userId), revokedAt: null },
        { $set: { revokedAt: new Date() } },
      );
      await this.auditLogModel.create({
        actorRole: 'SUPER_ADMIN',
        action: 'ADMIN_USER_DEACTIVATED_AND_SESSIONS_REVOKED',
        resource: 'admincredentials',
        resourceId: id,
        metadata: { targetUserId: String(cred.userId), role: cred.role },
      });
    }
    return { success: true, message: 'User removed successfully' };
  }

  /** Step-up password verification for sensitive administrative financial actions. */
  async reauthenticateAdmin(
    actor: { userId: string; sessionId?: string; staffRole?: string },
    password: string,
  ): Promise<{ reauthenticatedAt: string }> {
    if (!actor.sessionId || !isValidObjectId(actor.sessionId)) {
      throw new UnauthorizedException('Active session is required for step-up authentication.');
    }
    if (!password || typeof password !== 'string') {
      throw new BadRequestException('Current administrator password is required.');
    }
    const admin = await this.adminModel.findOne({ userId: actor.userId }).exec();
    const user = await this.userModel.findById(actor.userId).lean().exec();
    if (!admin || !user || user.status !== UserStatus.ACTIVE) {
      throw new ForbiddenException('Administrator account is inactive.');
    }
    const valid = await bcrypt.compare(password, admin.passwordHash);
    if (!valid) {
      await this.auditLogModel.create({
        actorId: actor.userId,
        actorRole: actor.staffRole || admin.role,
        action: 'SENSITIVE_REAUTH_FAILED',
        resource: 'sessions',
        resourceId: actor.sessionId,
      });
      throw new UnauthorizedException('Step-up authentication failed.');
    }
    const now = new Date();
    const updated = await this.sessionModel.findOneAndUpdate(
      { _id: actor.sessionId, userId: actor.userId, revokedAt: null, expiresAt: { $gt: now } },
      { $set: { reauthenticatedAt: now } },
      { new: true },
    ).exec();
    if (!updated) {
      throw new UnauthorizedException('Session is no longer active.');
    }
    await this.auditLogModel.create({
      actorId: actor.userId,
      actorRole: actor.staffRole || admin.role,
      action: 'SENSITIVE_REAUTH_SUCCEEDED',
      resource: 'sessions',
      resourceId: actor.sessionId,
    });
    return { reauthenticatedAt: now.toISOString() };
  }

  /** Self-service password change for authenticated administrative users (including SUPER_ADMIN). */
  async changeAdminPassword(
    actor: { userId: string; sessionId?: string; staffRole?: string },
    dto: { currentPassword: string; newPassword: string; confirmPassword: string },
  ): Promise<{ message: string }> {
    if (!dto?.newPassword || dto.newPassword.length < 12) {
      throw new BadRequestException('New password must be at least 12 characters long.');
    }
    if (dto.newPassword !== dto.confirmPassword) {
      throw new BadRequestException('New password and confirmation do not match.');
    }

    const admin = await this.adminModel.findOne({ userId: actor.userId }).exec();
    const user = await this.userModel.findById(actor.userId).lean().exec();
    if (!admin || !user || user.status !== UserStatus.ACTIVE) {
      throw new ForbiddenException('Administrator account is inactive.');
    }

    const currentValid = await bcrypt.compare(dto.currentPassword, admin.passwordHash);
    if (!currentValid) {
      await this.auditLogModel.create({
        actorId: actor.userId,
        actorRole: actor.staffRole || admin.role,
        action: 'ADMIN_PASSWORD_CHANGE_FAILED',
        resource: 'admincredentials',
        resourceId: String(admin._id),
      });
      throw new UnauthorizedException('Current password is incorrect.');
    }

    const isReuse = await bcrypt.compare(dto.newPassword, admin.passwordHash);
    if (isReuse) {
      throw new BadRequestException('New password must be different from your current password.');
    }

    const now = new Date();
    const newHash = await bcrypt.hash(dto.newPassword, 12);
    await this.adminModel.updateOne(
      { _id: admin._id },
      { $set: { passwordHash: newHash, updatedAt: now } },
    ).exec();

    await this.sessionModel.updateMany(
      { userId: actor.userId, revokedAt: null },
      { $set: { revokedAt: now } },
    ).exec();

    await this.auditLogModel.create({
      actorId: actor.userId,
      actorRole: actor.staffRole || admin.role,
      action: 'ADMIN_PASSWORD_CHANGED',
      resource: 'admincredentials',
      resourceId: String(admin._id),
    });

    return { message: 'Password updated successfully. Please sign in again.' };
  }

  /**
   * Ends this login. Revokes the whole refresh-token family of the session behind the caller's access
   * token, so the device can no longer silently sign back in and the user stops counting as logged in.
   */
  async logout(sessionId?: string): Promise<{ loggedOut: boolean }> {
    if (!sessionId || !isValidObjectId(sessionId)) return { loggedOut: true };
    const session = await this.sessionModel.findById(sessionId);
    if (session) {
      await this.sessionModel.updateMany(
        { familyId: session.familyId, revokedAt: null },
        { revokedAt: new Date() },
      );
    }
    return { loggedOut: true };
  }

  /** Revokes by possession of the refresh token so a simultaneous refresh cannot resurrect logout. */
  async logoutByRefreshToken(refreshToken: string): Promise<{ loggedOut: boolean }> {
    if (typeof refreshToken !== 'string' || !refreshToken) return { loggedOut: true };
    const session = await this.sessionModel.findOne({ refreshTokenHash: CryptoUtil.hashSha256(refreshToken) }).exec();
    if (session) {
      await this.sessionModel.updateMany(
        { familyId: session.familyId, revokedAt: null },
        { $set: { revokedAt: new Date() } },
      );
    }
    return { loggedOut: true };
  }

  /**
   * Helper to create a new session and issue dual JWT tokens.
   */
  private async createSession(
    user: UserDocument,
    deviceInfo?: Record<string, any>,
    lineage?: SessionLineage,
  ): Promise<{ accessToken: string; refreshToken: string }> {
    const now = new Date();
    const familyId = lineage?.familyId || uuidv4();
    const sessionRole = lineage?.sessionRole || resolveSessionRole(undefined, user.roles);
    if (!sessionRole || !user.roles.includes(sessionRole as UserRole)) {
      throw new UnauthorizedException('The selected app role is no longer available. Please sign in again.');
    }
    const familyCreatedAt = lineage?.familyCreatedAt || now;
    const lastActivityAt = lineage?.lastActivityAt || now;
    const configuredPolicy = getSessionPolicy(sessionRole, (key) => this.configService.get<string>(key));
    const policyDeadlines = sessionDeadlines(sessionRole, familyCreatedAt, lastActivityAt,
      (key) => this.configService.get<string>(key));
    const absoluteExpiresAt = lineage?.absoluteExpiresAt && lineage.absoluteExpiresAt < policyDeadlines.absoluteExpiresAt
      ? lineage.absoluteExpiresAt
      : policyDeadlines.absoluteExpiresAt;
    const idleExpiry = new Date(lastActivityAt.getTime() + configuredPolicy.inactivityMs);
    const policyExpiry = Math.min(idleExpiry.getTime(), absoluteExpiresAt.getTime());
    const expiresAt = new Date(lineage?.expiresAt
      ? Math.min(lineage.expiresAt.getTime(), policyExpiry)
      : policyExpiry);
    const rawRefreshToken = `${uuidv4()}-${uuidv4()}`;
    const refreshTokenHash = CryptoUtil.hashSha256(rawRefreshToken);

    const session = await this.sessionModel.create({
      userId: user._id.toString(),
      refreshTokenHash,
      familyId,
      sessionRole,
      familyCreatedAt,
      lastActivityAt,
      absoluteExpiresAt,
      deviceInfo: deviceInfo || {},
      expiresAt,
      reauthenticatedAt: lineage?.reauthenticatedAt ?? null,
    });

    // Staff role claim: used by the websocket gateway (REST re-reads it from the database).
    let staffRole: string | undefined;
    if (sessionRole === 'ADMIN') {
      const cred = await this.adminModel.findOne({ userId: user._id.toString() }).select('role').lean();
      if (cred && isStaffRole(cred.role)) staffRole = cred.role;
    }

    const payload = {
      sub: user._id.toString(),
      mobile: user.mobile,
      roles: [sessionRole],
      sessionId: session._id.toString(),
      ...(staffRole ? { staffRole } : {}),
    };

    const issuer = this.configService.get<string>('JWT_ISSUER')?.trim();
    const audience = this.configService.get<string>('JWT_AUDIENCE')?.trim();
    const accessToken = this.jwtService.sign(payload, {
      secret: this.configService.get<string>('JWT_ACCESS_SECRET'),
      expiresIn: getAccessTokenExpiresIn(this.configService.get<string>('JWT_ACCESS_EXPIRES_IN', '15m')) as any,
      algorithm: 'HS256',
      ...(issuer ? { issuer } : {}),
      ...(audience ? { audience } : {}),
    });

    return { accessToken, refreshToken: rawRefreshToken };
  }
}
