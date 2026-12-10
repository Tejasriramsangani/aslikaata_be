import { forwardRef, Inject, Injectable, Logger, OnModuleDestroy, Optional } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Interval } from '@nestjs/schedule';
import { Model, type ClientSession } from 'mongoose';
import { OutboxEvent, OutboxEventDocument, OutboxStatus } from '../../common/outbox/outbox-event.schema.js';
import { RealtimeGateway } from '../realtime/realtime.gateway.js';
import { Pickup, PickupDocument } from '../pickups/schemas/pickup.schema.js';
import { PickupStatus } from '../pickups/schemas/pickup-status.enum.js';
import { EmployeeProfile, EmployeeProfileDocument } from '../employees/schemas/employee-profile.schema.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { NotificationAudience, NotificationType } from '../notifications/schemas/notification.schema.js';
import { planNotifications } from '../notifications/notification-templates.js';
import { WhatsappNotificationsService, WHATSAPP_JOB } from '../notifications/whatsapp-notifications.service.js';
import { PaymentCommunicationService } from '../notifications/payment-communication.service.js';
import { Settlement, SettlementDocument, PayoutStatus } from '../settlements/schemas/settlement.schema.js';

@Injectable()
export class OutboxService implements OnModuleDestroy {
  private readonly logger = new Logger(OutboxService.name);
  private isProcessing = false;
  private shuttingDown = false;

  onModuleDestroy(): void {
    this.shuttingDown = true;
  }

  constructor(
    @InjectModel(OutboxEvent.name)
    private readonly outboxModel: Model<OutboxEventDocument>,
    private readonly realtimeGateway: RealtimeGateway,
    @InjectModel(Pickup.name)
    private readonly pickupModel: Model<PickupDocument>,
    @InjectModel(EmployeeProfile.name)
    private readonly employeeProfileModel: Model<EmployeeProfileDocument>,
    private readonly notificationsService: NotificationsService,
    @Optional() private readonly whatsapp?: WhatsappNotificationsService,
    @Optional() @Inject(forwardRef(() => PaymentCommunicationService)) private readonly paymentComm?: PaymentCommunicationService,
    @Optional() @InjectModel(Settlement.name) private readonly settlementModel?: Model<SettlementDocument>,
  ) {}

  /**
   * Appends an event to the transactional outbox table.
   * Can run within an existing MongoDB transaction session for guaranteed atomicity.
   */
  async createEvent(
    eventType: string,
    payload: Record<string, any>,
    session?: ClientSession,
  ): Promise<OutboxEventDocument> {
    const [event] = await this.outboxModel.create(
      [
        {
          eventType,
          payload,
          status: OutboxStatus.PENDING,
          retryCount: 0,
        },
      ],
      { session, ordered: true },
    );
    return event;
  }

  /**
   * Task 6.3.1: Transactional Outbox Worker polling outboxevents.
   * Automatically executes every 5 seconds to process pending events.
   */
  @Interval(5000)
  async handleScheduledProcessing() {
    if (this.shuttingDown || process.env.DISABLE_SCHEDULED_JOBS === 'true' || process.env.DISABLE_OUTBOX_DISPATCH === 'true') return;
    if (this.isProcessing) return;
    this.isProcessing = true;
    try {
      await this.processPendingEvents();
    } catch (err: any) {
      this.logger.error(`Scheduled outbox processing encountered an error: ${err.message}`);
    } finally {
      this.isProcessing = false;
    }
  }

  /**
   * Processes all pending outbox events and dispatches them to real-time socket rooms.
   */
  async processPendingEvents(): Promise<{ processed: number; failed: number }> {
    const pendingEvents = await this.outboxModel
      .find({ status: OutboxStatus.PENDING, eventType: { $ne: WHATSAPP_JOB } })
      .sort({ occurredAt: 1 })
      .limit(50);

    let processedCount = 0;
    let failedCount = 0;

    for (const event of pendingEvents) {
      try {
        event.status = OutboxStatus.PROCESSING;
        await event.save();

        await this.dispatchEvent(event.eventType, event.payload, (event as any).occurredAt);

        event.status = OutboxStatus.PUBLISHED;
        event.error = undefined;
        await event.save();
        processedCount++;
      } catch (err: any) {
        this.logger.error(`Error processing outbox event ${event._id}: ${err.message}`, err.stack);
        event.retryCount += 1;
        event.error = err.message || 'Unknown processing error';

        // Exponential backoff retry limit (5 retries max)
        if (event.retryCount >= 5) {
          event.status = OutboxStatus.FAILED;
        } else {
          event.status = OutboxStatus.PENDING;
        }
        await event.save();
        failedCount++;
      }
    }

    return { processed: processedCount, failed: failedCount };
  }

