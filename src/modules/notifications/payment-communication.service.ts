import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { randomUUID } from 'node:crypto';
import { Model } from 'mongoose';
import type { CurrentUserPayload } from '../../common/decorators/current-user.decorator.js';
import { StaffRole } from '../../common/decorators/staff-access.decorator.js';
import { OUTBOX_SERVICE } from '../../common/outbox/service-tokens.js';
import type { OutboxService } from '../outbox/outbox.service.js';
import { Pickup, type PickupDocument } from '../pickups/schemas/pickup.schema.js';
import { EmployeeProfile, EmployeeStatus, type EmployeeProfileDocument } from '../employees/schemas/employee-profile.schema.js';
import { Division, type DivisionDocument } from '../routing/schemas/division.schema.js';
import {
  type CommunicationChannel,
  type CommunicationPurpose,
  CommunicationTemplate,
  type CommunicationTemplateDocument,
  type DeliveryFailureCategory,
  type NotificationDeliveryState,
  PaymentNotificationDelivery,
  type PaymentNotificationDeliveryDocument,
  type TemplateApprovalStatus,
} from './payment-communication.schema.js';

export interface CommunicationDeliveryRequest {
  deliveryId: string;
  purpose: CommunicationPurpose;
  channel: CommunicationChannel;
  recipientUserId: string;
  maskedDestination?: string | null;
  templateId?: string | null;
  externalTemplateRef?: string | null;
  variables: Record<string, string>;
  correlationId: string;
}

export interface CommunicationDeliveryResult {
  outcome: 'PROVIDER_ACCEPTED' | 'DELIVERED' | 'RATE_LIMITED' | 'TEMPORARY_FAILURE' | 'PERMANENT_FAILURE' | 'UNKNOWN_OUTCOME';
  providerMessageRef?: string | null;
  failureCategory?: DeliveryFailureCategory;
  retryAfterMs?: number;
}

export interface CommunicationChannelAdapter {
  providerId: string;
  environment: 'SANDBOX' | 'PRODUCTION';
  supportedChannels: readonly CommunicationChannel[];
  configurationReady: boolean;
  send(req: CommunicationDeliveryRequest): Promise<CommunicationDeliveryResult>;
  verifyCallback?(raw: unknown): Promise<{
    eventId: string;
    providerId: string;
    environment: 'SANDBOX' | 'PRODUCTION';
    providerMessageRef: string;
    recipientUserId?: string;
    outcome: 'DELIVERED' | 'FAILED' | 'UNKNOWN';
  }>;
}

const ALLOWED_METADATA_KEYS = new Set([
  'amount',
  'pickupReference',
  'maskedDestination',
  'paymentMethod',
  'paymentReference',
  'validity',
  'originalAmount',
  'reversedAmount',
  'effectiveAmount',
  'outstandingAmount',
  'receiptReference',
]);
const OTP_PURPOSES = new Set<CommunicationPurpose>([
  'LOGIN_OTP',
  'ONLINE_TRANSACTION_AUTHORIZATION_OTP',
  'CASH_RECEIPT_ACKNOWLEDGMENT_OTP',
]);
const STALE_SUPPRESSIBLE_PURPOSES = new Set<CommunicationPurpose>([
  'PURCHASE_SUMMARY_READY',
  'BENEFICIARY_APPROVAL_REQUIRED',
  'PAYMENT_PROCESSING',
  'PAYMENT_PENDING_CONFIRMATION',
  'PAYMENT_UNSUCCESSFUL',
  'PAYMENT_UNDER_INVESTIGATION',
]);

export function formatInrForNotification(paise: number): string {
  if (!Number.isSafeInteger(paise) || paise < 0) {
    throw new BadRequestException('Notification monetary amount must be non-negative integer paise.');
  }
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(paise / 100);
}

