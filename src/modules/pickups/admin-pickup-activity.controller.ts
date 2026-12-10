import {
  Controller,
  Get,
  Post,
  Body,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
  Param,
  Query,
  UseGuards,
} from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { isValidObjectId, Model, Types } from 'mongoose';
import type { Connection } from 'mongoose';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard.js';
import { RolesGuard } from '../../common/guards/roles.guard.js';
import { Roles, UserRole } from '../../common/decorators/roles.decorator.js';
import { StaffAccess, StaffRole } from '../../common/decorators/staff-access.decorator.js';
import { CurrentUser, type CurrentUserPayload } from '../../common/decorators/current-user.decorator.js';
import { Pickup, PickupDocument } from './schemas/pickup.schema.js';
import { PickupEvent, PickupEventDocument } from './schemas/pickup-event.schema.js';
import { PickupStatus } from './schemas/pickup-status.enum.js';
import { Settlement, SettlementDocument } from '../settlements/schemas/settlement.schema.js';
import { effectivePayoutStatus } from '../settlements/payment-status.js';
import { pickupActivityDurations } from './activity-durations.js';
import { PickupsService } from './pickups.service.js';

export interface OperationalExceptionItem {
  id: string;
  pickupCode: string;
  status: string;
  customerName: string;
  customerPhone: string;
  address: string;
  city: string;
  scheduledDate: string;
  preferredSlot: string;
  timeSlotId?: string;
  assignedEmployee?: {
    id?: string;
    name?: string;
    code?: string;
    vehicleNumber?: string;
    vehicleType?: string;
  } | null;
  primaryException: string;
  exceptionTypes: string[];
  severity: 'CRITICAL' | 'WARNING' | 'INFO';
  reason: string;
  lastActivityAt: string;
  minutesSinceLastActivity: number;
  netWeightKg?: number;
  totalAmount?: number;
}