  /**
   * Dispatches domain event to designated real-time socket rooms per Section 8 / Task 6.2.1.
   */
  private async dispatchEvent(eventType: string, payload: Record<string, any>, occurredAt?: Date) {
    switch (eventType) {
      case 'payment.instruction.recorded':
        // P5 records a non-dispatchable instruction. Never route it to a payout or
        // payment-success notification worker. Pickup clients may refresh status.
        if (payload.pickupId) await this.realtimeGateway.emitToPickup(payload.pickupId, eventType, payload);
        await this.enqueueAuthoritativePaymentNotification(eventType, payload);
        break;
      case 'pickup.requested':
        await this.realtimeGateway.emitToAdminQueue('pickup.requested', payload);
        break;

      case 'pickup.assigned':
        if (payload.employeeUserId) {
          await this.realtimeGateway.emitToEmployee(payload.employeeUserId, 'pickup.assigned', payload);
        }
        if (payload.customerId) {
          await this.realtimeGateway.emitToUser(payload.customerId, 'pickup.assigned', payload);
        }
        if (payload.reassigned) await this.notifyEmployeeOfReassignment(payload);
        await this.realtimeGateway.emitToAdminDashboard('pickup.assigned', payload);
        break;

      case 'pickup.status_changed':
        if (payload.pickupId) {
          await this.realtimeGateway.emitToPickup(payload.pickupId, 'pickup.status_changed', payload);
        }
        await this.realtimeGateway.emitToAdminDashboard('pickup.status_changed', payload);
        await this.notifyEmployeeOfPickupChange(payload);
        await this.sendPlannedNotifications(eventType, payload);
        break;

      case 'pickup.payment_details_changed': {
        // Notify authorized rooms with an identifier only; clients refetch through
        // their role-scoped pickup endpoint so no payment detail is broadcast broadly.
        const update = { pickupId: payload.pickupId };
        if (payload.customerId) await this.realtimeGateway.emitToUser(payload.customerId, eventType, update);
        if (payload.employeeUserId) await this.realtimeGateway.emitToEmployee(payload.employeeUserId, eventType, update);
        await this.realtimeGateway.emitToAdminDashboard(eventType, update);
        break;
      }

      case 'pickup.activity':
        if (payload.pickupId) await this.realtimeGateway.emitToPickup(payload.pickupId, 'pickup.activity', payload);
        await this.realtimeGateway.emitToAdminDashboard('pickup.activity', payload);
        break;

      case 'employee.duty_changed':
        await this.realtimeGateway.emitToAdminDashboard(eventType, { employeeProfileId: payload.employeeProfileId });
        break;

      case 'summary.ready':
        if (payload.customerId) {
          await this.realtimeGateway.emitToUser(payload.customerId, 'summary.ready', payload);
        }
        if (payload.pickupId) {
          await this.realtimeGateway.emitToPickup(payload.pickupId, 'summary.ready', payload);
        }
        await this.realtimeGateway.emitToAdminDashboard('summary.ready', { pickupId: payload.pickupId });
        await this.sendPlannedNotifications(eventType, payload);
        break;

      case 'settlement.completed':
      case 'otp.verified':
        if (payload.pickupId) {
          await this.realtimeGateway.emitToPickup(payload.pickupId, eventType, payload);
        }
        await this.realtimeGateway.emitToAdminDashboard(eventType, { pickupId: payload.pickupId });
        break;

      case 'pickup.completed':
        if (payload.pickupId) {
          await this.realtimeGateway.emitToPickup(payload.pickupId, 'pickup.completed', payload);
        }
        await this.realtimeGateway.emitToAdminDashboard('pickup.completed', payload);
        break;

      case 'employee.approved':
      case 'employee.document_rejected':
        if (payload.employeeUserId) {
          await this.realtimeGateway.emitToEmployee(payload.employeeUserId, eventType, payload);
        }
        await this.realtimeGateway.emitToAdminDashboard(eventType, payload);
        await this.sendPlannedNotifications(eventType, payload);
        break;

      case 'employee.cash-custody-restriction-changed':
        if (payload.employeeUserId) {
          await this.realtimeGateway.emitToEmployee(payload.employeeUserId, eventType, payload);
        }
        await this.realtimeGateway.emitToAdminDashboard(eventType, payload);
        break;

      case 'payment.payout.confirmed':
      case 'payout.reversal.recorded':
      case 'payout.exception.created':
      case 'payout.exception.repayment_approved':
        if (payload.pickupId) {
          await this.realtimeGateway.emitToPickup(payload.pickupId, eventType, payload);
        }
        await this.notifyEmployeeOfPaymentEvent(eventType, payload);
        await this.enqueueAuthoritativePaymentNotification(eventType, payload);
        break;

      default:
        this.logger.log(`Default event dispatch: ${eventType}`);
        if (payload.pickupId) {
          await this.realtimeGateway.emitToPickup(payload.pickupId, eventType, payload);
        }
    }
    // Best-effort preparation is separate from push/socket delivery and never sends in a business request.
    await this.whatsapp?.handleDomainEvent(eventType, payload, occurredAt);
  }