@Injectable()
export class PaymentCommunicationService {
  constructor(
    @InjectModel(CommunicationTemplate.name) private readonly templates: Model<CommunicationTemplateDocument>,
    @InjectModel(PaymentNotificationDelivery.name) private readonly deliveries: Model<PaymentNotificationDeliveryDocument>,
    @Inject(OUTBOX_SERVICE) private readonly outbox: OutboxService,
    @Optional() private readonly adapter?: CommunicationChannelAdapter,
    @Optional() @InjectModel(Pickup.name) private readonly pickups?: Model<PickupDocument>,
    @Optional() @InjectModel(EmployeeProfile.name) private readonly employees?: Model<EmployeeProfileDocument>,
    @Optional() @InjectModel(Division.name) private readonly divisions?: Model<DivisionDocument>,
  ) {}

  private assertAdminReadAccess(actor: CurrentUserPayload, divisionId?: string): void {
    if (actor.staffRole !== StaffRole.SUPER_ADMIN && actor.staffRole !== StaffRole.ACCOUNTANT) {
      throw new ForbiddenException('Super Admin or Accountant authorization is required for payment communication monitoring.');
    }
    if (actor.staffRole !== StaffRole.SUPER_ADMIN && !divisionId) {
      throw new ForbiddenException('Service Location scope is required for non-Super-Admin communication queries.');
    }
  }

  /** Versioned template registration — never auto-approves production templates. */
  async registerTemplate(
    actor: CurrentUserPayload,
    input: {
      templateId: string;
      purpose: CommunicationPurpose;
      channel: CommunicationChannel;
      providerId: string;
      externalTemplateRef?: string | null;
      language?: string;
      requiredVariables: string[];
      approvalStatus?: TemplateApprovalStatus;
      environment?: 'SANDBOX' | 'PRODUCTION';
    },
  ): Promise<CommunicationTemplateDocument> {
    if (actor.staffRole !== StaffRole.SUPER_ADMIN && actor.staffRole !== StaffRole.ACCOUNTANT) {
      throw new ForbiddenException('Authorized finance/admin role is required to register communication templates.');
    }
    const env = input.environment ?? 'SANDBOX';
    // Production templates cannot be marked externally approved locally on creation.
    const status: TemplateApprovalStatus =
      env === 'PRODUCTION' ? 'APPROVAL_UNVERIFIED' : (input.approvalStatus ?? 'DRAFT');

    const latest = await this.templates.findOne({ templateId: input.templateId.trim() }).sort({ templateVersion: -1 }).exec();
    const nextVersion = (latest?.templateVersion ?? 0) + 1;

    return this.templates.create({
      templateId: input.templateId.trim(),
      templateVersion: nextVersion,
      purpose: input.purpose,
      channel: input.channel,
      providerId: input.providerId.trim(),
      externalTemplateRef: input.externalTemplateRef ?? null,
      language: input.language ?? 'en',
      requiredVariables: input.requiredVariables,
      approvalStatus: status,
      environment: env,
      createdBy: actor.userId,
    });
  }

  async approveTemplateInSandbox(actor: CurrentUserPayload, templateId: string, version: number): Promise<CommunicationTemplateDocument> {
    if (actor.staffRole !== StaffRole.SUPER_ADMIN) {
      throw new ForbiddenException('Super Admin authorization is required to approve communication templates.');
    }
    const tpl = await this.templates.findOne({ templateId, templateVersion: version }).exec();
    if (!tpl) throw new NotFoundException('Communication template not found.');
    if (tpl.environment === 'PRODUCTION') {
      throw new ConflictException('Production templates require verified external DLT/WhatsApp approval.');
    }
    if (tpl.createdBy === actor.userId) {
      throw new ForbiddenException('Maker-checker separation prohibits approving your own template.');
    }
    tpl.approvalStatus = 'APPROVED';
    tpl.lastVerifiedAt = new Date();
    await tpl.save();
    return tpl;
  }

  async listTemplates(actor: CurrentUserPayload): Promise<CommunicationTemplateDocument[]> {
    this.assertAdminReadAccess(actor, 'GLOBAL');
    return this.templates.find().sort({ templateId: 1, templateVersion: -1 }).limit(100).exec();
  }