function getEventDisplayInfo(event: {
  eventType: string;
  fromStatus?: string;
  toStatus?: string;
  actor?: { role?: string; name?: string | null };
  payload?: Record<string, any>;
}): { title: string; description: string; stageCategory: string } {
  const actorName = event.actor?.name || event.actor?.role || 'System';
  const reason = event.payload?.reason || event.payload?.notes || '';

  switch (event.eventType) {
    case 'STATUS_REQUESTED':
    case 'PICKUP_CREATED':
      return {
        title: 'Pickup Requested',
        description: 'Customer submitted pickup booking request.',
        stageCategory: 'BOOKING',
      };
    case 'STATUS_SCHEDULED':
      return {
        title: 'Pickup Scheduled',
        description: 'Scheduled for collection window.',
        stageCategory: 'SCHEDULING',
      };
    case 'STATUS_ASSIGNED':
      return {
        title: 'Employee Assigned',
        description: event.payload?.employeeName
          ? `Assigned to ${event.payload.employeeName} (${event.payload.employeeCode || ''}) with vehicle ${event.payload.vehicleNumber || 'Standard'}.`
          : 'Assigned to field technician.',
        stageCategory: 'DISPATCH',
      };
    case 'PICKUP_ACCEPTED':
      return { title: 'Employee Accepted Pickup', description: `${actorName} accepted the assigned pickup.`, stageCategory: 'DISPATCH' };
    case 'PHYSICAL_HANDOVER_COMPLETED':
      return { title: 'Physical Handover Recorded', description: `${actorName} confirmed scrap loading and handover.`, stageCategory: 'FIELD_OPS' };
    case 'WEIGHING_STARTED':
      return { title: 'Weighing Started', description: `${actorName} began entering measured scrap weight.`, stageCategory: 'FIELD_OPS' };
    case 'ASSIGNMENT_REASSIGNED':
      return {
        title: 'Employee Reassigned',
        description: `Reassigned from ${event.payload?.previousEmployeeName || 'previous employee'} to ${event.payload?.employeeName || 'replacement employee'}.${reason ? ` Reason: ${reason}` : ''}`,
        stageCategory: 'DISPATCH',
      };
    case 'ASSIGNMENT_UNASSIGNED':
      return {
        title: 'Assignment Removed',
        description: `Assignment unassigned by admin.${reason ? ` Reason: ${reason}` : ''}`,
        stageCategory: 'DISPATCH',
      };
    case 'ROUTE_SEQUENCE_REORDERED':
      return {
        title: 'Route Sequence Adjusted',
        description: `Planned stop sequence reordered by dispatcher.${reason ? ` Reason: ${reason}` : ''}`,
        stageCategory: 'ROUTING',
      };
    case 'STATUS_ON_THE_WAY':
      return {
        title: 'Employee En Route',
        description: `${actorName} started journey towards customer doorstep.`,
        stageCategory: 'FIELD_OPS',
      };
    case 'STATUS_ARRIVED':
      return {
        title: 'Employee Arrived',
        description: event.payload?.arrivalEvidence?.verificationResult === 'ADMIN_APPROVED_EXCEPTION'
          ? `${actorName} reported arrival under an approved GPS exception.`
          : `${actorName} arrived at customer doorstep location.`,
        stageCategory: 'FIELD_OPS',
      };
    case 'ARRIVAL_EXCEPTION_APPROVED':
      return { title: 'GPS Arrival Exception Approved', description: `An authorized administrator approved an arrival exception. Reason: ${reason || 'Recorded in audit event'}`, stageCategory: 'FIELD_OPS' };
    case 'CUSTOMER_REVIEW_STARTED':
      return { title: 'Customer Review Started', description: 'Customer opened the saved scrap summary for review.', stageCategory: 'APPROVAL' };
    case 'STATUS_VERIFIED':
      return {
        title: 'Doorstep QR Verified',
        description: 'Security QR token verified at customer doorstep.',
        stageCategory: 'FIELD_OPS',
      };
    case 'STATUS_IN_PROGRESS':
      return {
        title: 'Collection & Sorting Started',
        description: 'Scrap inspection and grade sorting underway.',
        stageCategory: 'FIELD_OPS',
      };
    case 'STATUS_MEASURED':
      return {
        title: 'Digital Weighing Completed',
        description: 'Scrap materials weighed with tare and deductions calculated.',
        stageCategory: 'FIELD_OPS',
      };
    case 'STATUS_SUMMARY_READY':
      return {
        title: 'Pickup Summary Generated',
        description: 'Itemized weight breakdown and settlement amount calculated.',
        stageCategory: 'FIELD_OPS',
      };
    case 'STATUS_CUSTOMER_CONFIRMED':
      return {
        title: 'Customer Approved Summary',
        description: 'Customer confirmed weights, rates, and final payment amount.',
        stageCategory: 'APPROVAL',
      };
    case 'STATUS_PAYMENT_PENDING':
      return {
        title: 'Payment Processing',
        description: 'Settlement payout initiated.',
        stageCategory: 'FINANCIAL',
      };
    case 'STATUS_SETTLED':
      return {
        title: 'Payment Settled',
        description: event.payload?.receiptNumber
          ? `Paid via ${event.payload.type || 'standard settlement'} (Receipt: ${event.payload.receiptNumber}).`
          : 'Payment settled successfully.',
        stageCategory: 'FINANCIAL',
      };
    case 'STATUS_OTP_VERIFIED':
      return {
        title: 'Closing Confirmation Code Verified',
        description: 'Customer verified collection completion OTP/code.',
        stageCategory: 'CLOSING',
      };
    case 'STATUS_INVOICED':
      return {
        title: 'Invoice & Voucher Issued',
        description: 'Official digital receipt and settlement voucher generated.',
        stageCategory: 'CLOSING',
      };
    case 'STATUS_COMPLETED':
      return {
        title: 'Pickup Successfully Completed',
        description: 'Pickup lifecycle finalized and closed.',
        stageCategory: 'CLOSING',
      };
    case 'STATUS_CANCELLED':
      return {
        title: 'Pickup Cancelled',
        description: reason ? `Cancelled. Reason: ${reason}` : 'Pickup was cancelled.',
        stageCategory: 'TERMINAL',
      };
    case 'STATUS_FAILED':
      return {
        title: 'Collection Failed',
        description: reason ? `Failed. Reason: ${reason}` : 'Doorstep collection could not be completed.',
        stageCategory: 'TERMINAL',
      };
    default:
      return {
        title: event.eventType.replace(/^STATUS_/, '').replace(/_/g, ' '),
        description: reason || `Operational transition to ${event.toStatus || 'next stage'}.`,
        stageCategory: 'GENERAL',
      };
  }
}