  /** Creates durable sanitized payment notification intent from outbox domain events using live settlement truth. */
  private async enqueueAuthoritativePaymentNotification(eventType: string, payload: Record<string, any>) {
    if (!this.paymentComm) return;
    try {
      const pickupId = payload.pickupId ? String(payload.pickupId) : null;
      const pickup = pickupId ? await this.pickupModel.findById(pickupId).select('customerId divisionId pickupCode totals').lean() : null;
      const recipientUserId = String(payload.customerId || pickup?.customerId || '');
      if (!recipientUserId) return;
      const settlement = pickupId && this.settlementModel
        ? await this.settlementModel.findOne({ pickupId }).select('payoutStatus amount').lean()
        : null;
      const currentPaymentState = settlement?.payoutStatus === PayoutStatus.CONFIRMED ? 'SUCCESSFUL' : null;
      const purpose =
        eventType === 'payment.payout.confirmed'
          ? 'PAYMENT_SUCCESSFUL'
          : eventType === 'payout.reversal.recorded'
            ? (payload.isFullReversal ? 'PAYMENT_FULL_REVERSAL' : 'PAYMENT_PARTIAL_REVERSAL')
            : eventType === 'payout.exception.repayment_approved'
              ? 'REPAYMENT_PROCESSING'
              : eventType === 'payout.exception.created'
                ? 'PAYMENT_UNDER_INVESTIGATION'
                : 'PAYMENT_PENDING_CONFIRMATION';
      const amountPaise = Number(payload.amountPaise || settlement?.amount || pickup?.totals?.totalAmount || 0);
      await this.paymentComm.enqueuePaymentNotification({
        domainEventId: `${eventType}:${String(payload.instructionId || payload.exceptionId || pickupId || Date.now())}`,
        purpose,
        recipientUserId,
        recipientRole: 'CUSTOMER',
        channel: 'IN_APP',
        pickupId,
        instructionId: payload.instructionId ? String(payload.instructionId) : null,
        divisionId: payload.divisionId ? String(payload.divisionId) : pickup?.divisionId ? String(pickup.divisionId) : null,
        variables: {
          ...(amountPaise > 0 ? { amount: (amountPaise / 100).toFixed(2) } : {}),
          ...(pickup?.pickupCode ? { pickupReference: pickup.pickupCode } : {}),
        },
        safeSummaryText:
          purpose === 'PAYMENT_SUCCESSFUL'
            ? `Payout confirmed for pickup ${pickup?.pickupCode || pickupId || ''}.`
            : purpose === 'PAYMENT_FULL_REVERSAL' || purpose === 'PAYMENT_PARTIAL_REVERSAL'
              ? 'A bank/provider payment reversal update has been recorded.'
              : purpose === 'REPAYMENT_PROCESSING'
                ? 'Controlled repayment authorization recorded.'
                : 'Payment update recorded; awaiting authoritative confirmation.',
        currentPaymentState,
      });
    } catch (err: any) {
      this.logger.warn(`Could not enqueue payment communication intent for ${eventType}: ${err.message}`);
    }
  }