  /** Enforce strict purpose separation, template approval, and variable safety (never logs raw OTP). */
  async validateTemplateForDelivery(input: {
    purpose: CommunicationPurpose;
    channel: CommunicationChannel;
    providerId: string;
    environment: 'SANDBOX' | 'PRODUCTION';
    templateId?: string | null;
    variables: Record<string, string>;
  }): Promise<CommunicationTemplateDocument> {
    if (input.environment === 'PRODUCTION' && input.providerId === 'MOCK') {
      throw new ServiceUnavailableException('Mock communication provider is prohibited in production.');
    }
    const query: Record<string, unknown> = {
      purpose: input.purpose,
      channel: input.channel,
      providerId: input.providerId,
      environment: input.environment,
      revokedAt: null,
    };
    if (input.templateId) query.templateId = input.templateId;
    const tpl = await this.templates.findOne(query).sort({ templateVersion: -1 }).exec();
    if (!tpl) {
      throw new ServiceUnavailableException(`Missing communication template for ${input.purpose} on ${input.channel}.`);
    }
    if (tpl.purpose !== input.purpose) {
      throw new ConflictException('Template purpose mismatch; cross-purpose template substitution is prohibited.');
    }
    if (tpl.approvalStatus !== 'APPROVED' && tpl.approvalStatus !== 'CONFIGURED') {
      throw new ServiceUnavailableException(`Communication template ${tpl.templateId} is ${tpl.approvalStatus} and not approved for delivery.`);
    }
    for (const reqVar of tpl.requiredVariables) {
      const val = input.variables[reqVar];
      if (typeof val !== 'string' || !val.trim() || val.length > 240) {
        throw new BadRequestException(`Missing or invalid required template variable: ${reqVar}`);
      }
    }
    return tpl;
  }

