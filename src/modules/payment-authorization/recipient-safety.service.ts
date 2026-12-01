import { BadRequestException, ForbiddenException, Injectable, NotFoundException, ConflictException } from '@nestjs/common';
import { InjectModel, Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { randomUUID } from 'node:crypto';
import { Model, Schema as MongooseSchema, type ClientSession, type HydratedDocument } from 'mongoose';
import { TransactionRunner } from '../../common/database/transaction-runner.js';
import { StaffRole } from '../../common/decorators/staff-access.decorator.js';
import type { CurrentUserPayload } from '../../common/decorators/current-user.decorator.js';
import { normalizeDestination, encryptDestination, decryptDestination, type DestinationInput } from '../beneficiaries/beneficiary-data.js';
import { Beneficiary, BeneficiaryEvent, type BeneficiaryDocument, type BeneficiaryEventDocument } from '../beneficiaries/beneficiary.schema.js';
import { approvedNamePolicy } from '../beneficiaries/beneficiary-verification.js';
import { EmployeeProfile, EmployeeStatus, type EmployeeProfileDocument } from '../employees/schemas/employee-profile.schema.js';
import { User, UserStatus, type UserDocument } from '../identity/schemas/user.schema.js';
import type { PaymentInstructionDocument } from './payment-authorization.schema.js';
import type { RecipientSafetyCheck } from './payout-runtime.service.js';

@Schema({ collection: 'employeepaymentidentityevents', timestamps: { createdAt: true, updatedAt: false } })
export class EmployeePaymentIdentityEvent {
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'EmployeeProfile', required: true }) employeeProfileId: string;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'Division', required: true }) divisionId: string;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', required: true }) actorId: string;
  @Prop({ type: String, required: true }) action: string;
  @Prop({ type: String, required: true }) method: string;
  @Prop({ type: String, required: true }) fingerprint: string;
  @Prop({ type: String, required: true }) reason: string;
  createdAt?: Date;
}
export type EmployeePaymentIdentityEventDocument = HydratedDocument<EmployeePaymentIdentityEvent>;
export const EmployeePaymentIdentityEventSchema = SchemaFactory.createForClass(EmployeePaymentIdentityEvent);
export type RecipientSafetyReviewDecision = 'APPROVE_NAME_VARIATION' | 'REQUEST_CUSTOMER_CORRECTION' | 'REJECT';

export function compareAssignedEmployeeDestination(beneficiaryFingerprint: string | undefined,
  identities: EmployeeProfile['paymentIdentityFingerprints'], policy: string | undefined) {
  if (policy !== 'ASSIGNED_KNOWN_DESTINATIONS_V1' || !beneficiaryFingerprint
    || !identities?.some(identity => identity.active)) return 'INSUFFICIENT_EVIDENCE' as const;
  // Retained revoked fingerprints remain protected whenever active employee identity evidence exists.
  if (identities.some(identity => identity.fingerprint === beneficiaryFingerprint)) {
    return 'SELF_PAYMENT_CONFLICT' as const;
  }
  return 'PASSED' as const;
}

/** Missing approved employee identifiers fail closed; matches cannot be overridden at dispatch. */
@Injectable()
export class RecipientSafetyService implements RecipientSafetyCheck {
  constructor(
    @InjectModel(Beneficiary.name) private readonly beneficiaries: Model<BeneficiaryDocument>,
    @InjectModel(BeneficiaryEvent.name) private readonly beneficiaryEvents: Model<BeneficiaryEventDocument>,
    @InjectModel(EmployeeProfile.name) private readonly employees: Model<EmployeeProfileDocument>,
    @InjectModel(User.name) private readonly users: Model<UserDocument>,
    @InjectModel(EmployeePaymentIdentityEvent.name) private readonly events: Model<EmployeePaymentIdentityEventDocument>,
    private readonly transactions: TransactionRunner,
  ) {}

  private assertSuperAdmin(actor: CurrentUserPayload) {
    if (actor.staffRole !== StaffRole.SUPER_ADMIN) throw new ForbiddenException('Super Admin review permission required.');
  }