  /**
   * In-app notifications for the employee a pickup belongs to. Hooked on the single
   * 'pickup.status_changed' event so every path is covered: admin assign, bulk auto-assign
   * and weekly route runs. Failures are logged and never fail the outbox event.
   */
  private async notifyEmployeeOfPickupChange(payload: Record<string, any>) {
    try {
      const isAssigned = payload.toStatus === PickupStatus.ASSIGNED;
      const isRescheduled = payload.action === 'RESCHEDULED';
      const isCancelled = payload.toStatus === PickupStatus.CANCELLED;
      const employeeNotice = payload.toStatus === PickupStatus.VERIFIED
        ? { type: NotificationType.PICKUP_CUSTOMER_VERIFIED, title: 'Customer verified', body: `Pickup ${payload.pickupCode || ''} is verified. You can begin collection.` }
        : payload.toStatus === PickupStatus.CUSTOMER_CONFIRMED
          ? { type: NotificationType.PICKUP_CUSTOMER_CONFIRMED, title: 'Collection summary confirmed', body: `The customer approved the summary for pickup ${payload.pickupCode || ''}. Enter the completion code to finish.` }
          : [PickupStatus.PAYMENT_PENDING, PickupStatus.SETTLED].includes(payload.toStatus)
            ? { type: NotificationType.PICKUP_PAYMENT_UPDATED, title: 'Payment status updated', body: `Payment for pickup ${payload.pickupCode || ''} changed to ${String(payload.toStatus).toLowerCase().replace(/_/g, ' ')}. Complete the payment step before requesting the completion code.` }
            : [PickupStatus.OTP_VERIFIED, PickupStatus.INVOICED, PickupStatus.COMPLETED].includes(payload.toStatus)
              ? { type: NotificationType.PICKUP_COMPLETED, title: 'Pickup completed', body: `Pickup ${payload.pickupCode || ''} is complete.` }
              : payload.toStatus === PickupStatus.FAILED
                ? { type: NotificationType.PICKUP_FAILED, title: 'Pickup could not be completed', body: `Pickup ${payload.pickupCode || ''} needs an operational follow-up.` }
                : null;
      if (!payload.pickupId || (!isAssigned && !isRescheduled && !isCancelled && !employeeNotice)) return;

      const pickup = await this.pickupModel.findById(payload.pickupId);
      const profileId = pickup?.assignment?.employeeProfileId;
      if (!pickup || !profileId) return;
      // A reschedule only matters to the employee while the pickup is still assigned to them.
      if (isRescheduled && pickup.status !== PickupStatus.ASSIGNED) return;

      const profile = await this.employeeProfileModel.findById(profileId);
      if (!profile) return;

      const slot = pickup.timeSlotSnapshot?.displayLabel;
      const when = [pickup.scheduledDate, slot].filter(Boolean).join(', ');
      const where = [pickup.addressSnapshot?.line1, pickup.addressSnapshot?.city].filter(Boolean).join(', ');
      const data = { pickupId: pickup._id.toString(), pickupCode: pickup.pickupCode };

      if (employeeNotice) {
        await this.notificationsService.notify({
          userId: profile.userId.toString(),
          audience: NotificationAudience.EMPLOYEE,
          ...employeeNotice,
          data,
        });
        return;
      }

      if (isCancelled) {
        await this.notificationsService.notify({
          userId: profile.userId.toString(),
          audience: NotificationAudience.EMPLOYEE,
          type: NotificationType.PICKUP_CANCELLED,
          title: 'Pickup cancelled',
          body: `${pickup.pickupCode} (${when}) was cancelled. It has been removed from your route.`,
          data,
        });
      } else if (isRescheduled) {
        await this.notificationsService.notify({
          userId: profile.userId.toString(),
          audience: NotificationAudience.EMPLOYEE,
          type: NotificationType.PICKUP_RESCHEDULED,
          title: 'Pickup rescheduled',
          body: `${pickup.pickupCode} moved to ${when}.${where ? ` Address: ${where}.` : ''}`,
          data,
        });
      } else {
        await this.notificationsService.notify({
          userId: profile.userId.toString(),
          audience: NotificationAudience.EMPLOYEE,
          type: NotificationType.PICKUP_ASSIGNED,
          title: 'New pickup assigned',
          body: `${pickup.pickupCode} • ${when}${where ? ` • ${where}` : ''}`,
          data,
        });
      }
    } catch (err: any) {
      this.logger.warn(`Could not notify employee for pickup ${payload.pickupId}: ${err.message}`);
    }
  }