  /** Idempotent creation of durable payment notification intent from authoritative domain events. */
  async enqueuePaymentNotification(input: {
    domainEventId: string;
    purpose: CommunicationPurpose;
    recipientUserId: string;
    recipientRole: 'CUSTOMER' | 'EMPLOYEE' | 'ADMIN';
    channel: CommunicationChannel;
    maskedDestination?: string | null;
    pickupId?: string | null;
    instructionId?: string | null;
    operationId?: string | null;
    divisionId?: string | null;
    providerId?: string | null;
    environment?: 'SANDBOX' | 'PRODUCTION';
    templateId?: string | null;
    variables: Record<string, string>;
    safeSummaryText: string;
    expiresAt?: Date | null;
    currentPaymentState?: string | null;
  }): Promise<{ delivery: PaymentNotificationDeliveryDocument; duplicate: boolean }> {
    const notificationKey = `comm:${input.domainEventId}:${input.purpose}:${input.recipientUserId}:${input.channel}`;
    const existing = await this.deliveries.findOne({ notificationKey }).exec();
    if (existing) {
      return { delivery: existing, duplicate: true };
    }

    // Stale event suppression: do not emit processing/pending/failure after authoritative SUCCESSFUL!
    if (input.currentPaymentState === 'SUCCESSFUL' && STALE_SUPPRESSIBLE_PURPOSES.has(input.purpose)) {
      const suppressed = await this.deliveries.create({
        notificationKey,
        domainEventId: input.domainEventId,
        purpose: input.purpose,
        recipientUserId: input.recipientUserId,
        recipientRole: input.recipientRole,
        channel: input.channel,
        maskedDestination: input.maskedDestination ?? null,
        pickupId: input.pickupId ?? null,
        instructionId: input.instructionId ?? null,
        operationId: input.operationId ?? null,
        divisionId: input.divisionId ?? null,
        providerId: input.providerId ?? null,
        environment: input.environment ?? 'SANDBOX',
        deliveryState: 'SUPPRESSED',
        suppressedReason: 'Stale non-terminal/failure notification suppressed because payment is already SUCCESSFUL.',
        safeSummaryText: input.safeSummaryText,
        safeMetadata: this.sanitizeMetadata(input.variables),
      });
      return { delivery: suppressed, duplicate: false };
    }

    // Validate external channel template readiness (IN_APP always succeeds as truthful inbox state)
    let deliveryState: NotificationDeliveryState = 'READY_FOR_DELIVERY';
    let failureCategory: DeliveryFailureCategory | null = null;
    let resolvedTemplateId: string | null = input.templateId ?? null;
    let resolvedTemplateVersion: number | null = null;

    if (input.channel === 'SMS' || input.channel === 'WHATSAPP') {
      try {
        const tpl = await this.validateTemplateForDelivery({
          purpose: input.purpose,
          channel: input.channel,
          providerId: input.providerId || 'FAST2SMS',
          environment: input.environment ?? 'SANDBOX',
          templateId: input.templateId,
          variables: input.variables,
        });
        resolvedTemplateId = tpl.templateId;
        resolvedTemplateVersion = tpl.templateVersion;
      } catch (err) {
        if (OTP_PURPOSES.has(input.purpose)) {
          // Security-critical transaction OTP fails closed when approved template/delivery is unavailable.
          throw err;
        }
        deliveryState = 'BLOCKED_TEMPLATE_UNAVAILABLE';
        failureCategory = err instanceof ConflictException ? 'UNAPPROVED_TEMPLATE' : 'MISSING_TEMPLATE';
      }
    } else if (input.channel === 'IN_APP') {
      deliveryState = 'DELIVERED';
    }

    const delivery = await this.deliveries.create({
      notificationKey,
      domainEventId: input.domainEventId,
      purpose: input.purpose,
      recipientUserId: input.recipientUserId,
      recipientRole: input.recipientRole,
      channel: input.channel,
      maskedDestination: input.maskedDestination ?? null,
      templateId: resolvedTemplateId,
      templateVersion: resolvedTemplateVersion,
      pickupId: input.pickupId ?? null,
      instructionId: input.instructionId ?? null,
      operationId: input.operationId ?? null,
      divisionId: input.divisionId ?? null,
      providerId: input.providerId ?? null,
      environment: input.environment ?? 'SANDBOX',
      deliveryState,
      failureCategory,
      deliveredAt: deliveryState === 'DELIVERED' ? new Date() : null,
      expiresAt: input.expiresAt ?? null,
      safeSummaryText: input.safeSummaryText,
      safeMetadata: this.sanitizeMetadata(input.variables),
    });

    await this.outbox.createEvent('payment.communication.enqueued', {
      deliveryId: String(delivery._id),
      purpose: input.purpose,
      channel: input.channel,
      deliveryState,
      pickupId: input.pickupId ?? null,
    });

    return { delivery, duplicate: false };
  }

  /** Explicit allowlist payload construction — never persists OTP, PIN, nested objects, arrays, or raw account numbers. */
  private sanitizeMetadata(vars: Record<string, unknown>): Record<string, string> {
    const clean: Record<string, string> = {};
    for (const [k, v] of Object.entries(vars)) {
      if (!ALLOWED_METADATA_KEYS.has(k)) continue;
      if (v === null || v === undefined || typeof v === 'object') continue;
      if (typeof v !== 'string' && typeof v !== 'number') continue;
      const str = String(v).trim();
      if (!str || str.length > 120 || /\b\d{9,18}\b/.test(str) || /otp|pin|secret|token|password/i.test(str)) continue;
      clean[k] = str;
    }
    return clean;
  }

  async hasTemplatesForEnvironment(purpose: CommunicationPurpose, channel: CommunicationChannel, environment: 'SANDBOX' | 'PRODUCTION'): Promise<boolean> {
    const count = await this.templates.countDocuments({ purpose, channel, environment }).exec();
    return count > 0;
  }