@Controller(['admin/pickups', 'api/v1/admin/pickups'])
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.ADMIN)
export class AdminPickupActivityController {
  constructor(
    @InjectModel(Pickup.name) private readonly pickups: Model<PickupDocument>,
    @InjectModel(PickupEvent.name) private readonly events: Model<PickupEventDocument>,
    @InjectModel(Settlement.name) private readonly settlements: Model<SettlementDocument>,
    @InjectConnection() private readonly connection: Connection,
    private readonly pickupsService: PickupsService,
  ) {}

  @Post(':id/arrival-exception')
  @StaffAccess({ write: [StaffRole.DISPATCHER] })
  async approveArrivalException(
    @CurrentUser() user: CurrentUserPayload,
    @Param('id') id: string,
    @Body('reason') reason: string,
  ) {
    const pickup = await this.findPickup(id);
    await this.assertPickupLocationAccess(user, pickup);
    await this.pickupsService.approveArrivalException(String(pickup._id), user.userId, reason);
    return { approved: true, pickupId: String(pickup._id) };
  }

  private async findPickup(id: string) {
    const pickup = await (isValidObjectId(id)
      ? this.pickups.findById(id)
      : this.pickups.findOne({ pickupCode: id })
    )
      .select(
        '_id pickupCode status customerId divisionId addressSnapshot timeSlotSnapshot estimatedWeightSnapshot assignment closure items totals timestamps createdAt updatedAt stopSequence',
      )
      .lean();
    if (!pickup) throw new NotFoundException('Pickup not found');
    return pickup;
  }

  /** Enforce the staff member's canonical Service Location on direct pickup detail requests. */
  private async assertPickupLocationAccess(
    user: CurrentUserPayload,
    pickup: { divisionId?: unknown },
  ): Promise<void> {
    if (user.staffRole === StaffRole.SUPER_ADMIN) return;
    if (!Types.ObjectId.isValid(user.userId) || !Types.ObjectId.isValid(String(pickup.divisionId || ''))) {
      throw new ForbiddenException('Service Location access is not configured.');
    }
    const db = this.connection.db;
    if (!db) throw new ForbiddenException('Service Location access is not configured.');
    const userId = new Types.ObjectId(user.userId);
    const pickupDivisionId = new Types.ObjectId(String(pickup.divisionId));
    const [credential, pickupDivision] = await Promise.all([
      db.collection('admincredentials').findOne(
        { userId },
        { projection: { divisionId: 1 } },
      ),
      db.collection('divisions').findOne(
        { _id: pickupDivisionId },
        { projection: { operationalOwnerDivisionId: 1 } },
      ),
    ]);
    if (!credential?.divisionId) {
      throw new ForbiddenException('Service Location access is not configured.');
    }
    const staffDivisionId = new Types.ObjectId(String(credential.divisionId));
    const staffDivision = await db.collection('divisions').findOne(
      { _id: staffDivisionId },
      { projection: { operationalOwnerDivisionId: 1 } },
    );
    const staffOwner = String(staffDivision?.operationalOwnerDivisionId || staffDivisionId);
    const pickupOwner = String(pickupDivision?.operationalOwnerDivisionId || pickupDivisionId);
    if (staffOwner !== pickupOwner) {
      throw new ForbiddenException('This pickup is outside your Service Location.');
    }
  }

  /**
   * Identifies and returns operational exceptions across pickups (overdue, unassigned,
   * missed schedules, stalled field ops, payment pending, failed, cancelled).
   */
  @Get('exceptions')
  @StaffAccess({ read: [StaffRole.DISPATCHER] })
  async getOperationalExceptions(
    @Query('date') date?: string,
    @Query('type') type?: string,
    @Query('employeeId') employeeId?: string,
    @Query('q') q?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      throw new BadRequestException('Date must be in YYYY-MM-DD format.');
    }

    const pageNum = Math.max(1, parseInt(page || '1', 10) || 1);
    const pageSize = Math.min(100, Math.max(1, parseInt(limit || '20', 10) || 20));

    const now = new Date();
    const today = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Kolkata',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(now);

    const currentTimeStr = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Kolkata',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(now);

    // Build base candidate query
    const filter: Record<string, any> = {};
    if (date) {
      // If filtering by a specific date, look at that date (and past dates if requesting overdue)
      if (type === 'OVERDUE') {
        filter.scheduledDate = { $lt: today };
      } else {
        filter.scheduledDate = date;
      }
    } else if (type === 'OVERDUE') {
      filter.scheduledDate = { $lt: today };
    }