  private async notifyEmployeeOfReassignment(payload: Record<string, any>) {
    if (!payload.reassigned || !payload.pickupId) return;
    try {
      const pickup = await this.pickupModel.findById(payload.pickupId);
      const currentProfileId = pickup?.assignment?.employeeProfileId;
      if (!pickup || !currentProfileId) return;
      const [currentProfile, previousProfile] = await Promise.all([
        this.employeeProfileModel.findById(currentProfileId),
        payload.previousEmployeeProfileId
          ? this.employeeProfileModel.findById(payload.previousEmployeeProfileId)
          : Promise.resolve(null),
      ]);
      if (!currentProfile) return;
      const data = { pickupId: pickup._id.toString(), pickupCode: pickup.pickupCode };
      const when = [pickup.scheduledDate, pickup.timeSlotSnapshot?.displayLabel].filter(Boolean).join(', ');
      const where = [pickup.addressSnapshot?.line1, pickup.addressSnapshot?.city].filter(Boolean).join(', ');
      await this.notificationsService.notify({
        userId: currentProfile.userId.toString(),
        audience: NotificationAudience.EMPLOYEE,
        type: NotificationType.PICKUP_ASSIGNED,
        title: 'Pickup reassigned to you',
        body: `${pickup.pickupCode} is now on your route for ${when}.${where ? ` Address: ${where}.` : ''}`,
        data,
      });
      if (previousProfile && String(previousProfile._id) !== String(currentProfile._id)) {
        await this.notificationsService.notify({
          userId: previousProfile.userId.toString(),
          audience: NotificationAudience.EMPLOYEE,
          type: NotificationType.PICKUP_REASSIGNED,
          title: 'Pickup reassigned',
          body: `${pickup.pickupCode} was moved to another executive and has been removed from your route.`,
          data,
        });
        await this.realtimeGateway.emitToEmployee(previousProfile.userId.toString(), 'pickup.assigned', { ...data, reassigned: true });
      }
    } catch (err: any) {
      this.logger.warn(`Could not notify employees about reassignment of ${payload.pickupId}: ${err.message}`);
    }
  }

  private async notifyEmployeeOfPaymentEvent(eventType: string, payload: Record<string, any>) {
    if (!payload.pickupId) return;
    const notice = eventType === 'payment.payout.confirmed'
      ? { title: 'Payment confirmed', body: `Payment for pickup ${payload.pickupCode || ''} is confirmed. Refresh the pickup before completing the workflow.` }
      : eventType === 'payout.reversal.recorded'
        ? { title: 'Payment reversal recorded', body: `A payment reversal update was recorded for pickup ${payload.pickupCode || ''}. Review the current payment status before continuing.` }
        : { title: 'Payment needs review', body: `Payment for pickup ${payload.pickupCode || ''} needs operational follow-up before the workflow can finish.` };
    try {
      const pickup = await this.pickupModel.findById(payload.pickupId);
      const profileId = pickup?.assignment?.employeeProfileId;
      if (!pickup || !profileId) return;
      const profile = await this.employeeProfileModel.findById(profileId);
      if (!profile?.userId) return;
      await this.notificationsService.notify({
        userId: profile.userId.toString(),
        audience: NotificationAudience.EMPLOYEE,
        type: NotificationType.PICKUP_PAYMENT_UPDATED,
        ...notice,
        data: { pickupId: pickup._id.toString(), pickupCode: pickup.pickupCode },
      });
    } catch (err: any) {
      this.logger.warn(`Could not notify employee about payment update for pickup ${payload.pickupId}: ${err.message}`);
    }
  }

  /**
   * Customer notifications (picker assigned / on the way / arrived, postponed, summary ready, ...) and
   * employee account notifications, as in-app inbox entries plus FCM push. Message wording lives in
   * notification-templates.ts. Hooked on 'pickup.status_changed' (not 'pickup.assigned') so every
   * assignment path is covered once. Failures are logged and never fail the outbox event.
   */
  private async sendPlannedNotifications(eventType: string, payload: Record<string, any>) {
    try {
      let employeeName: string | undefined;
      // The picker's name appears in the customer's "assigned / on the way / nearby" messages.
      if (
        eventType === 'pickup.status_changed' &&
        [PickupStatus.ASSIGNED, PickupStatus.ON_THE_WAY, PickupStatus.ARRIVED].includes(payload.toStatus) &&
        payload.customerId &&
        payload.pickupId
      ) {
        const pickup = await this.pickupModel.findById(payload.pickupId);
        employeeName = pickup?.assignment?.employeeName;
      }
      for (const n of planNotifications(eventType, payload, { employeeName })) {
        await this.notificationsService.notify(n);
      }
    } catch (err: any) {
      this.logger.warn(`Could not send notifications for ${eventType}: ${err.message}`);
    }
  }

  async listEvents(status?: OutboxStatus, limit: number = 50) {
    const filter: Record<string, any> = {};
    if (status) filter.status = status;
    return this.outboxModel.find(filter).sort({ occurredAt: -1 }).limit(limit);
  }
}