  /** Controlled delivery worker with fenced claims, expiry suppression, and bounded retries (disabled in production). */
  async processDeliveryBatch(
    now = new Date(),
    options?: { forceEnableInTest?: boolean; limit?: number; adapter?: CommunicationChannelAdapter },
  ): Promise<Array<{ deliveryId: string; resultingState: NotificationDeliveryState }>> {
    if (
      !options?.forceEnableInTest &&
      (process.env.NODE_ENV === 'production' || process.env.PAYOUT_COMMUNICATION_WORKER_ENABLED !== 'true')
    ) {
      return [];
    }
    const activeAdapter = options?.adapter ?? this.adapter;
    const due = await this.deliveries
      .find({
        deliveryState: { $in: ['READY_FOR_DELIVERY', 'RETRY_SCHEDULED'] },
        $or: [{ nextRetryAt: null }, { nextRetryAt: { $lte: now } }],
      })
      .limit(options?.limit ?? 10)
      .exec();

    const results: Array<{ deliveryId: string; resultingState: NotificationDeliveryState }> = [];
    for (const item of due) {
      if (item.expiresAt && item.expiresAt.getTime() <= now.getTime()) {
        item.deliveryState = 'EXPIRED';
        item.failureCategory = 'EXPIRED_COMMUNICATION';
        await item.save();
        results.push({ deliveryId: String(item._id), resultingState: 'EXPIRED' });
        continue;
      }
      const owner = randomUUID();
      const claimed = await this.deliveries
        .findOneAndUpdate(
          {
            _id: item._id,
            deliveryState: { $in: ['READY_FOR_DELIVERY', 'RETRY_SCHEDULED'] },
            claimVersion: item.claimVersion,
          },
          {
            $set: {
              deliveryState: 'DELIVERY_IN_PROGRESS',
              claimOwner: owner,
              claimExpiresAt: new Date(now.getTime() + 60_000),
            },
            $inc: { claimVersion: 1, attemptCount: 1 },
          },
          { new: true },
        )
        .exec();
      if (!claimed) continue;

      if (!activeAdapter || !activeAdapter.configurationReady || !activeAdapter.supportedChannels.includes(claimed.channel)) {
        claimed.deliveryState = 'BLOCKED_CONFIGURATION';
        claimed.failureCategory = 'CONFIGURATION_FAILURE';
        await claimed.save();
        results.push({ deliveryId: String(claimed._id), resultingState: 'BLOCKED_CONFIGURATION' });
        continue;
      }

      const res = await activeAdapter.send({
        deliveryId: String(claimed._id),
        purpose: claimed.purpose,
        channel: claimed.channel,
        recipientUserId: claimed.recipientUserId,
        maskedDestination: claimed.maskedDestination,
        templateId: claimed.templateId,
        variables: Object.fromEntries(Object.entries(claimed.safeMetadata || {}).map(([k, v]) => [k, String(v ?? '')])),
        correlationId: claimed.notificationKey,
      });

      claimed.lastAttemptAt = now;
      claimed.providerMessageRef = res.providerMessageRef ?? claimed.providerMessageRef ?? null;

      if (res.outcome === 'DELIVERED') {
        claimed.deliveryState = 'DELIVERED';
        claimed.deliveredAt = now;
      } else if (res.outcome === 'PROVIDER_ACCEPTED') {
        // Provider acceptance is NOT recipient delivery confirmation!
        claimed.deliveryState = 'PROVIDER_ACCEPTED';
      } else if (res.outcome === 'UNKNOWN_OUTCOME') {
        claimed.deliveryState = 'DELIVERY_OUTCOME_UNKNOWN';
        claimed.failureCategory = 'UNKNOWN_DELIVERY_OUTCOME';
      } else if (res.outcome === 'PERMANENT_FAILURE') {
        claimed.deliveryState = 'DELIVERY_FAILED';
        claimed.failureCategory = res.failureCategory ?? 'DEFINITIVE_NON_DELIVERY';
      } else {
        // RATE_LIMITED or TEMPORARY_FAILURE: bounded retry unless expired or maxAttempts exceeded
        if (OTP_PURPOSES.has(claimed.purpose) && claimed.expiresAt && claimed.expiresAt.getTime() <= now.getTime()) {
          claimed.deliveryState = 'EXPIRED';
          claimed.failureCategory = 'EXPIRED_COMMUNICATION';
        } else if (claimed.attemptCount >= claimed.maxAttempts) {
          claimed.deliveryState = 'DEAD_LETTERED';
          claimed.failureCategory = res.failureCategory ?? 'TEMPORARY_OUTAGE';
        } else {
          claimed.deliveryState = 'RETRY_SCHEDULED';
          claimed.failureCategory = res.outcome === 'RATE_LIMITED' ? 'RATE_LIMITED' : 'TEMPORARY_OUTAGE';
          claimed.nextRetryAt = new Date(now.getTime() + (res.retryAfterMs ?? 30_000));
        }
      }
      await claimed.save();
      results.push({ deliveryId: String(claimed._id), resultingState: claimed.deliveryState });
    }
    return results;
  }