  async listExceptions(actor: CurrentUserPayload) {
    this.assertSuperAdmin(actor);
    const rows = await this.beneficiaries.find({ active: true, blocked: false,
      verificationRequestState: { $in: ['REVIEW_REQUIRED', 'UNKNOWN'] } })
      .select('customerId method displayName maskedDestination verificationStatus approvalStatus verificationRequestState verificationNameDecision verificationProviderState verificationReference verificationSource verificationEnvironment verificationObservedAt verificationRequestedAt version updatedAt verificationRegisteredNameEncrypted verificationRegisteredNameKeyVersion')
      .sort({ verificationRequestedAt: 1 }).limit(100).lean().exec();
    return rows.map(row => ({ id: String(row._id), customerId: String(row.customerId), method: row.method,
      displayName: row.displayName, maskedDestination: row.maskedDestination, version: row.version,
      state: row.verificationRequestState, verificationStatus: row.verificationStatus,
      approvalStatus: row.approvalStatus, nameDecision: row.verificationNameDecision,
      providerState: row.verificationProviderState || null, providerReference: row.verificationReference || null,
      providerId: row.verificationSource, providerEnvironment: row.verificationEnvironment,
      observedAt: row.verificationObservedAt || null, requestedAt: row.verificationRequestedAt || null,
      providerRegisteredName: row.verificationRegisteredNameEncrypted && row.verificationRegisteredNameKeyVersion
        ? decryptDestination(row.verificationRegisteredNameEncrypted, row.verificationRegisteredNameKeyVersion) : null,
    }));
  }

  async reviewException(actor: CurrentUserPayload, beneficiaryId: string,
    decision: string | undefined, reason: string | undefined) {
    this.assertSuperAdmin(actor);
    if (!['APPROVE_NAME_VARIATION', 'REQUEST_CUSTOMER_CORRECTION', 'REJECT'].includes(decision || '')) {
      throw new BadRequestException('A supported recipient safety review decision is required.');
    }
    const reviewDecision = decision as RecipientSafetyReviewDecision;
    if (!/^[a-f\d]{24}$/i.test(beneficiaryId)) throw new NotFoundException('Recipient review item not found.');
    const note = typeof reason === 'string' ? reason.trim() : '';
    if (note.length < 10 || note.length > 500) throw new ConflictException('A review reason of 10 to 500 characters is required.');
    return this.transactions.runInTransaction(async session => {
      const row = await this.beneficiaries.findById(beneficiaryId)
        .select('+fingerprint +verificationRegisteredNameEncrypted').session(session);
      if (!row || !row.active || row.blocked || row.approvalStatus !== 'APPROVED') {
        throw new NotFoundException('Active approved recipient review item not found.');
      }
      if (!['REVIEW_REQUIRED', 'UNKNOWN'].includes(row.verificationRequestState || '')) {
        throw new ConflictException('Recipient is not awaiting safety review.');
      }
      const priorState = row.verificationRequestState || 'UNKNOWN';
      if (reviewDecision === 'APPROVE_NAME_VARIATION') {
        const policy = approvedNamePolicy();
        if (policy.mode !== 'HUMAN_REVIEW' || priorState !== 'REVIEW_REQUIRED'
          || row.verificationProviderState !== 'ACTIVE' || row.verificationNameDecision !== 'MISMATCH'
          || !row.verificationReference || !row.verificationSource || !row.verificationEnvironment
          || !row.verificationObservedAt || !row.verificationRegisteredNameEncrypted
          || row.verificationVersion !== row.version || row.verificationFingerprint !== row.fingerprint
          || row.verificationMethod !== row.method || !row.verificationRequestedAt
          || row.verificationObservedAt.getTime() < row.verificationRequestedAt.getTime() - 30_000
          || row.verificationObservedAt.getTime() > Date.now() + 30_000) {
          throw new ConflictException('Verified active provider evidence and the versioned human-review policy are required.');
        }
        row.verificationStatus = 'VERIFIED';
        row.verificationNameDecision = 'APPROVED_VARIATION';
        row.verificationNamePolicyVersion = policy.version;
        row.verificationNameReviewedBy = actor.userId;
        row.verificationNameReviewedAt = new Date();
        row.verificationNameReviewReason = note;
        row.verifiedAt = row.verificationObservedAt;
        row.verificationExpiresAt = new Date(row.verificationObservedAt.getTime() + policy.validityMs);
        row.verificationFailureReason = null;
        row.verificationRequestState = 'REVIEW_APPROVED_VARIATION';
      } else if (reviewDecision === 'REQUEST_CUSTOMER_CORRECTION') {
        row.verificationStatus = 'PENDING';
        row.verificationRequestState = 'CORRECTION_REQUIRED';
        row.verificationNameReviewedBy = actor.userId;
        row.verificationNameReviewedAt = new Date();
        row.verificationNameReviewReason = note;
        row.verifiedAt = null; row.verificationExpiresAt = null;
      } else {
        row.active = false; row.blocked = true; row.approvalStatus = 'REJECTED';
        row.verificationStatus = 'FAILED'; row.verificationRequestState = 'REJECTED';
        row.verificationFailureReason = 'AUTHORIZED_SAFETY_REVIEW_REJECTION';
        row.deactivatedAt = new Date();
        row.verificationNameReviewedBy = actor.userId;
        row.verificationNameReviewedAt = new Date();
        row.verificationNameReviewReason = note;
        row.verifiedAt = null; row.verificationExpiresAt = null;
      }
      await row.save({ session });
      await this.beneficiaryEvents.create([{ correlationKey: `RECIPIENT_REVIEW:${randomUUID()}`,
        action: reviewDecision, actorId: actor.userId, actorRole: 'SUPER_ADMIN', customerId: String(row.customerId),
        beneficiaryId: String(row._id), beneficiaryVersion: row.version, providerId: row.verificationSource || null,
        providerEnvironment: row.verificationEnvironment || null, providerReference: row.verificationReference || null,
        destinationFingerprint: row.fingerprint, verificationState: row.verificationProviderState || priorState,
        nameDecision: row.verificationNameDecision || null, reason: note }], { session, ordered: true });
      return { id: String(row._id), decision: reviewDecision, state: row.verificationRequestState,
        verificationStatus: row.verificationStatus, version: row.version };
    });
  }

