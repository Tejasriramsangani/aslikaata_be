import { BadRequestException, ConflictException, ForbiddenException, Inject, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { StaffRole } from '../../common/decorators/staff-access.decorator.js';
import type { CurrentUserPayload } from '../../common/decorators/current-user.decorator.js';
import { Beneficiary, BeneficiaryEvent, type BeneficiaryDocument, type BeneficiaryEventDocument } from '../beneficiaries/beneficiary.schema.js';
import { User, UserStatus, type UserDocument } from '../identity/schemas/user.schema.js';
import type { BeneficiaryVerificationProvider, PayoutProvider, ProviderBeneficiaryReference } from './payout-execution.js';
import { PayoutBeneficiaryLink, type PayoutBeneficiaryLinkDocument, registeredContactReference,
  registeredRecipientReference } from './payout-beneficiary-link.schema.js';
import { PAYOUT_PROVIDER } from './provider.tokens.js';
import { BENEFICIARY_VERIFICATION_PROVIDER } from './provider.tokens.js';

type RegistrationProvider = Pick<
  PayoutProvider,
  'id' | 'environment' | 'configurationReady' | 'beneficiaryRegistration' | 'beneficiaryRegistrationLookup'
>;

export type RegistrationReconciliationDecision =
  | 'AWAIT_PROVIDER_EVIDENCE'
  | 'ESCALATE_INVESTIGATION'
  | 'CONFIRM_NON_REGISTRATION';

const duplicateKey = (error: unknown) => Boolean(error && typeof error === 'object' && 'code' in error && error.code === 11000);

/** Explicit internal registration only. No controller, scheduler or production provider binding. */
@Injectable()
export class PayoutBeneficiaryLinkService {
  constructor(
    @InjectModel(Beneficiary.name) private readonly beneficiaries: Model<BeneficiaryDocument>,
    @InjectModel(PayoutBeneficiaryLink.name) private readonly links: Model<PayoutBeneficiaryLinkDocument>,
    @InjectModel(BeneficiaryEvent.name) private readonly events: Model<BeneficiaryEventDocument>,
    @InjectModel(User.name) private readonly users: Model<UserDocument>,
    @Inject(PAYOUT_PROVIDER) private readonly provider: PayoutProvider,
    @Inject(BENEFICIARY_VERIFICATION_PROVIDER) private readonly verificationProvider: BeneficiaryVerificationProvider,
  ) {}

  async register(beneficiaryId: string): Promise<ProviderBeneficiaryReference> {
    return this.registerWithProvider(beneficiaryId, this.provider);
  }

  async registerForVerification(beneficiaryId: string): Promise<ProviderBeneficiaryReference> {
    return this.registerWithProvider(beneficiaryId, this.verificationProvider);
  }

  private async registerWithProvider(beneficiaryId: string, provider: RegistrationProvider): Promise<ProviderBeneficiaryReference> {
    if (!provider.configurationReady || provider.environment === 'DISABLED' || !provider.beneficiaryRegistration.supported) {
      throw new ServiceUnavailableException('Payout beneficiary registration is disabled.');
    }
    const beneficiary = await this.beneficiaries.findById(beneficiaryId).select('+encryptedDestination +fingerprint').exec();
    if (!beneficiary?.active || beneficiary.blocked || beneficiary.approvalStatus !== 'APPROVED'
      || !beneficiary.encryptedDestination) throw new ConflictException('Approved beneficiary is unavailable.');
    const customer = await this.users.findById(beneficiary.customerId).exec();
    if (customer?.status !== UserStatus.ACTIVE) throw new ConflictException('Customer account is unavailable.');
    const key = { providerId: provider.id, environment: provider.environment,
      beneficiaryId: String(beneficiary._id), beneficiaryVersion: beneficiary.version };
    let existing = await this.links.findOne(key).select('+destinationFingerprint').exec();
    if (existing) {
      if (String(existing.customerId) !== String(beneficiary.customerId)
        || existing.maskedDestination !== beneficiary.maskedDestination
        || existing.destinationFingerprint !== beneficiary.fingerprint) {
        throw new ConflictException('Provider beneficiary registration does not match the current destination.');
      }
      const existingReference = registeredRecipientReference(existing);
      if (existingReference) return this.reference(existing);
      throw new ConflictException('Provider recipient registration has an unresolved outcome; reconciliation is required before retry.');
    }
    const registrationOperationId = createHash('sha256').update(
      `asli-kaata:recipient-registration:${key.providerId}:${key.environment}:${key.beneficiaryId}:${key.beneficiaryVersion}`)
      .digest('hex').slice(0, 40);
    try {
      [existing] = await this.links.create([{ ...key, customerId: String(beneficiary.customerId),
        contactReference: null, recipientReference: null, registrationStatus: 'REQUESTED',
        registrationOperationId, registrationAttemptedAt: new Date(), registeredAt: null,
        maskedDestination: beneficiary.maskedDestination, destinationFingerprint: beneficiary.fingerprint }], { ordered: true });
    } catch (error) {
      if (!duplicateKey(error)) throw error;
      const winner = await this.links.findOne(key).select('+destinationFingerprint').exec();
      if (winner && String(winner.customerId) === String(beneficiary.customerId)
        && winner.destinationFingerprint === beneficiary.fingerprint
        && winner.registrationOperationId === registrationOperationId
        && registeredRecipientReference(winner)) {
        return this.reference(winner);
      }
      throw new ConflictException('Provider recipient registration was claimed concurrently or is unresolved.');
    }
    await this.auditRegistration(beneficiary, provider, 'RECIPIENT_REGISTRATION_INTENT', registrationOperationId);
    let registered: ProviderBeneficiaryReference;
    try {
      registered = await provider.beneficiaryRegistration.execute({
        registrationOperationId, beneficiaryId: key.beneficiaryId, beneficiaryVersion: key.beneficiaryVersion,
        customerId: String(beneficiary.customerId), method: beneficiary.method,
        displayName: beneficiary.displayName, encryptedDestination: beneficiary.encryptedDestination,
        keyVersion: beneficiary.keyVersion,
      });
    } catch {
      await this.markRegistrationUnknown(existing, beneficiary, provider, registrationOperationId);
      throw new ServiceUnavailableException('Provider recipient registration outcome is unknown; do not retry until reconciled.');
    }
    if (registered.providerId !== key.providerId || registered.environment !== key.environment
      || registered.beneficiaryId !== key.beneficiaryId || registered.beneficiaryVersion !== key.beneficiaryVersion
      || !registered.recipientReference) {
      await this.markRegistrationUnknown(existing, beneficiary, provider, registrationOperationId);
      throw new ConflictException('Provider registration did not match the approved beneficiary.');
    }
    // External registration cannot be part of a Mongo transaction. Recheck before linking.
    const current = await this.beneficiaries.findById(beneficiaryId).select('+fingerprint').exec();
    if (!current?.active || current.blocked || current.approvalStatus !== 'APPROVED'
      || current.version !== beneficiary.version || current.fingerprint !== beneficiary.fingerprint) {
      await this.markRegistrationUnknown(existing, beneficiary, provider, registrationOperationId);
      throw new ConflictException('Beneficiary changed during provider registration.');
    }
    const changed = await this.links.updateOne({ _id: existing._id, registrationStatus: 'REQUESTED', registrationOperationId },
      { $set: { registrationStatus: 'REGISTERED', contactReference: registered.contactReference || null,
        recipientReference: registered.recipientReference,
        ...(provider.id === 'RAZORPAYX' ? { contactId: registered.contactReference || null,
          fundAccountId: registered.recipientReference } : {}), registeredAt: new Date() } }).exec();
    const created = await this.links.findOne(key).select('+destinationFingerprint').exec();
    if (changed.modifiedCount !== 1 || !created || registeredRecipientReference(created) !== registered.recipientReference
      || (registeredContactReference(created) || null) !== (registered.contactReference || null)
      || created.destinationFingerprint !== beneficiary.fingerprint) {
      await this.markRegistrationUnknown(existing, beneficiary, provider, registrationOperationId);
      throw new ConflictException('Provider registration persistence is uncertain; reconciliation is required.');
    }
    await this.auditRegistration(beneficiary, provider, 'RECIPIENT_REGISTRATION_CONFIRMED', registrationOperationId,
      registered.recipientReference);
    return this.reference(created);
  }

  private async markRegistrationUnknown(link: PayoutBeneficiaryLinkDocument, beneficiary: BeneficiaryDocument,
    provider: RegistrationProvider, operationId: string): Promise<void> {
    await this.links.updateOne({ _id: link._id, registrationOperationId: operationId,
      registrationStatus: { $in: ['REQUESTED', 'UNKNOWN'] } }, { $set: { registrationStatus: 'UNKNOWN' } }).exec();
    await this.auditRegistration(beneficiary, provider, 'RECIPIENT_REGISTRATION_UNKNOWN', operationId);
  }

  private async auditRegistration(beneficiary: BeneficiaryDocument, provider: RegistrationProvider,
    action: string, operationId: string, providerReference?: string): Promise<void> {
    await this.events.create([{ correlationKey: `${action}:${randomUUID()}`, action, actorId: String(beneficiary.customerId),
      actorRole: 'SYSTEM', customerId: String(beneficiary.customerId), beneficiaryId: String(beneficiary._id),
      beneficiaryVersion: beneficiary.version, providerId: provider.id, providerEnvironment: provider.environment,
      providerReference: providerReference || operationId, destinationFingerprint: beneficiary.fingerprint,
      reason: 'Provider registration lifecycle event; unresolved submissions require reconciliation' }], { ordered: true });
  }

  private reference(link: PayoutBeneficiaryLinkDocument): ProviderBeneficiaryReference {
    return { providerId: link.providerId, environment: link.environment,
      beneficiaryId: String(link.beneficiaryId), beneficiaryVersion: link.beneficiaryVersion,
      contactReference: registeredContactReference(link),
      recipientReference: registeredRecipientReference(link) || '' };
  }

  private resolveRegistrationProvider(providerId: string, environment: string): RegistrationProvider | null {
    if (this.provider.id === providerId && this.provider.environment === environment) return this.provider;
    if (this.verificationProvider.id === providerId && this.verificationProvider.environment === environment) {
      return this.verificationProvider;
    }
    return null;
  }

  async listUncertainRegistrations(actor: CurrentUserPayload) {
    if (actor.staffRole !== StaffRole.SUPER_ADMIN) {
      throw new ForbiddenException('Super Admin authorization is required.');
    }
    return this.links
      .find({ registrationStatus: { $in: ['REQUESTED', 'UNKNOWN'] } })
      .sort({ registrationAttemptedAt: 1 })
      .limit(100)
      .lean()
      .exec();
  }

  async enquireRegistration(actor: CurrentUserPayload, linkId: string): Promise<ProviderBeneficiaryReference> {
    if (actor.staffRole !== StaffRole.SUPER_ADMIN) {
      throw new ForbiddenException('Super Admin authorization is required for registration enquiry.');
    }
    const link = await this.links.findById(linkId).select('+destinationFingerprint').exec();
    if (!link) throw new NotFoundException('Provider recipient registration record not found.');
    if (link.registrationStatus === 'REGISTERED' && registeredRecipientReference(link)) {
      return this.reference(link);
    }
    if (!link.registrationOperationId) {
      throw new ConflictException('Registration operation identity is missing.');
    }
    const beneficiary = await this.beneficiaries.findById(link.beneficiaryId).select('+fingerprint').exec();
    if (!beneficiary || !beneficiary.active || beneficiary.blocked || beneficiary.approvalStatus !== 'APPROVED'
      || beneficiary.version !== link.beneficiaryVersion || beneficiary.fingerprint !== link.destinationFingerprint) {
      throw new ConflictException('Approved beneficiary version or destination no longer matches registration intent.');
    }
    const provider = this.resolveRegistrationProvider(link.providerId, link.environment);
    if (!provider || !provider.configurationReady || !provider.beneficiaryRegistrationLookup?.supported) {
      await this.links.updateOne(
        { _id: link._id, registrationStatus: { $in: ['REQUESTED', 'UNKNOWN'] } },
        { $set: { registrationStatus: 'UNKNOWN' } },
      ).exec();
      await this.auditRegistration(beneficiary, {
        id: link.providerId,
        environment: link.environment,
        configurationReady: Boolean(provider?.configurationReady),
        beneficiaryRegistration: provider?.beneficiaryRegistration || { supported: false, execute: async () => { throw new Error('DISABLED'); } },
      }, 'RECIPIENT_REGISTRATION_ENQUIRY_UNSUPPORTED', link.registrationOperationId);
      throw new ServiceUnavailableException('Recipient registration lookup is unsupported; reconciliation hold preserved.');
    }

    const found = await provider.beneficiaryRegistrationLookup.execute({
      registrationOperationId: link.registrationOperationId,
      beneficiaryId: String(link.beneficiaryId),
      beneficiaryVersion: link.beneficiaryVersion,
    });
    if (!found || !found.recipientReference) {
      await this.markRegistrationUnknown(link, beneficiary, provider, link.registrationOperationId);
      throw new ServiceUnavailableException('Provider registration not confirmed; reconciliation hold preserved.');
    }
    if (found.providerId !== link.providerId || found.environment !== link.environment
      || found.beneficiaryId !== String(link.beneficiaryId) || found.beneficiaryVersion !== link.beneficiaryVersion) {
      await this.markRegistrationUnknown(link, beneficiary, provider, link.registrationOperationId);
      throw new ConflictException('Recovered registration reference does not match approved beneficiary.');
    }

    const updated = await this.links.updateOne(
      { _id: link._id, registrationOperationId: link.registrationOperationId, registrationStatus: { $in: ['REQUESTED', 'UNKNOWN'] } },
      {
        $set: {
          registrationStatus: 'REGISTERED',
          contactReference: found.contactReference || null,
          recipientReference: found.recipientReference,
          ...(provider.id === 'RAZORPAYX' ? { contactId: found.contactReference || null, fundAccountId: found.recipientReference } : {}),
          registeredAt: new Date(),
        },
      },
    ).exec();
    const refreshed = await this.links.findById(link._id).select('+destinationFingerprint').exec();
    if (updated.modifiedCount !== 1 || !refreshed || registeredRecipientReference(refreshed) !== found.recipientReference) {
      throw new ConflictException('Recovered registration persistence conflicted.');
    }
    await this.auditRegistration(beneficiary, provider, 'RECIPIENT_REGISTRATION_RECONCILED', link.registrationOperationId, found.recipientReference);
    return this.reference(refreshed);
  }

  async reconcileRegistration(
    actor: CurrentUserPayload,
    linkId: string,
    decision: string | undefined,
    reason: string | undefined,
    evidence?: { evidenceReference?: string },
  ) {
    if (actor.staffRole !== StaffRole.SUPER_ADMIN) {
      throw new ForbiddenException('Super Admin authorization is required for registration reconciliation.');
    }
    const allowed: readonly RegistrationReconciliationDecision[] = [
      'AWAIT_PROVIDER_EVIDENCE',
      'ESCALATE_INVESTIGATION',
      'CONFIRM_NON_REGISTRATION',
    ];
    if (!allowed.includes(decision as RegistrationReconciliationDecision)) {
      throw new BadRequestException('A supported registration reconciliation decision is required; manual reference injection is prohibited.');
    }
    const note = typeof reason === 'string' ? reason.trim() : '';
    if (note.length < 10 || note.length > 500) {
      throw new ConflictException('A reconciliation reason of 10 to 500 characters is required.');
    }
    const link = await this.links.findById(linkId).select('+destinationFingerprint').exec();
    if (!link) throw new NotFoundException('Provider recipient registration record not found.');
    if (link.registrationStatus === 'REGISTERED') {
      throw new ConflictException('Registration is already confirmed.');
    }

    const typedDecision = decision as RegistrationReconciliationDecision;
    if (typedDecision === 'CONFIRM_NON_REGISTRATION') {
      const ref = evidence?.evidenceReference?.trim();
      if (!ref || ref.length < 4) {
        throw new ConflictException('Trusted provider non-registration evidenceReference is required.');
      }
      await this.events.create([{
        correlationKey: `RECIPIENT_REGISTRATION_NON_EXECUTION:${randomUUID()}`,
        action: 'RECIPIENT_REGISTRATION_CONFIRMED_NON_EXECUTION',
        actorId: actor.userId,
        actorRole: 'SUPER_ADMIN',
        customerId: String(link.customerId),
        beneficiaryId: String(link.beneficiaryId),
        beneficiaryVersion: link.beneficiaryVersion,
        providerId: link.providerId,
        providerEnvironment: link.environment,
        providerReference: ref,
        destinationFingerprint: link.destinationFingerprint || null,
        reason: note,
      }], { ordered: true });
      await this.links.deleteOne({ _id: link._id, registrationStatus: { $in: ['REQUESTED', 'UNKNOWN'] } }).exec();
      return { linkId, decision: typedDecision, status: 'CLEARED_FOR_FRESH_REGISTRATION' };
    }

    await this.links.updateOne(
      { _id: link._id, registrationStatus: { $in: ['REQUESTED', 'UNKNOWN'] } },
      { $set: { registrationStatus: 'UNKNOWN' } },
    ).exec();
    await this.events.create([{
      correlationKey: `RECIPIENT_REGISTRATION_${typedDecision}:${randomUUID()}`,
      action: `RECIPIENT_REGISTRATION_${typedDecision}`,
      actorId: actor.userId,
      actorRole: 'SUPER_ADMIN',
      customerId: String(link.customerId),
      beneficiaryId: String(link.beneficiaryId),
      beneficiaryVersion: link.beneficiaryVersion,
      providerId: link.providerId,
      providerEnvironment: link.environment,
      providerReference: link.registrationOperationId || null,
      destinationFingerprint: link.destinationFingerprint || null,
      reason: note,
    }], { ordered: true });
    return { linkId, decision: typedDecision, status: 'UNKNOWN' };
  }
}