  /** Authenticated delivery callback — never mutates financial payout truth. */
  async processDeliveryCallback(raw: unknown, adapter?: CommunicationChannelAdapter) {
    const active = adapter ?? this.adapter;
    if (!active?.verifyCallback) {
      throw new ServiceUnavailableException('Communication delivery callback verifier is not configured.');
    }
    const ev = await active.verifyCallback(raw);
    const delivery = await this.deliveries
      .findOne({ providerId: ev.providerId, environment: ev.environment, providerMessageRef: ev.providerMessageRef })
      .exec();
    if (!delivery) throw new NotFoundException('Referenced communication delivery record not found.');
    if (ev.outcome === 'DELIVERED' && delivery.deliveryState !== 'DELIVERED') {
      delivery.deliveryState = 'DELIVERED';
      delivery.deliveredAt = new Date();
      await delivery.save();
    } else if (ev.outcome === 'FAILED' && delivery.deliveryState !== 'DELIVERED') {
      delivery.deliveryState = 'DELIVERY_FAILED';
      delivery.failureCategory = 'DEFINITIVE_NON_DELIVERY';
      await delivery.save();
    }
    return { deliveryId: String(delivery._id), deliveryState: delivery.deliveryState };
  }

  async getCapabilityMatrix(actor: CurrentUserPayload) {
    this.assertAdminReadAccess(actor, 'GLOBAL');
    const templates = await this.templates.find({ revokedAt: null }).lean().exec();
    const hasApprovedTxOtp = templates.some(
      (t) => t.purpose === 'ONLINE_TRANSACTION_AUTHORIZATION_OTP' && (t.approvalStatus === 'APPROVED' || t.approvalStatus === 'CONFIGURED'),
    );
    return {
      productionCommunicationWorkersEnabled: false,
      providers: [
        {
          providerId: this.adapter?.providerId ?? 'FAST2SMS',
          environment: this.adapter?.environment ?? 'SANDBOX',
          configurationReady: Boolean(this.adapter?.configurationReady),
          supportedChannels: this.adapter?.supportedChannels ?? ['SMS', 'WHATSAPP'],
          capabilities: {
            loginOtp: 'CONFIGURED',
            onlineTransactionAuthorizationOtp: hasApprovedTxOtp ? 'APPROVED' : 'APPROVAL_UNVERIFIED',
            cashAcknowledgmentOtp: 'APPROVAL_UNVERIFIED',
            paymentSuccess: 'CONFIGURED',
            paymentFailure: 'DRAFT',
            reversalAndRepayment: 'DRAFT',
            deliveryCallbacks: this.adapter?.verifyCallback ? 'IMPLEMENTED' : 'UNSUPPORTED',
            dltAndWhatsappExternalApproval: 'APPROVAL_UNVERIFIED',
          },
        },
      ],
    };
  }

  async listDeliveries(
    actor: CurrentUserPayload,
    filter: { divisionId?: string; purpose?: CommunicationPurpose; deliveryState?: NotificationDeliveryState; channel?: CommunicationChannel; pickupId?: string } = {},
  ) {
    this.assertAdminReadAccess(actor, filter.divisionId);
    const q: Record<string, unknown> = {};
    if (filter.divisionId) q.divisionId = filter.divisionId;
    if (filter.purpose) q.purpose = filter.purpose;
    if (filter.deliveryState) q.deliveryState = filter.deliveryState;
    if (filter.channel) q.channel = filter.channel;
    if (filter.pickupId) q.pickupId = filter.pickupId;
    return this.deliveries.find(q).sort({ createdAt: -1 }).limit(100).lean().exec();
  }