    if (employeeId) {
      filter['assignment.employeeProfileId'] = employeeId;
    }

    const candidatePickups = await this.pickups
      .find(filter)
      .select(
        '_id pickupCode status scheduledDate timeSlotSnapshot addressSnapshot assignment items totals closure timestamps createdAt updatedAt',
      )
      .sort({ scheduledDate: 1, 'timeSlotSnapshot.startTime': 1, createdAt: -1 })
      .limit(600)
      .lean();

    const exceptionItems: OperationalExceptionItem[] = [];

    let overdueCount = 0;
    let unassignedCount = 0;
    let missedScheduleCount = 0;
    let stalledCount = 0;
    let paymentPendingCount = 0;
    let failedCount = 0;
    let cancelledCount = 0;

    for (const p of candidatePickups) {
      const pStatus = p.status as PickupStatus;
      const pScheduledDate = p.scheduledDate;
      const isTerminal = [PickupStatus.COMPLETED, PickupStatus.CANCELLED, PickupStatus.FAILED].includes(pStatus);
      const lastActiveDate = p.updatedAt ? new Date(p.updatedAt) : p.createdAt ? new Date(p.createdAt) : now;
      const minutesSinceLastActivity = Math.max(0, Math.round((now.getTime() - lastActiveDate.getTime()) / 60000));

      const types: string[] = [];
      let severity: 'CRITICAL' | 'WARNING' | 'INFO' = 'INFO';
      let reason = '';

      // 1. OVERDUE: past scheduled date and not in terminal state
      const isOverdue = pScheduledDate < today && !isTerminal;
      if (isOverdue) {
        types.push('OVERDUE');
        overdueCount++;
      }

      // 2. UNASSIGNED: requested or scheduled without an assigned employee
      const isUnassigned = [PickupStatus.REQUESTED, PickupStatus.SCHEDULED].includes(pStatus) && !p.assignment?.employeeProfileId;
      if (isUnassigned) {
        types.push('UNASSIGNED');
        unassignedCount++;
      }

      // 3. MISSED_SCHEDULE: slot time has elapsed without collection started
      const slotEndTime = p.timeSlotSnapshot?.endTime;
      const isPastSlot =
        pScheduledDate < today ||
        (pScheduledDate === today && slotEndTime && slotEndTime <= currentTimeStr);
      const isMissedSchedule =
        isPastSlot && [PickupStatus.REQUESTED, PickupStatus.SCHEDULED, PickupStatus.ASSIGNED].includes(pStatus);
      if (isMissedSchedule) {
        types.push('MISSED_SCHEDULE');
        missedScheduleCount++;
      }

      // 4. STALLED: in-progress operation without updates for > 120 minutes
      const inProgressStatuses = [
        PickupStatus.ON_THE_WAY,
        PickupStatus.ARRIVED,
        PickupStatus.VERIFIED,
        PickupStatus.IN_PROGRESS,
        PickupStatus.MEASURED,
        PickupStatus.SUMMARY_READY,
        PickupStatus.SETTLED,
      ];
      const isStalled = inProgressStatuses.includes(pStatus) && minutesSinceLastActivity > 120;
      if (isStalled) {
        types.push('STALLED');
        stalledCount++;
      }

      // 5. PAYMENT_PENDING: summary confirmed by customer but payment not completed
      const isPaymentPending =
        pStatus === PickupStatus.PAYMENT_PENDING ||
        (pStatus === PickupStatus.CUSTOMER_CONFIRMED && !p.timestamps?.settledAt);
      if (isPaymentPending) {
        types.push('PAYMENT_PENDING');
        paymentPendingCount++;
      }

      // 6. FAILED: collection failed at doorstep
      const isFailed = pStatus === PickupStatus.FAILED;
      if (isFailed) {
        types.push('FAILED');
        failedCount++;
      }

      // 7. CANCELLED: cancelled pickup
      const isCancelled = pStatus === PickupStatus.CANCELLED;
      if (isCancelled) {
        types.push('CANCELLED');
        cancelledCount++;
      }

      // If no exception flags triggered, skip
      if (types.length === 0) continue;

      // Determine primary exception and severity
      let primaryException = types[0];
      if (types.includes('OVERDUE')) {
        primaryException = 'OVERDUE';
        severity = 'CRITICAL';
        reason = `Scheduled for ${pScheduledDate}, but pickup is still open in stage ${pStatus}.`;
      } else if (types.includes('MISSED_SCHEDULE')) {
        primaryException = 'MISSED_SCHEDULE';
        severity = 'CRITICAL';
        reason = `Scheduled slot (${p.timeSlotSnapshot?.displayLabel || pScheduledDate}) has passed, but collection has not started.`;
      } else if (types.includes('FAILED')) {
        primaryException = 'FAILED';
        severity = 'CRITICAL';
        reason = p.closure?.reason ? `Collection failed: ${p.closure.reason}` : 'Doorstep collection failed.';
      } else if (types.includes('STALLED')) {
        primaryException = 'STALLED';
        severity = 'WARNING';
        reason = `Stalled for ${minutesSinceLastActivity} mins in stage ${pStatus} without progress update.`;
      } else if (types.includes('PAYMENT_PENDING')) {
        primaryException = 'PAYMENT_PENDING';
        severity = 'WARNING';
        reason = 'Customer confirmed scrap weight; payment settlement pending.';
      } else if (types.includes('UNASSIGNED')) {
        primaryException = 'UNASSIGNED';
        severity = 'WARNING';
        reason = `Awaiting employee assignment for slot ${p.timeSlotSnapshot?.displayLabel || pScheduledDate}.`;
      } else if (types.includes('CANCELLED')) {
        primaryException = 'CANCELLED';
        severity = 'INFO';
        reason = p.closure?.reason ? `Cancelled: ${p.closure.reason}` : 'Pickup cancelled.';
      }

      exceptionItems.push({
        id: String(p._id),
        pickupCode: p.pickupCode,
        status: p.status,
        customerName: (p as any).customerName || (p.addressSnapshot as any)?.name || 'Customer',
        customerPhone: (p as any).customerPhone || (p.addressSnapshot as any)?.phone || '—',
        address:
          [p.addressSnapshot?.houseNumber, p.addressSnapshot?.line1, p.addressSnapshot?.line2, p.addressSnapshot?.city]
            .filter(Boolean)
            .join(', ') || 'Address unavailable',
        city: p.addressSnapshot?.city || 'Vijayawada',
        scheduledDate: p.scheduledDate,
        preferredSlot: p.timeSlotSnapshot?.displayLabel || 'Standard Window',
        timeSlotId: p.timeSlotId ? String(p.timeSlotId) : undefined,
        assignedEmployee: p.assignment?.employeeProfileId
          ? {
              id: String(p.assignment.employeeProfileId),
              name: p.assignment.employeeName || 'Assigned Driver',
              code: p.assignment.employeeCode || '',
              vehicleNumber: p.assignment.vehicleNumber,
              vehicleType: p.assignment.vehicleType,
            }
          : null,
        primaryException,
        exceptionTypes: types,
        severity,
        reason,
        lastActivityAt: lastActiveDate.toISOString(),
        minutesSinceLastActivity,
        netWeightKg: p.totals?.netWeightGrams ? p.totals.netWeightGrams / 1000 : undefined,
        totalAmount: p.totals?.totalAmount,
      });
    }