  async check(_instruction: PaymentInstructionDocument, beneficiary: BeneficiaryDocument,
    employee: EmployeeProfileDocument, _session: ClientSession) {
    return this.checkBeforeAuthorization(beneficiary, employee);
  }

  async checkBeforeAuthorization(beneficiary: BeneficiaryDocument, employee: EmployeeProfileDocument) {
    const result = compareAssignedEmployeeDestination(beneficiary.fingerprint,
      employee.paymentIdentityFingerprints, process.env.EMPLOYEE_SELF_PAYMENT_POLICY);
    return { safe: result === 'PASSED', evidenceReference: result === 'PASSED'
      ? `EMPLOYEE_IDENTITIES:${String(employee._id)}:${employee.paymentIdentityFingerprints?.length || 0}` : undefined,
      result };
  }

  async enroll(actor: CurrentUserPayload, employeeId: string, input: DestinationInput, reason: string) {
    if (actor.staffRole !== StaffRole.SUPER_ADMIN) throw new ForbiddenException('Super Admin approval required.');
    if (!reason?.trim() || reason.trim().length < 10) throw new ConflictException('Documented identity approval reason required.');
    const destination = normalizeDestination(input);
    const fingerprint = encryptDestination(destination.canonical).fingerprint;
    return this.transactions.runInTransaction(async session => {
      const employee = await this.employees.findById(employeeId).session(session);
      const user = employee ? await this.users.findById(employee.userId).session(session) : null;
      if (!employee || employee.status !== EmployeeStatus.APPROVED || user?.status !== UserStatus.ACTIVE
        || !employee.divisionId) throw new NotFoundException('Approved employee is unavailable.');
      const changed = await this.employees.updateOne({ _id: employeeId,
        paymentIdentityFingerprints: { $not: { $elemMatch: { fingerprint } } } },
      { $push: { paymentIdentityFingerprints: { method: destination.method, fingerprint,
        active: true, approvedBy: actor.userId, approvedAt: new Date() } } }, { session });
      if (changed.modifiedCount !== 1) throw new ConflictException('Employee payment identity already enrolled.');
      await this.events.create([{ employeeProfileId: employeeId, divisionId: String(employee.divisionId),
        actorId: actor.userId, action: 'APPROVED', method: destination.method, fingerprint,
        reason: reason.trim() }], { session, ordered: true });
      return { employeeId, method: destination.method, enrolled: true };
    });
  }

  async revoke(actor: CurrentUserPayload, employeeId: string, input: DestinationInput, reason: string) {
    if (actor.staffRole !== StaffRole.SUPER_ADMIN) throw new ForbiddenException('Super Admin approval required.');
    if (!reason?.trim() || reason.trim().length < 10) throw new ConflictException('Identity revocation reason required.');
    const destination = normalizeDestination(input);
    const fingerprint = encryptDestination(destination.canonical).fingerprint;
    return this.transactions.runInTransaction(async session => {
      const employee = await this.employees.findById(employeeId).session(session);
      if (!employee?.divisionId) throw new NotFoundException('Employee not found.');
      const changed = await this.employees.updateOne({ _id: employeeId },
        { $set: { 'paymentIdentityFingerprints.$[identity].active': false,
          'paymentIdentityFingerprints.$[identity].revokedBy': actor.userId,
          'paymentIdentityFingerprints.$[identity].revokedAt': new Date() } },
        { session, arrayFilters: [{ 'identity.fingerprint': fingerprint, 'identity.active': true }] });
      if (changed.modifiedCount !== 1) throw new ConflictException('Active identity was not found.');
      await this.events.create([{ employeeProfileId: employeeId, divisionId: String(employee.divisionId),
        actorId: actor.userId, action: 'REVOKED', method: destination.method, fingerprint,
        reason: reason.trim() }], { session, ordered: true });
      return { employeeId, method: destination.method, revoked: true };
    });
  }
}