  async retryDelivery(actor: CurrentUserPayload, deliveryId: string, reason: string) {
    this.assertAdminReadAccess(actor, 'GLOBAL');
    if (!reason?.trim() || reason.trim().length < 10) {
      throw new BadRequestException('Retry reason (min 10 chars) is required.');
    }
    const row = await this.deliveries.findById(deliveryId).exec();
    if (!row) throw new NotFoundException('Notification delivery record not found.');
    if (OTP_PURPOSES.has(row.purpose)) {
      throw new ConflictException('Security-critical OTP deliveries cannot be retried via Admin recovery.');
    }
    if (row.deliveryState === 'DELIVERED' || row.deliveryState === 'SUPPRESSED') {
      throw new ConflictException(`Cannot retry notification in ${row.deliveryState} state.`);
    }
    row.deliveryState = 'RETRY_SCHEDULED';
    row.nextRetryAt = new Date();
    await row.save();
    return row;
  }

  async suppressDelivery(actor: CurrentUserPayload, deliveryId: string, reason: string) {
    this.assertAdminReadAccess(actor, 'GLOBAL');
    if (!reason?.trim() || reason.trim().length < 10) {
      throw new BadRequestException('Suppression reason (min 10 chars) is required.');
    }
    const row = await this.deliveries.findById(deliveryId).exec();
    if (!row) throw new NotFoundException('Notification delivery record not found.');
    row.deliveryState = 'SUPPRESSED';
    row.suppressedReason = reason.trim();
    await row.save();
    return row;
  }

  async listCustomerNotifications(customerId: string, pickupId?: string) {
    const q: Record<string, unknown> = { recipientUserId: customerId, recipientRole: 'CUSTOMER' };
    if (pickupId) q.pickupId = pickupId;
    return this.deliveries
      .find(q)
      .sort({ createdAt: -1 })
      .limit(50)
      .select('purpose channel maskedDestination pickupId instructionId deliveryState safeSummaryText deliveredAt createdAt')
      .lean()
      .exec();
  }

  async getEmployeePickupCommunicationStatus(pickupId: string, employeeUserId?: string) {
    if (this.pickups && this.employees) {
      if (!employeeUserId) {
        throw new ForbiddenException('Authenticated employee identity is required.');
      }
      const [pickup, employee] = await Promise.all([
        this.pickups.findById(pickupId).lean().exec(),
        this.employees.findOne({ userId: employeeUserId }).lean().exec(),
      ]);
      if (!pickup) {
        throw new NotFoundException('Pickup not found.');
      }
      if (!employee || employee.status !== EmployeeStatus.APPROVED) {
        throw new ForbiddenException('Active approved employee account is required.');
      }
      if (String(pickup.assignment?.employeeProfileId || '') !== String(employee._id)) {
        throw new ForbiddenException('Only the currently assigned employee can view pickup communication status.');
      }
      if (this.divisions && pickup.divisionId && employee.divisionId) {
        const [pDiv, eDiv] = await Promise.all([
          this.divisions.findById(pickup.divisionId).lean().exec(),
          this.divisions.findById(employee.divisionId).lean().exec(),
        ]);
        const pLoc = String(pDiv?.operationalOwnerDivisionId || pDiv?._id || pickup.divisionId);
        const eLoc = String(eDiv?.operationalOwnerDivisionId || eDiv?._id || employee.divisionId);
        if (pLoc !== eLoc) {
          throw new ForbiddenException('Employee belongs to another Service Location.');
        }
      }
    } else if (process.env.NODE_ENV === 'production') {
      throw new ServiceUnavailableException('Employee assignment communication scope validation is unavailable.');
    }
    const rows = await this.deliveries
      .find({ pickupId })
      .sort({ createdAt: -1 })
      .limit(20)
      .select('purpose channel deliveryState maskedDestination lastAttemptAt deliveredAt failureCategory')
      .lean()
      .exec();
    // Never expose raw OTP or customer private metadata to employee status view.
    return { pickupId, deliveries: rows };
  }
}