    // Filter by type if specific type requested
    let filtered = exceptionItems;
    if (type && type !== 'ALL') {
      filtered = filtered.filter((item) => item.exceptionTypes.includes(type));
    }

    // Filter by search query if provided
    if (q?.trim()) {
      const searchLower = q.trim().toLowerCase();
      filtered = filtered.filter(
        (item) =>
          item.pickupCode.toLowerCase().includes(searchLower) ||
          item.customerName.toLowerCase().includes(searchLower) ||
          item.customerPhone.includes(searchLower) ||
          (item.assignedEmployee?.name && item.assignedEmployee.name.toLowerCase().includes(searchLower)) ||
          item.address.toLowerCase().includes(searchLower),
      );
    }

    const total = filtered.length;
    const startIndex = (pageNum - 1) * pageSize;
    const paginatedItems = filtered.slice(startIndex, startIndex + pageSize);

    return {
      counts: {
        totalExceptions: exceptionItems.length,
        overdue: overdueCount,
        unassigned: unassignedCount,
        missedSchedule: missedScheduleCount,
        stalled: stalledCount,
        paymentPending: paymentPendingCount,
        failed: failedCount,
        cancelled: cancelledCount,
      },
      items: paginatedItems,
      pagination: {
        page: pageNum,
        limit: pageSize,
        total,
        totalPages: Math.ceil(total / pageSize) || 1,
      },
    };
  }

  /**
   * Returns global chronological operational audit event history across pickups.
   */
  @Get('history')
  @StaffAccess({ read: [StaffRole.DISPATCHER] })
  async getOperationalHistory(
    @Query('date') date?: string,
    @Query('employeeId') employeeId?: string,
    @Query('status') status?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      throw new BadRequestException('Date must be in YYYY-MM-DD format.');
    }

    const pageNum = Math.max(1, parseInt(page || '1', 10) || 1);
    const pageSize = Math.min(100, Math.max(1, parseInt(limit || '20', 10) || 20));

    const eventFilter: Record<string, any> = {};
    if (status) {
      eventFilter.toStatus = status;
    }

    if (date) {
      const startOfDay = new Date(`${date}T00:00:00.000Z`);
      const endOfDay = new Date(`${date}T23:59:59.999Z`);
      eventFilter.occurredAt = { $gte: startOfDay, $lte: endOfDay };
    }

    if (employeeId) {
      eventFilter.$or = [
        { 'payload.employeeProfileId': employeeId },
        { 'actor.userId': employeeId },
      ];
    }

    const total = await this.events.countDocuments(eventFilter);
    const rows = await this.events
      .find(eventFilter)
      .select('pickupId eventType fromStatus toStatus occurredAt actor payload')
      .sort({ occurredAt: -1, _id: -1 })
      .skip((pageNum - 1) * pageSize)
      .limit(pageSize)
      .lean();

    const items = rows.map((r) => {
      const display = getEventDisplayInfo(r);
      return {
        id: String(r._id),
        pickupId: r.pickupId,
        eventType: r.eventType,
        fromStatus: r.fromStatus,
        toStatus: r.toStatus,
        occurredAt: (r as any).occurredAt || (r as any).createdAt,
        actor: {
          role: r.actor?.role || 'SYSTEM',
          name: r.actor?.name || null,
          userId: r.actor?.userId || null,
        },
        payload: r.payload || {},
        displayTitle: display.title,
        displayDescription: display.description,
        stageCategory: display.stageCategory,
      };
    });

    return {
      items,
      pagination: {
        page: pageNum,
        limit: pageSize,
        total,
        totalPages: Math.ceil(total / pageSize) || 1,
      },
    };
  }

  /**
   * Returns comprehensive chronological activity timeline and complete operational state
   * for a specific pickup order.
   */
  @Get(':id/activity')
  @StaffAccess({ read: [StaffRole.ADMIN, StaffRole.DISPATCHER, StaffRole.YARD_MANAGER] })
  async activity(
    @CurrentUser() user: CurrentUserPayload,
    @Param('id') id: string,
  ) {
    const pickup = await this.findPickup(id);
    await this.assertPickupLocationAccess(user, pickup);
    const pickupIdStr = String(pickup._id);

    // Fetch all recorded pickup events chronologically
    const rawEvents = await this.events
      .find({ pickupId: pickupIdStr })
      .select('eventType fromStatus toStatus occurredAt actor payload')
      .sort({ occurredAt: 1, _id: 1 })
      .limit(500)
      .lean();

    // Check if initial creation event exists; if not, synthesize initial booking event
    const eventsList = [...rawEvents];
    const hasInitial = eventsList.some(
      (e) => e.eventType === 'STATUS_REQUESTED' || e.eventType === 'PICKUP_CREATED',
    );
    if (!hasInitial && (pickup as any).createdAt) {
      eventsList.unshift({
        _id: `synth-created-${pickupIdStr}`,
        pickupId: pickupIdStr,
        eventType: 'STATUS_REQUESTED',
        fromStatus: null as any,
        toStatus: PickupStatus.REQUESTED,
        occurredAt: (pickup as any).createdAt,
        actor: {
          role: 'CUSTOMER',
          name: (pickup as any).customerName || (pickup.addressSnapshot as any)?.name || 'Customer',
          userId: pickup.customerId ? String(pickup.customerId) : null,
        },
        payload: {
          scheduledDate: pickup.scheduledDate,
          preferredSlot: pickup.timeSlotSnapshot?.displayLabel,
        },
      } as any);
    }

    // Format events with display titles and stage categories
    const formattedEvents = eventsList.map((e) => {
      const display = getEventDisplayInfo(e);
      return {
        _id: String(e._id),
        eventType: e.eventType,
        fromStatus: e.fromStatus,
        toStatus: e.toStatus,
        occurredAt: (e as any).occurredAt || (e as any).createdAt,
        actor: {
          role: e.actor?.role || 'SYSTEM',
          name: e.actor?.name || null,
          userId: e.actor?.userId || null,
        },
        payload: e.payload || {},
        displayTitle: display.title,
        displayDescription: display.description,
        stageCategory: display.stageCategory,
      };
    });

    // Settlement snapshot
    const mayViewPayment = [StaffRole.SUPER_ADMIN, StaffRole.DISPATCHER, StaffRole.ACCOUNTANT].includes(user.staffRole as StaffRole);
    const settlementRecord = mayViewPayment
      ? await this.settlements
          .findOne({ pickupId: pickupIdStr })
          .select('type amount status settledAt receiptNumber payoutStatus payoutConfirmedAt upiReference')
          .lean()
      : null;
    const settlement = settlementRecord
      ? {
          ...settlementRecord,
          payoutStatus: effectivePayoutStatus(settlementRecord),
        }
      : null;
    const invoice = [StaffRole.SUPER_ADMIN, StaffRole.ACCOUNTANT].includes(user.staffRole as StaffRole)
      ? await this.connection.db?.collection('invoices').findOne(
          { pickupId: new Types.ObjectId(pickupIdStr) },
          { projection: { _id: 1, invoiceNumber: 1, totalAmount: 1, issuedAt: 1, type: 1 } },
        ) ?? null
      : null;

    // Weighed items breakdown
    const items = (pickup.items || []).map((item) => ({
      categoryId: item.categoryId,
      productName: item.productName || item.categoryId || 'Scrap Material',
      unit: item.unit ?? 'KG',
      pricingModel: item.pricingModel ?? 'FIXED_PER_KG',
      pieceCount: item.pieceCount ?? 0,
      grossWeightGrams: item.grossWeightGrams,
      wastageGrams: item.wastageGrams,
      netWeightGrams: item.netWeightGrams,
      ratePerKgSnapshot: item.ratePerKgSnapshot,
      appliedUnitRatePaise: item.appliedUnitRatePaise ?? item.ratePerKgSnapshot,
      amount: item.amount,
    }));

    // Operational timing calculations
    const now = new Date();
    const lastActiveAt =
      formattedEvents.length > 0
        ? new Date(formattedEvents[formattedEvents.length - 1].occurredAt)
        : (pickup as any).updatedAt
          ? new Date((pickup as any).updatedAt)
          : now;
    const minutesSinceLastActivity = Math.max(0, Math.round((now.getTime() - lastActiveAt.getTime()) / 60000));

    // Evaluate active exception flags on this pickup
    const today = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Kolkata',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(now);
    const exceptions: string[] = [];
    const isTerminal = [PickupStatus.COMPLETED, PickupStatus.CANCELLED, PickupStatus.FAILED].includes(
      pickup.status as PickupStatus,
    );
    if (pickup.scheduledDate < today && !isTerminal) exceptions.push('OVERDUE');
    if (
      [PickupStatus.REQUESTED, PickupStatus.SCHEDULED].includes(pickup.status as PickupStatus) &&
      !pickup.assignment?.employeeProfileId
    ) {
      exceptions.push('UNASSIGNED');
    }
    if (pickup.status === PickupStatus.FAILED) exceptions.push('FAILED');
    if (pickup.status === PickupStatus.CANCELLED) exceptions.push('CANCELLED');
    if (
      pickup.status === PickupStatus.PAYMENT_PENDING ||
      (pickup.status === PickupStatus.CUSTOMER_CONFIRMED && !settlement?.settledAt)
    ) {
      exceptions.push('PAYMENT_PENDING');
    }

    return {
      pickup: {
        id: pickupIdStr,
        pickupCode: pickup.pickupCode,
        status: pickup.status,
        scheduledDate: pickup.scheduledDate,
        preferredSlot: pickup.timeSlotSnapshot?.displayLabel || 'Standard Window',
        timeSlotId: pickup.timeSlotId ? String(pickup.timeSlotId) : undefined,
        customerName: (pickup as any).customerName || (pickup.addressSnapshot as any)?.name || 'Customer',
        customerPhone: (pickup as any).customerPhone || (pickup.addressSnapshot as any)?.phone || '—',
        address: [
          pickup.addressSnapshot?.houseNumber,
          pickup.addressSnapshot?.line1,
          pickup.addressSnapshot?.line2,
          pickup.addressSnapshot?.city,
        ]
          .filter(Boolean)
          .join(', ') || 'Address unavailable',
        pincode: pickup.addressSnapshot?.pincode,
        assignment: pickup.assignment
          ? {
              employeeProfileId: pickup.assignment.employeeProfileId,
              employeeName: pickup.assignment.employeeName,
              employeeCode: pickup.assignment.employeeCode,
              vehicleType: pickup.assignment.vehicleType,
              vehicleNumber: pickup.assignment.vehicleNumber,
              assignedAt: pickup.assignment.assignedAt,
              acceptedAt: pickup.assignment.acceptedAt ?? null,
            }
          : null,
        stopSequence: pickup.stopSequence ?? null,
        closure: pickup.closure ?? null,
        timestamps: pickup.timestamps ?? null,
        createdAt: (pickup as any).createdAt,
        updatedAt: (pickup as any).updatedAt,
        minutesSinceLastActivity,
        exceptions,
      },
      events: formattedEvents,
      items,
      invoice,
      totals: {
        grossWeightGrams: pickup.totals?.grossWeightGrams,
        wastageGrams: pickup.totals?.wastageGrams,
        netWeightGrams: pickup.totals?.netWeightGrams,
        totalPieceCount: pickup.totals?.totalPieceCount ?? items.reduce((sum, item) => sum + (item.unit === 'PIECE' ? item.pieceCount : 0), 0),
        totalAmount: pickup.totals?.totalAmount,
      },
      settlement: settlement || null,
      durations: pickupActivityDurations({
        status: pickup.status,
        assignedAt: pickup.assignment?.assignedAt,
        acceptedAt: pickup.assignment?.acceptedAt,
        onTheWayAt: pickup.timestamps?.onTheWayAt,
        arrivedAt: pickup.timestamps?.arrivedAt,
        verifiedAt: pickup.timestamps?.verifiedAt,
        startedAt: pickup.timestamps?.startedAt,
        weighingStartedAt: pickup.timestamps?.weighingStartedAt,
        measuredAt: pickup.timestamps?.measuredAt,
        summaryReadyAt: formattedEvents.find((event) => event.eventType === 'STATUS_SUMMARY_READY')?.occurredAt,
        reviewStartedAt: pickup.timestamps?.reviewStartedAt,
        confirmedAt: pickup.timestamps?.confirmedAt,
        completedAt: pickup.timestamps?.completedAt,
      }),
    };
  }

  @Get(':id/assignment-history')
  @StaffAccess({ read: [StaffRole.DISPATCHER] })
  async assignmentHistory(@Param('id') id: string) {
    const pickup = await this.findPickup(id);
    const rows = await this.events
      .find({
        pickupId: String(pickup._id),
        $or: [
          { toStatus: PickupStatus.ASSIGNED },
          { 'payload.action': 'UNASSIGNED' },
          { 'payload.action': 'REASSIGNED' },
        ],
      })
      .select(
        'eventType fromStatus toStatus occurredAt actor.role payload.employeeName payload.employeeCode payload.previousEmployeeProfileId payload.action payload.reason payload.previousEmployeeName',
      )
      .sort({ occurredAt: -1, _id: -1 })
      .limit(200)
      .lean();
    return { items: rows, limit: 200 };
  }

  @Get(':id/payment')
  @StaffAccess({ read: [StaffRole.ACCOUNTANT] })
  async payment(
    @CurrentUser() user: CurrentUserPayload,
    @Param('id') id: string,
  ) {
    const pickup = await this.findPickup(id);
    await this.assertPickupLocationAccess(user, pickup);
    const settlementRecord = await this.settlements
      .findOne({ pickupId: String(pickup._id) })
      .select('type amount status settledAt receiptNumber payoutStatus payoutConfirmedAt upiReference')
      .lean();
    const settlement = settlementRecord
      ? {
          ...settlementRecord,
          payoutStatus: effectivePayoutStatus(settlementRecord),
        }
      : null;
    return { settlement: settlement || null };
  }
}
