import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
  ConflictException,
  Logger,
  Inject,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';

import { PayoutStatus, Settlement, SettlementDocument, SettlementStatus, SettlementType } from './schemas/settlement.schema.js';
import { effectivePayoutStatus } from './payment-status.js';
import { DonationRecipient, DonationRecipientDocument } from './schemas/donation-recipient.schema.js';
import { Invoice, InvoiceDocument, InvoiceType } from '../invoices/schemas/invoice.schema.js';
import { Pickup, PickupDocument } from '../pickups/schemas/pickup.schema.js';
import { PickupEvent, PickupEventDocument } from '../pickups/schemas/pickup-event.schema.js';
import { PickupStatus } from '../pickups/schemas/pickup-status.enum.js';
import { OtpChallenge, OtpChallengeDocument, OtpPurpose } from '../identity/schemas/otp-challenge.schema.js';
import { User, UserDocument } from '../identity/schemas/user.schema.js';
import { CustomerProfile, CustomerProfileDocument } from '../customers/schemas/customer-profile.schema.js';
import { EmployeeProfile, EmployeeProfileDocument } from '../employees/schemas/employee-profile.schema.js';
import { PickupInventoryReceipt, PickupInventoryReceiptDocument } from './schemas/pickup-inventory-receipt.schema.js';
import { PickupStateMachineService } from '../pickups/pickup-state-machine.service.js';
import { SequenceService } from '../../common/database/sequence.service.js';
import { TransactionRunner } from '../../common/database/transaction-runner.js';
import { IdentityService } from '../identity/identity.service.js';
import { CryptoUtil } from '../../common/utils/crypto.util.js';
import { UserRole } from '../../common/decorators/roles.decorator.js';
import {
  RecordSettlementDto,
  VerifyClosingOtpDto,
  CreateDonationRecipientDto,
  QuerySettlementsDto,
} from './dto/settlement.dto.js';
import type { CurrentUserPayload } from '../../common/decorators/current-user.decorator.js';
import { OutboxService } from '../outbox/outbox.service.js';
import { DailyStatsService } from '../analytics/daily-stats.service.js';
import { FinancialPostingService } from '../operations/financial-posting.service.js';
import { FundAuthorizationService } from '../fund-authorization/fund-authorization.service.js';
import { PaymentAuthorizationService } from '../payment-authorization/payment-authorization.service.js';
import { PayoutRecoveryService } from '../payment-authorization/payout-recovery.service.js';
import { PaymentCommunicationService } from '../notifications/payment-communication.service.js';
import { FinancialSecurityService } from '../payment-authorization/financial-security.service.js';
import { SMS_SERVICE, type ISmsService } from '../identity/sms/sms.interface.js';
import { PhysicalCashService } from '../operations/physical-cash.service.js';

/**
 * The customer sees the completion code from the moment the weighing summary is ready (right under the
 * summary) until the pickup is completed. Sharing the code is how they confirm the summary.
 */
const CLOSING_CODE_STATUSES: PickupStatus[] = [
  PickupStatus.SUMMARY_READY,
  PickupStatus.CUSTOMER_CONFIRMED,
  PickupStatus.PAYMENT_PENDING,
  PickupStatus.SETTLED,
];
/** Long enough to cover handing over the money; the customer can refresh for a new one any time. */
/** Statuses a completion code can finish: summary ready (the code confirms it) up to payment recorded. */
const COMPLETABLE_STATUSES: PickupStatus[] = [
  PickupStatus.SUMMARY_READY,
  PickupStatus.CUSTOMER_CONFIRMED,
  PickupStatus.PAYMENT_PENDING,
  PickupStatus.SETTLED,
];
const CLOSING_CODE_MINUTES = 30;
const CLOSING_CODE_MAX_ATTEMPTS = 5;

@Injectable()
export class SettlementsService {
  private readonly logger = new Logger(SettlementsService.name);

  constructor(
    @InjectModel(Settlement.name)
    private readonly settlementModel: Model<SettlementDocument>,
    @InjectModel(DonationRecipient.name)
    private readonly donationRecipientModel: Model<DonationRecipientDocument>,
    @InjectModel(Invoice.name)
    private readonly invoiceModel: Model<InvoiceDocument>,
    @InjectModel(Pickup.name)
    private readonly pickupModel: Model<PickupDocument>,
    @InjectModel(OtpChallenge.name)
    private readonly otpModel: Model<OtpChallengeDocument>,
    @InjectModel(User.name)
    private readonly userModel: Model<UserDocument>,
    @InjectModel(EmployeeProfile.name)
    private readonly employeeProfileModel: Model<EmployeeProfileDocument>,
    private readonly stateMachine: PickupStateMachineService,
    private readonly sequenceService: SequenceService,
    private readonly transactionRunner: TransactionRunner,
    private readonly identityService: IdentityService,
    @Optional() private readonly outboxService?: OutboxService,
    @Optional() private readonly dailyStatsService?: DailyStatsService,
    @Optional() @InjectModel(CustomerProfile.name) private readonly customerProfileModel?: Model<CustomerProfileDocument>,
    @Optional() @InjectModel(PickupInventoryReceipt.name) private readonly pickupInventoryReceiptModel?: Model<PickupInventoryReceiptDocument>,
    @Optional() private readonly financialPosting?: FinancialPostingService,
    @Optional() @InjectModel(PickupEvent.name) private readonly pickupEventModel?: Model<PickupEventDocument>,
    @Optional() private readonly fundAuthorization?: FundAuthorizationService,
    @Optional() private readonly paymentAuthorization?: PaymentAuthorizationService,
    @Optional() @Inject(SMS_SERVICE) private readonly smsService?: ISmsService,
    @Optional() private readonly physicalCash?: PhysicalCashService,
    @Optional() private readonly payoutRecovery?: PayoutRecoveryService,
    @Optional() private readonly paymentComm?: PaymentCommunicationService,
    @Optional() private readonly financialSecurity?: FinancialSecurityService,
  ) {}

  /** Keep the locked product amounts, settlement and invoice in agreement across KG and piece items. */
  private assertPickupValuation(pickup: PickupDocument): void {
    if (!pickup.items?.length) return; // Older pickup records may not have itemized measurements.
    let itemTotal = 0;
    const purchaseEvidenceIds = new Set<string>();
    for (const item of pickup.items) {
      if (!Number.isSafeInteger(item.amount) || item.amount < 0) throw new BadRequestException('Pickup item amount is invalid.');
      // New server-owned purchase lines must cross the photo-evidence finalization boundary before
      // any settlement or completion path can create financial side effects. Legacy item snapshots
      // without lineItemId remain readable and are not retroactively assigned fabricated evidence.
      if (item.lineItemId) {
        const evidence = item.purchaseEvidence || [];
        const evidenceIds = evidence.map((entry) => entry.evidenceId).filter((id): id is string => Boolean(id));
        if (!evidence.length || evidenceIds.length !== evidence.length || new Set(evidenceIds).size !== evidenceIds.length ||
          evidence.some((entry) => entry.verificationStatus !== 'FINALIZED' || !entry.uploadedBy ||
            !(entry.uploadedAt instanceof Date) || !(entry.verifiedAt instanceof Date) || !(entry.finalizedAt instanceof Date) ||
            entry.uploadedAt > entry.verifiedAt || entry.verifiedAt > entry.finalizedAt)) {
          throw new BadRequestException('Every finalized purchase line must include server-verified, finalized photo evidence before settlement.');
        }
        if (evidenceIds.some((id) => purchaseEvidenceIds.has(id))) {
          throw new BadRequestException('A photo evidence record cannot be reused across finalized purchase lines.');
        }
        evidenceIds.forEach((id) => purchaseEvidenceIds.add(id));
      }
      if (item.unit === 'PIECE' && (!Number.isSafeInteger(item.pieceCount) || item.pieceCount! < 1 ||
        item.netWeightGrams !== 0 || !Number.isSafeInteger(item.appliedUnitRatePaise) ||
        item.amount !== item.pieceCount! * item.appliedUnitRatePaise!)) {
        throw new BadRequestException('Piece quantity or product amount does not match the saved valuation.');
      }
      if ((item.unit ?? 'KG') === 'KG') {
        const ratePaise = item.appliedUnitRatePaise ?? item.ratePerKgSnapshot;
        if (!Number.isSafeInteger(item.netWeightGrams) || item.netWeightGrams <= 0 ||
          !Number.isSafeInteger(ratePaise) || ratePaise <= 0 ||
          item.amount !== Math.round(item.netWeightGrams * ratePaise / 1000)) {
          throw new BadRequestException('Kilogram quantity or product amount does not match the saved valuation.');
        }
      }
      itemTotal += item.amount;
    }
    if (!Number.isSafeInteger(itemTotal) || itemTotal !== pickup.totals.totalAmount) {
      throw new BadRequestException('Product amounts do not match the pickup settlement total.');
    }
  }

  /**
   * Records the payment and moves the pickup CUSTOMER_CONFIRMED / PAYMENT_PENDING -> SETTLED. Shared by the
   * explicit settlement call and by completion with the customer's code. Pass `session` to make it part
   * of a surrounding transaction.
   */
  private async applySettlement(
    pickup: PickupDocument,
    employee: EmployeeProfileDocument,
    employeeUserId: string,
    input: { type: SettlementType; idempotencyKey: string; upiReference?: string; donationRecipientId?: string; cashHandoverId?: string | null; customerAcknowledgedAt?: Date | null; automatedPayout?: boolean },
    session?: any,
  ): Promise<SettlementDocument> {
    this.assertPickupValuation(pickup);
    if (process.env.ENABLE_EMPLOYEE_ONLINE_AUTHORIZATION === 'true') {
      if (!session || !this.fundAuthorization) throw new ServiceUnavailableException('Online authorization check requires a transaction.');
      if (input.type === SettlementType.BANK_TRANSFER) await this.fundAuthorization.assertReadyForSettlement(pickup, session);
      else if (pickup.settlementPreference === 'UPI' && !input.automatedPayout) await this.fundAuthorization.releaseForPickup(pickup, employeeUserId, 'Pickup settled by customer-confirmed manual payment', session, 'EMPLOYEE');
    }
    // Validate donation recipient if donating
    if (input.type === SettlementType.DONATE) {
      if (!input.donationRecipientId) {
        throw new BadRequestException('donationRecipientId is required when settlement type is DONATE');
      }
      const recipient = await this.donationRecipientModel.findById(input.donationRecipientId).session(session || null);
      if (!recipient || !recipient.isActive) {
        throw new NotFoundException('Selected donation recipient not found or inactive');
      }
    }

    const settlementAmount = pickup.totals.totalAmount; // integer paise calculated by server
    if ((input.type === SettlementType.CASH || input.type === SettlementType.DONATE || (input.type === SettlementType.UPI && !input.automatedPayout)) && !input.customerAcknowledgedAt) {
      throw new ConflictException('Customer acknowledgement is required for this settlement method.');
    }
    const p7Cash = input.type === SettlementType.CASH
      && (this.physicalCash?.isCustodyEnabled() === true || !!input.cashHandoverId);
    if (input.type === SettlementType.CASH && (process.env.ENABLE_PHYSICAL_CASH_CUSTODY === 'true' || input.cashHandoverId) && !this.physicalCash) {
      throw new ServiceUnavailableException('Physical cash settlement enforcement is unavailable.');
    }
    const doc = {
      pickupId: pickup._id.toString(),
      type: input.type,
      amount: settlementAmount,
      status: SettlementStatus.COMPLETED,
      payoutStatus: input.type === SettlementType.CASH ? (p7Cash ? PayoutStatus.PENDING_CONFIRMATION : PayoutStatus.CONFIRMED) : input.type === SettlementType.UPI ? (input.automatedPayout ? PayoutStatus.PENDING_CONFIRMATION : PayoutStatus.CONFIRMED) : input.type === SettlementType.BANK_TRANSFER ? PayoutStatus.PENDING_CONFIRMATION : PayoutStatus.NOT_APPLICABLE,
      payoutConfirmedAt: (input.type === SettlementType.CASH && !p7Cash) || (input.type === SettlementType.UPI && !input.automatedPayout) ? new Date() : null,
      payoutConfirmedById: (input.type === SettlementType.CASH && !p7Cash) || (input.type === SettlementType.UPI && !input.automatedPayout) ? employeeUserId : null,
      customerAcknowledgedAt: input.customerAcknowledgedAt || null,
      confirmationBasis: input.type === SettlementType.CASH ? 'CUSTOMER_ACKNOWLEDGED_CASH_AT_OTP' : input.type === SettlementType.UPI && !input.automatedPayout ? 'CUSTOMER_ACKNOWLEDGED_MANUAL_UPI_AT_OTP' : input.type === SettlementType.DONATE ? 'CUSTOMER_AUTHORIZED_DONATION_AT_OTP' : null,
      upiReference: input.upiReference || null,
      idempotencyKey: input.idempotencyKey,
      donationRecipientId: input.donationRecipientId || null,
      receiptNumber: input.type === SettlementType.DONATE ? `DON-${Date.now()}` : null,
      settledAt: new Date(),
    };
    const settlement = session
      ? (await this.settlementModel.create([doc], { session, ordered: true }))[0]
      : await this.settlementModel.create(doc);

    if (!session) throw new ConflictException('Financially linked pickup settlement requires the existing transaction session.');
    const originalDivisionId = String(pickup.divisionId || '');
    const divisionId = originalDivisionId && this.financialPosting
      ? await this.financialPosting.resolveFinancialLocationId(originalDivisionId, session)
      : originalDivisionId;
    // Legacy pickups without a persisted Service Location remain operable, but are not posted
    // into a guessed/global ledger account. New location-owned pickups are posted below.
    if (divisionId && !this.financialPosting) {
      this.logger.error(`Pickup financial posting is unavailable for Service Location ${divisionId}.`);
      throw new ServiceUnavailableException('Pickup completion is temporarily unavailable. Please ask an administrator to check the payout setup.');
    }
    if (divisionId && this.financialPosting) {
    const acquisition = await this.financialPosting.accountId('PICKUP_ACQUISITION_EXPENSE', divisionId, session);
    const pickupPayables = await this.financialPosting.accountId('PICKUP_PAYABLES', divisionId, session);
    await this.financialPosting.post({ currency: 'INR', sourceType: 'PICKUP_SETTLEMENT', sourceId: String(settlement!._id), postingType: 'PICKUP_ACQUISITION', idempotencyKey: `pickup:${String(pickup._id)}:acquisition`, divisionId, actorId: employeeUserId, actorRole: 'EMPLOYEE', effectiveAt: settlement!.settledAt, lines: [
      { accountId: acquisition, debitPaise: settlementAmount, creditPaise: 0, serviceLocationId: divisionId, memo: `Doorstep acquisition ${pickup.pickupCode}` },
      { accountId: pickupPayables, debitPaise: 0, creditPaise: settlementAmount, serviceLocationId: divisionId, memo: `Pickup payable ${pickup.pickupCode}` },
    ] }, session);
    if (divisionId && this.financialPosting && input.type === SettlementType.CASH && !p7Cash) {
      const cash = await this.financialPosting.accountId('CASH', divisionId, session);
      await this.financialPosting.post({ currency: 'INR', sourceType: 'PICKUP_SETTLEMENT', sourceId: String(settlement!._id), postingType: 'PICKUP_CASH_PAYOUT', idempotencyKey: `pickup:${String(pickup._id)}:cash-payout`, divisionId, actorId: employeeUserId, actorRole: 'EMPLOYEE', effectiveAt: settlement!.settledAt, lines: [
        { accountId: pickupPayables, debitPaise: settlementAmount, creditPaise: 0, serviceLocationId: divisionId, memo: `Pickup payout ${pickup.pickupCode}` },
        { accountId: cash, debitPaise: 0, creditPaise: settlementAmount, serviceLocationId: divisionId, memo: `Cash paid ${pickup.pickupCode}` },
      ] }, session);
    }
    if (divisionId && this.financialPosting && ((input.type === SettlementType.UPI && !input.automatedPayout) || input.type === SettlementType.DONATE)) {
      const destination = await this.financialPosting.accountId(input.type === SettlementType.UPI ? 'UPI_CLEARING' : 'DONATION_PAYABLES', divisionId, session);
      await this.financialPosting.post({ currency: 'INR', sourceType: 'PICKUP_SETTLEMENT', sourceId: String(settlement!._id),
        postingType: input.type === SettlementType.UPI ? 'PICKUP_MANUAL_UPI_PAYOUT' : 'PICKUP_DONATION_OBLIGATION',
        idempotencyKey: `pickup:${String(pickup._id)}:${input.type === SettlementType.UPI ? 'manual-upi-payout' : 'donation-obligation'}`,
        divisionId, actorId: employeeUserId, actorRole: 'EMPLOYEE', effectiveAt: settlement!.settledAt, lines: [
          { accountId: pickupPayables, debitPaise: settlementAmount, creditPaise: 0, serviceLocationId: divisionId, memo: `Pickup payable discharged ${pickup.pickupCode}` },
          { accountId: destination, debitPaise: 0, creditPaise: settlementAmount, serviceLocationId: divisionId,
            memo: input.type === SettlementType.UPI ? `Customer-confirmed manual UPI ${pickup.pickupCode}` : `Donation obligation ${pickup.pickupCode}` },
        ] }, session);
    } }

    // CUSTOMER_CONFIRMED -> SETTLED
    await this.stateMachine.transition({
      pickup,
      toStatus: PickupStatus.SETTLED,
      actor: { userId: employeeUserId, role: UserRole.EMPLOYEE, name: employee.fullName },
      payload: {
        employeeProfileId: employee._id.toString(),
        settlementType: input.type,
        amount: settlementAmount,
        payoutStatus: doc.payoutStatus,
      },
      session,
    });
    return settlement;
  }

  /** Read-only employee preflight; detailed missing account codes are reserved for Finance diagnostics. */
  async getPickupCompletionReadiness(
    pickupId: string,
    employeeUserId: string,
    paymentType: SettlementType.CASH | SettlementType.UPI | SettlementType.DONATE,
  ): Promise<{ ready: boolean; message?: string; requiredAmountPaise?: number; availableAmountPaise?: number; shortfallPaise?: number; cashReservationStatus?: string }> {
    const employee = await this.employeeProfileModel.findOne({ userId: employeeUserId }).select('_id').lean().exec();
    if (!employee) throw new NotFoundException('Employee profile not found.');
    const pickup = await this.pickupModel.findById(pickupId).lean().exec();
    if (!pickup) throw new NotFoundException('Pickup not found.');
    if (String(pickup.assignment?.employeeProfileId || '') !== String(employee._id)) {
      throw new ForbiddenException('You can only check completion readiness for a pickup assigned to you.');
    }
    if (!COMPLETABLE_STATUSES.includes(pickup.status)) {
      throw new BadRequestException('The pickup is not ready for completion.');
    }
    const bookedMethod = pickup.settlementPreference || SettlementType.CASH;
    if (String(paymentType) !== String(bookedMethod)) {
      return { ready: false, message: 'The customer payment method changed. Refresh this pickup before continuing.' };
    }
    const automatedUpi = String(bookedMethod) === SettlementType.UPI && !pickup.customerUpiId && this.paymentAuthorization?.enabled();
    if (String(bookedMethod) === SettlementType.UPI && !automatedUpi && !/^[a-zA-Z0-9._-]{2,64}@[a-zA-Z0-9]{2,64}$/.test(pickup.customerUpiId || '')) {
      return { ready: false, message: 'The customer UPI ID is missing or invalid. Ask the customer to update it before payment.' };
    }
    const existingSettlement = await this.settlementModel.findOne({ pickupId: String(pickup._id) }).lean().exec();
    if (this.paymentAuthorization?.enabled() && paymentType === SettlementType.CASH) {
      if (existingSettlement) return { ready: false, message: 'An earlier settlement requires administrator review before this authorization can continue.' };
      const current = await this.paymentAuthorization.view(pickupId, employeeUserId, 'EMPLOYEE');
      const authorization = current.authorization;
      if (!authorization || authorization.status !== 'CHALLENGED'
        || paymentType !== (authorization.method === 'CASH' ? SettlementType.CASH : SettlementType.UPI)) {
        return { ready: false, message: 'The customer must review the current transaction and request a new completion code.' };
      }
    }
    const existingCashHandover = paymentType === SettlementType.CASH && this.physicalCash
      ? await this.physicalCash.hasPickupCashHandover(String(pickup._id)) : false;
    if (paymentType === SettlementType.CASH && (process.env.ENABLE_PHYSICAL_CASH_CUSTODY === 'true' || existingCashHandover)) {
      if (!this.physicalCash) return { ready: false, message: 'Physical cash eligibility is unavailable.' };
      const eligibility = await this.physicalCash.getPickupCashEligibility({ userId: employeeUserId, roles: [UserRole.EMPLOYEE] }, pickupId);
      if (eligibility.eligible === false) return { ready: false,
        message: eligibility.shortfallPaise ? 'Employee cash is insufficient. The validated pickup amount remains pending.'
          : existingCashHandover ? 'An earlier physical cash handover requires recovery or administrator review.' : 'Physical cash is not eligible for this pickup.',
        requiredAmountPaise: eligibility.requiredAmountPaise as number | undefined,
        availableAmountPaise: eligibility.availableAmountPaise as number | undefined,
        shortfallPaise: eligibility.shortfallPaise as number | undefined,
        cashReservationStatus: eligibility.status as string | undefined };
      return { ready: true, requiredAmountPaise: eligibility.requiredAmountPaise as number | undefined,
        availableAmountPaise: eligibility.availableAmountPaise as number | undefined, shortfallPaise: 0,
        cashReservationStatus: eligibility.status as string | undefined };
    }
    if (existingSettlement || !pickup.divisionId) return { ready: true };
    if (!this.financialPosting) {
      this.logger.error(`Pickup financial posting is unavailable for Service Location ${String(pickup.divisionId)}.`);
      return { ready: false, message: 'Pickup completion is temporarily unavailable. Please ask an administrator to check the payout setup.' };
    }
    const readiness = await this.financialPosting.pickupCompletionAccountReadiness(String(pickup.divisionId), paymentType);
    return readiness.ready
      ? { ready: true }
      : { ready: false, message: 'Pickup completion is temporarily unavailable. Please ask an administrator to check the payout setup.' };
  }

  async getPickupPaymentStatus(pickupId: string, user: CurrentUserPayload, role: UserRole.CUSTOMER | UserRole.EMPLOYEE) {
    const pickup = await this.pickupModel.findById(pickupId).lean().exec();
    if (!pickup) throw new NotFoundException('Pickup not found.');
    if (role === UserRole.CUSTOMER) {
      if (String(pickup.customerId) !== user.userId) throw new ForbiddenException('You can only view your own pickup payment status.');
    } else {
      const employee = await this.employeeProfileModel.findOne({ userId: user.userId }).select('_id').lean().exec();
      if (!employee || String(pickup.assignment?.employeeProfileId || '') !== String(employee._id)) throw new ForbiddenException('You can only view payouts for pickups assigned to you.');
    }
    const settlement = await this.settlementModel.findOne({ pickupId: String(pickup._id) }).lean().exec();
    if (!settlement) return { pickupId: String(pickup._id), pickupStatus: pickup.status, settlementRecordStatus: 'NOT_RECORDED', paymentStatus: 'NOT_RECORDED', payoutStatus: 'NOT_RECORDED', amountPaise: pickup.totals?.totalAmount ?? null, method: null, reference: null, history: [] };
    // Old UPI records predate verified payout state. Never reinterpret their business COMPLETED
    // status as proof that the electronic transfer cleared.
    const payoutStatus = effectivePayoutStatus(settlement);
    const events = this.pickupEventModel ? await this.pickupEventModel.find({ pickupId: String(pickup._id), eventType: { $in: ['STATUS_SETTLED', 'STATUS_COMPLETED'] } }).sort({ occurredAt: 1 }).lean().exec() : [];
    let truthfulRecovery: Awaited<ReturnType<PayoutRecoveryService['getCustomerTruthfulPaymentStatus']>> | null = null;
    if (
      this.payoutRecovery &&
      ((settlement.type === SettlementType.UPI && settlement.confirmationBasis !== 'CUSTOMER_ACKNOWLEDGED_MANUAL_UPI_AT_OTP') || settlement.type === SettlementType.BANK_TRANSFER)
    ) {
      try {
        truthfulRecovery = await this.payoutRecovery.getCustomerTruthfulPaymentStatus(
          String(pickup.customerId),
          String(pickup._id),
        );
      } catch (error) {
        if (!(error instanceof NotFoundException)) throw error;
      }
    }
    const confirmedReversalPaise = truthfulRecovery?.confirmedReversalPaise ?? 0;
    const isSuccessful = truthfulRecovery
      ? truthfulRecovery.paymentStatus === 'SUCCESSFUL'
      : payoutStatus === PayoutStatus.CONFIRMED;
    const effectivePaidPaise = isSuccessful
      ? Math.max(0, settlement.amount - confirmedReversalPaise)
      : truthfulRecovery?.paymentStatus === 'PARTIALLY_REVERSED'
        ? Math.max(0, settlement.amount - confirmedReversalPaise)
        : 0;
    const outstandingObligationPaise = Math.max(0, settlement.amount - effectivePaidPaise);
    const canContinueJourney = settlement.status === SettlementStatus.COMPLETED
      && (settlement.type === SettlementType.DONATE || isSuccessful);
    const continuationBlockReason = canContinueJourney
      ? null
      : truthfulRecovery?.paymentStatus === 'UNDER_INVESTIGATION'
        ? 'Payment outcome is under verification; journey continuation is held.'
        : truthfulRecovery?.paymentStatus === 'UNSUCCESSFUL'
          ? 'Online payment was unsuccessful and requires recovery review.'
          : settlement.type === SettlementType.CASH
            ? 'Awaiting cash payment confirmation.'
            : 'Awaiting authoritative online payment confirmation.';
    return {
      pickupId: String(pickup._id),
      settlementId: String(settlement._id),
      pickupStatus: pickup.status,
      settlementRecordStatus: settlement.status,
      paymentStatus: settlement.status,
      payoutStatus,
      ...(truthfulRecovery
        ? {
            truthfulPaymentStatus: truthfulRecovery.paymentStatus,
            maskedDestination: truthfulRecovery.maskedDestination,
            confirmedReversalPaise: truthfulRecovery.confirmedReversalPaise,
            pendingInternalFinalization: truthfulRecovery.pendingInternalFinalization,
          }
        : {}),
      effectivePaidPaise,
      outstandingObligationPaise,
      canContinueJourney,
      continuationBlockReason,
      amountPaise: settlement.amount,
      method: settlement.type,
      reference: payoutStatus === PayoutStatus.CONFIRMED ? settlement.upiReference || settlement.receiptNumber || null : null,
      settledAt: settlement.settledAt,
      payoutConfirmedAt: settlement.payoutConfirmedAt || null,
      payoutFailureReason: settlement.payoutFailureReason || null,
      confirmationBasis: settlement.confirmationBasis || null,
      history: events.map((event) => ({ eventType: event.eventType, occurredAt: event.occurredAt, actor: event.actor, payoutStatus: event.payload?.payoutStatus, amountPaise: event.payload?.amount })),
    };
  }

  async getAdminSettlementDetails(id: string, pickupScope: Record<string, unknown>) {
    const settlement = await this.settlementModel.findById(id).lean().exec();
    if (!settlement) throw new NotFoundException('Settlement not found.');
    const pickup = await this.pickupModel.findOne({ _id: settlement.pickupId, ...pickupScope }).lean().exec();
    if (!pickup) throw new NotFoundException('Settlement not found in this Service Location.');
    const history = this.pickupEventModel ? await this.pickupEventModel.find({ pickupId: String(pickup._id), eventType: { $in: ['STATUS_SETTLED', 'STATUS_COMPLETED'] } }).sort({ occurredAt: 1 }).lean().exec() : [];
    return { settlement, pickup: { _id: pickup._id, pickupCode: pickup.pickupCode, customerId: pickup.customerId, divisionId: pickup.divisionId }, history };
  }

  /**
   * Flow Step 9: Settlement Recording.
   * Employee records the payment (Cash/UPI/Donate).
   * Guard: Payment is blocked until the customer has approved (status must be CUSTOMER_CONFIRMED).
   * The Gate 3 closing code is NOT texted: the customer reads it from their own app (getClosingCode).
   */
  async recordSettlement(
    pickupId: string,
    employeeUserId: string,
    dto: RecordSettlementDto,
  ): Promise<{ settlement: SettlementDocument; message: string }> {
    if (dto.type === SettlementType.CASH && process.env.ENABLE_PHYSICAL_CASH_CUSTODY === 'true') {
      throw new ConflictException('Cash payment must use the P7.3 physical handover and customer acknowledgment workflow.');
    }
    if (process.env.ENABLE_TRANSACTION_AUTHORIZATION === 'true') {
      throw new ConflictException('This pickup requires customer transaction authorization through the completion code.');
    }
    if (dto.type === SettlementType.BANK_TRANSFER) throw new ConflictException('Bank transfer requires the gated transaction authorization workflow.');
    const employee = await this.employeeProfileModel.findOne({ userId: employeeUserId });
    if (!employee) {
      throw new NotFoundException('Employee profile not found');
    }

    const pickup = await this.pickupModel.findById(pickupId);
    if (!pickup) {
      throw new NotFoundException('Pickup not found');
    }

    if (!pickup.assignment?.employeeProfileId || String(pickup.assignment.employeeProfileId) !== String(employee._id)) {
      throw new ForbiddenException('Access denied');
    }
    const hasIssuedCashHandover = dto.type === SettlementType.CASH && this.physicalCash
      ? await this.physicalCash.hasPickupCashHandover(String(pickup._id)) : false;
    if (hasIssuedCashHandover) {
      throw new ConflictException('This pickup has an issued P7.3 cash handover and must finish through customer acknowledgment.');
    }

    // Guard: Payment is strictly blocked until the customer has approved
    if (pickup.status !== PickupStatus.CUSTOMER_CONFIRMED && pickup.status !== PickupStatus.PAYMENT_PENDING) {
      throw new BadRequestException(
        `Settlement is blocked. Pickup must be in CUSTOMER_CONFIRMED status, but is currently ${pickup.status}. Customer must approve the summary first.`,
      );
    }

    // Idempotency check: if settlement already recorded with this key, return it
    const existing = await this.settlementModel.findOne({ idempotencyKey: dto.idempotencyKey });
    if (existing) {
      if (String(existing.pickupId) !== String(pickup._id)) throw new ForbiddenException('Access denied');
      return { settlement: existing, message: 'Settlement already recorded (idempotent)' };
    }

    const settlement = await this.transactionRunner.runInTransaction(async (session) => {
      if (!session) throw new Error('Transaction session required');
      const current = process.env.ENABLE_EMPLOYEE_ONLINE_AUTHORIZATION === 'true' || hasIssuedCashHandover
        ? await this.pickupModel.findById(pickupId).session(session) : pickup;
      if (!current || String(current.assignment?.employeeProfileId) !== String(employee._id)
        || ![PickupStatus.CUSTOMER_CONFIRMED, PickupStatus.PAYMENT_PENDING].includes(current.status)) {
        throw new ConflictException('Pickup assignment or status changed. Refresh before recording settlement.');
      }
      if (dto.type === SettlementType.CASH && this.physicalCash && await this.physicalCash.hasPickupCashHandover(String(current._id), session)) {
        throw new ConflictException('This pickup has an issued P7.3 cash handover and must finish through customer acknowledgment.');
      }
      const result = await this.applySettlement(current, employee, employeeUserId, dto, session);
      if (this.outboxService) {
        await this.outboxService.createEvent('settlement.completed', {
          pickupId: pickup._id.toString(),
          pickupCode: pickup.pickupCode,
          customerId: pickup.customerId,
          amount: pickup.totals.totalAmount,
          type: dto.type,
          payoutStatus: result.payoutStatus,
          paymentReference: result.upiReference || null,
        }, session);
      }
      return result;
    });

    return {
      settlement,
      message: 'Payment recorded. Ask the customer for the code shown in their app to complete the pickup.',
    };
  }

  /**
   * The completion code for a pickup, for the CUSTOMER to read out to the picker (shown in the app, like
   * the pickup QR, instead of an SMS). Available once the customer has approved the final amount.
   *
   * The same code is returned until it is used, expires or runs out of attempts; then a new one is issued.
   * `refresh` retires the current code and issues a new one on demand.
   */
  async getClosingCode(
    pickupId: string,
    customerId: string,
    opts: { refresh?: boolean; customerAcknowledged?: boolean } = {},
  ): Promise<{ code?: string; expiresAt: Date; pickupCode: string; delivery?: 'SMS'; authorization?: {
    id: string; purpose: string; amountPaise: number; method: string; maskedDestination: string | null; cashHandoverId?: string | null;
  } }> {
    if (process.env.ENABLE_TRANSACTION_AUTHORIZATION === 'true' && !this.paymentAuthorization) {
      throw new ServiceUnavailableException('Transaction authorization service is unavailable.');
    }
    const pickup = await this.pickupModel.findOne({ _id: pickupId, customerId });
    if (!pickup) {
      throw new NotFoundException('Pickup not found');
    }
    if (!CLOSING_CODE_STATUSES.includes(pickup.status)) {
      throw new BadRequestException(
        'Your code appears with the weighing summary and stays until the pickup is completed.',
      );
    }
    if (opts.customerAcknowledged !== true) throw new BadRequestException('Review and acknowledge the final summary before requesting a completion code.');
    const selectedMethod = pickup.settlementPreference || 'CASH';
    const automatedUpi = selectedMethod === 'UPI' && !pickup.customerUpiId && this.paymentAuthorization?.enabled();
    if (String(selectedMethod) === SettlementType.UPI && !automatedUpi && !/^[a-zA-Z0-9._-]{2,64}@[a-zA-Z0-9]{2,64}$/.test(pickup.customerUpiId || '')) {
      throw new BadRequestException('A valid customer UPI ID is required before issuing a UPI completion code.');
    }
    if (selectedMethod === 'UPI' && !pickup.customerUpiId && !automatedUpi) throw new BadRequestException('A UPI ID is required for manual UPI payment.');
    if (selectedMethod === 'DONATE') {
      if (!pickup.donationRecipientId || !await this.donationRecipientModel.exists({ _id: pickup.donationRecipientId, isActive: true })) {
        throw new BadRequestException('Select an active donation recipient before requesting a completion code.');
      }
    }

    const customer = await this.userModel.findById(customerId);
    if (!customer) {
      throw new NotFoundException('Customer user record not found');
    }

    if (this.paymentAuthorization?.enabled() && (selectedMethod !== 'UPI' && selectedMethod !== 'DONATE' || automatedUpi)) {
      // P5 never returns a raw authorization OTP through the Customer API. The
      // legacy in-app code flow remains available only while this gate is off.
      if (process.env.SMS_PROVIDER !== 'fast2sms' || (process.env.FAST2SMS_CHANNEL || 'sms').toLowerCase() !== 'sms'
        || !process.env.FAST2SMS_API_KEY || !this.smsService) {
        throw new ServiceUnavailableException('Secure SMS delivery is required for transaction authorization.');
      }
      const existingSettlement = await this.settlementModel.findOne({ pickupId: String(pickup._id) });
      if (existingSettlement) throw new ConflictException('This pickup has an earlier settlement. An administrator must review it before issuing a new transaction authorization.');
      const issued = await this.transactionRunner.runInTransaction(async (session) => {
        const current = await this.pickupModel.findById(pickup._id).session(session).exec();
        if (!current) throw new NotFoundException('Pickup not found');
        const now = new Date();
        const authorization = await this.paymentAuthorization!.prepare(current, customerId,
          new Date(now.getTime() + CLOSING_CODE_MINUTES * 60 * 1000), session);
        const scope = { mobile: customer.mobile, purpose: OtpPurpose.PICKUP_COMPLETION,
          pickupId: String(current._id), summaryHash: current.confirmation?.summaryHash ?? null,
          amountPaise: current.totals.totalAmount, settlementMethod: current.settlementPreference || 'CASH' };
        const active = await this.otpModel.findOne({ ...scope, transactionAuthorizationId: String(authorization._id),
          customerAcknowledgedAt: { $ne: null }, consumedAt: null, expiresAt: { $gt: now } }).sort({ createdAt: -1 }).session(session);
        if (active?.codeEnc && !opts.refresh && active.attempts < active.maxAttempts) return {
          // Re-send the same unexpired code after a lost/failed SMS response. This value
          // stays inside the service and is never returned by the customer API.
          codeToDeliver: CryptoUtil.decryptAes256(active.codeEnc), challengeId: String(active._id), expiresAt: active.expiresAt, pickupCode: current.pickupCode,
          authorization: { id: String(authorization._id), purpose: authorization.purpose, amountPaise: authorization.amountPaise,
            method: authorization.method, maskedDestination: authorization.maskedDestination || null, cashHandoverId: authorization.cashHandoverId || null },
        };
        await this.otpModel.updateMany({ pickupId: String(current._id), purpose: OtpPurpose.PICKUP_COMPLETION, consumedAt: null },
          { $set: { consumedAt: now } }, { session });
        if (opts.refresh && active?.resendCooldownUntil && active.resendCooldownUntil > now) {
          throw new ConflictException('Please wait before requesting a new transaction completion code.');
        }
        const recentIssuedCount = await this.otpModel
          .countDocuments({ pickupId: String(current._id), purpose: OtpPurpose.PICKUP_COMPLETION })
          .session(session)
          .exec();
        const maxResends = Number(process.env.CLOSING_OTP_MAX_RESENDS || 5);
        if (recentIssuedCount >= maxResends) {
          throw new ConflictException('Maximum transaction completion code resend limit reached for this pickup.');
        }
        const code = CryptoUtil.generateOtp(6);
        const [issued] = await this.otpModel.create([{
          ...scope, customerAcknowledgedAt: now, transactionAuthorizationId: String(authorization._id), codeHash: CryptoUtil.hashSha256(code, customer.mobile),
          codeEnc: CryptoUtil.encryptAes256(code), channel: 'SMS', attempts: 0, maxAttempts: CLOSING_CODE_MAX_ATTEMPTS,
          expiresAt: authorization.expiresAt, resendCooldownUntil: new Date(now.getTime() + 30_000),
        }], { session, ordered: true });
        await this.paymentAuthorization!.challengeIssued(authorization, customerId, session, String(issued._id));
        return { codeToDeliver: code, challengeId: String(issued!._id), expiresAt: authorization.expiresAt, pickupCode: current.pickupCode,
          authorization: { id: String(authorization._id), purpose: authorization.purpose, amountPaise: authorization.amountPaise,
            method: authorization.method, maskedDestination: authorization.maskedDestination || null, cashHandoverId: authorization.cashHandoverId || null } };
      });
      if (issued.codeToDeliver) {
        const commPurpose = issued.authorization.cashHandoverId
          ? 'CASH_RECEIPT_ACKNOWLEDGMENT_OTP'
          : 'ONLINE_TRANSACTION_AUTHORIZATION_OTP';
        const commEnv = process.env.NODE_ENV === 'production' ? 'PRODUCTION' : 'SANDBOX';
        let validatedTemplate: { templateId: string; externalTemplateRef?: string | null } | null = null;
        if (
          this.paymentComm &&
          (process.env.PAYOUT_COMMUNICATION_ENFORCED === 'true' ||
            process.env.NODE_ENV === 'production' ||
            (await this.paymentComm.hasTemplatesForEnvironment(commPurpose, 'SMS', commEnv)))
        ) {
          validatedTemplate = await this.paymentComm.validateTemplateForDelivery({
            purpose: commPurpose,
            channel: 'SMS',
            providerId: 'FAST2SMS',
            environment: commEnv,
            variables: {
              amount: (issued.authorization.amountPaise / 100).toFixed(2),
              pickupReference: issued.pickupCode,
            },
          });
          await this.paymentComm.enqueuePaymentNotification({
            domainEventId: `otp-challenge:${issued.challengeId}`,
            purpose: commPurpose,
            recipientUserId: customerId,
            recipientRole: 'CUSTOMER',
            channel: 'SMS',
            maskedDestination: issued.authorization.maskedDestination,
            pickupId: String(pickup._id),
            divisionId: pickup.divisionId ? String(pickup.divisionId) : null,
            providerId: 'FAST2SMS',
            environment: commEnv,
            variables: {
              amount: (issued.authorization.amountPaise / 100).toFixed(2),
              pickupReference: issued.pickupCode,
            },
            safeSummaryText: `Transaction verification code requested for pickup ${issued.pickupCode}.`,
            expiresAt: issued.expiresAt,
          });
        }
        const deliveryPurpose = issued.authorization.cashHandoverId
          ? 'PICKUP_CASH_RECEIPT_ACKNOWLEDGMENT' : 'PICKUP_TRANSACTION_AUTHORIZATION';
        const accepted = await this.smsService.sendOtp(customer.mobile, issued.codeToDeliver, deliveryPurpose, {
          communicationPurpose: commPurpose,
          templateId: validatedTemplate?.templateId,
          externalTemplateRef: validatedTemplate?.externalTemplateRef ?? null,
          authorizationId: issued.authorization.id,
          expiresAt: issued.expiresAt,
          variables: {
            amount: (issued.authorization.amountPaise / 100).toFixed(2),
            pickupReference: issued.pickupCode,
          },
        });
        if (!accepted) throw new ServiceUnavailableException('The completion code could not be sent. Please request a new code.');
        if (issued.authorization.cashHandoverId) {
          if (!this.physicalCash) throw new ServiceUnavailableException('Physical cash acknowledgment service is unavailable.');
          await this.physicalCash.confirmCashAcknowledgmentDelivery(issued.authorization.cashHandoverId, issued.challengeId);
        }
      }
      return { expiresAt: issued.expiresAt, pickupCode: issued.pickupCode, delivery: 'SMS', authorization: issued.authorization };
    }

    if (this.paymentAuthorization?.enabled() && ((selectedMethod === 'UPI' && !automatedUpi) || selectedMethod === 'DONATE')) {
      if (process.env.SMS_PROVIDER !== 'fast2sms' || !process.env.FAST2SMS_API_KEY || !this.smsService) {
        throw new ServiceUnavailableException('Secure SMS delivery is required for pickup completion.');
      }
      const issued = await this.transactionRunner.runInTransaction(async (session) => {
        const current = await this.pickupModel.findById(pickup._id).session(session).exec();
        if (!current || current.settlementPreference !== selectedMethod || !CLOSING_CODE_STATUSES.includes(current.status)) {
          throw new ConflictException('Pickup or payment method changed. Review the current summary again.');
        }
        const now = new Date();
        const scope = { mobile: customer.mobile, purpose: OtpPurpose.PICKUP_COMPLETION, pickupId: String(current._id),
          summaryHash: current.confirmation?.summaryHash ?? null, amountPaise: current.totals.totalAmount,
          settlementMethod: selectedMethod, donationRecipientId: selectedMethod === 'DONATE' ? String(current.donationRecipientId) : null };
        const active = await this.otpModel.findOne({ ...scope, customerAcknowledgedAt: { $ne: null }, consumedAt: null, expiresAt: { $gt: now } }).sort({ createdAt: -1 }).session(session).exec();
        if (active?.codeEnc && !opts.refresh && active.attempts < active.maxAttempts) {
          return { code: CryptoUtil.decryptAes256(active.codeEnc), expiresAt: active.expiresAt, pickupCode: current.pickupCode };
        }
        if (opts.refresh && active?.resendCooldownUntil && active.resendCooldownUntil > now) {
          throw new ConflictException('Please wait before requesting a new completion code.');
        }
        await this.otpModel.updateMany({ pickupId: String(current._id), purpose: OtpPurpose.PICKUP_COMPLETION, consumedAt: null },
          { $set: { consumedAt: now } }, { session });
        const code = CryptoUtil.generateOtp(6);
        const expiresAt = new Date(now.getTime() + CLOSING_CODE_MINUTES * 60_000);
        await this.otpModel.create([{ ...scope, customerAcknowledgedAt: now, codeHash: CryptoUtil.hashSha256(code, customer.mobile),
          codeEnc: CryptoUtil.encryptAes256(code), channel: 'SMS', attempts: 0, maxAttempts: CLOSING_CODE_MAX_ATTEMPTS,
          expiresAt, resendCooldownUntil: new Date(now.getTime() + 30_000) }], { session, ordered: true });
        return { code, expiresAt, pickupCode: current.pickupCode };
      });
      const accepted = await this.smsService.sendOtp(customer.mobile, issued.code, 'PICKUP_TRANSACTION_AUTHORIZATION', {
        expiresAt: issued.expiresAt, variables: { amount: (pickup.totals.totalAmount / 100).toFixed(2), pickupReference: issued.pickupCode },
      });
      if (!accepted) throw new ServiceUnavailableException('The completion code could not be sent. Please request it again.');
      return { expiresAt: issued.expiresAt, pickupCode: issued.pickupCode, delivery: 'SMS' };
    }

    const now = new Date();
    const scope = {
      mobile: customer.mobile,
      purpose: OtpPurpose.PICKUP_COMPLETION,
      pickupId: pickup._id.toString(),
      // The code belongs to the summary on screen: new amounts mean a new code.
      summaryHash: pickup.confirmation?.summaryHash ?? null,
      amountPaise: pickup.totals.totalAmount,
      settlementMethod: selectedMethod,
      donationRecipientId: selectedMethod === 'DONATE' ? String(pickup.donationRecipientId) : null,
    };

    const active = await this.otpModel
      .findOne({ ...scope, consumedAt: null, expiresAt: { $gt: now } })
      .sort({ createdAt: -1 });
    if (active && active.codeEnc && !opts.refresh && active.attempts < active.maxAttempts) {
      return {
        code: CryptoUtil.decryptAes256(active.codeEnc),
        expiresAt: active.expiresAt,
        pickupCode: pickup.pickupCode,
      };
    }

    // Retire whatever is still open for this pickup, then issue a fresh code.
    await this.otpModel.updateMany({ pickupId: String(pickup._id), purpose: OtpPurpose.PICKUP_COMPLETION, consumedAt: null }, { $set: { consumedAt: now } });

    const code = CryptoUtil.generateOtp(6);
    const expiresAt = new Date(now.getTime() + CLOSING_CODE_MINUTES * 60 * 1000);
    await this.otpModel.create({
      ...scope,
      customerAcknowledgedAt: now,
      codeHash: CryptoUtil.hashSha256(code, customer.mobile),
      codeEnc: CryptoUtil.encryptAes256(code),
      channel: 'APP',
      attempts: 0,
      maxAttempts: CLOSING_CODE_MAX_ATTEMPTS,
      expiresAt,
      resendCooldownUntil: now,
    });
    return { code, expiresAt, pickupCode: pickup.pickupCode };
  }

  /** Customer asks for a brand-new code (the old one is retired). */
  async resendClosingOtp(pickupId: string, customerId: string, customerAcknowledged: boolean) {
    return this.getClosingCode(pickupId, customerId, { refresh: true, customerAcknowledged });
  }

  /**
   * Flow Steps 10 & 11: Gate 3 - Closing OTP Verification & Atomic Completion.
   * Executes in ONE atomic MongoDB transaction:
   * 1. Verifies OTP & marks consumed
   * 2. Transitions: SETTLED -> OTP_VERIFIED -> INVOICED -> COMPLETED
   * 3. Generates sequential invoiceNumber (INV-XXXXX) & creates invoice / donation receipt
   */
  async verifyClosingOtpAndComplete(
    pickupId: string,
    employeeUserId: string,
    dto: VerifyClosingOtpDto,
  ): Promise<{ pickup: PickupDocument; invoice: InvoiceDocument }> {
    if (process.env.ENABLE_TRANSACTION_AUTHORIZATION === 'true') {
      if (!this.paymentAuthorization) throw new ServiceUnavailableException('Transaction authorization service is unavailable.');
      if (dto.upiReference) throw new BadRequestException('Employee-entered online payment references cannot confirm a transfer.');
    }
    const employee = await this.employeeProfileModel.findOne({ userId: employeeUserId });
    if (!employee) {
      throw new NotFoundException('Employee profile not found');
    }

    const pickup = await this.pickupModel.findById(pickupId);
    if (!pickup) {
      throw new NotFoundException('Pickup not found');
    }

    if (!pickup.assignment?.employeeProfileId || String(pickup.assignment.employeeProfileId) !== String(employee._id)) {
      throw new ForbiddenException('Access denied');
    }

    // A lost response after commit must recover the authoritative persisted result,
    // not consume the customer code or attempt a second settlement.
    if (pickup.status === PickupStatus.COMPLETED) {
      const [invoice, settlement] = await Promise.all([
        this.invoiceModel.findOne({ pickupId: String(pickup._id) }).exec(),
        this.settlementModel.findOne({ pickupId: String(pickup._id) }).exec(),
      ]);
      if (!invoice || !settlement) throw new ConflictException('Completed pickup financial records are incomplete; administrator review is required.');
      if (settlement.type === SettlementType.UPI && dto.upiReference !== undefined) {
        const incomingRef = dto.upiReference.trim();
        if (incomingRef && settlement.upiReference && incomingRef !== settlement.upiReference) {
          throw new ConflictException('Conflicting UPI transaction reference cannot be applied after pickup completion.');
        }
      }
      return { pickup, invoice };
    }

    const authoritativeMethod = String(pickup.settlementPreference || dto.paymentType || SettlementType.CASH);
    let validatedUpiReference: string | undefined;
    const automatedUpi = authoritativeMethod === SettlementType.UPI && !pickup.customerUpiId && this.paymentAuthorization?.enabled();
    if (authoritativeMethod === SettlementType.UPI && !automatedUpi) {
      const trimmedRef = typeof dto.upiReference === 'string' ? dto.upiReference.trim() : '';
      if (!trimmedRef) {
        throw new BadRequestException('A valid UPI transaction reference is required for UPI pickup completion.');
      }
      if (!/^[A-Za-z0-9._-]{8,64}$/.test(trimmedRef)) {
        throw new BadRequestException('UPI transaction reference must be 8 to 64 characters (letters, digits, ., _, -).');
      }
      const duplicateRef = await this.settlementModel.findOne({
        upiReference: trimmedRef,
        pickupId: { $ne: String(pickup._id) },
      }).select('_id pickupId').lean();
      if (duplicateRef) {
        throw new ConflictException('This UPI transaction reference is already recorded for another pickup.');
      }
      validatedUpiReference = trimmedRef;
    }

    // The customer's code is also their confirmation of the weighing summary, so completion works straight
    // from SUMMARY_READY (payment is recorded together with it), as well as after an earlier approval / payment.
    if (!COMPLETABLE_STATUSES.includes(pickup.status)) {
      throw new BadRequestException(
        `Cannot complete with a code: the weighing summary must be ready first, but the pickup is ${pickup.status}`,
      );
    }
    this.assertPickupValuation(pickup);

    const existingSettlement = await this.settlementModel.findOne({ pickupId: pickup._id.toString() });
    if (this.paymentAuthorization?.enabled() && existingSettlement) {
      throw new ConflictException('Earlier settlement requires review before using the new transaction authorization workflow.');
    }
    if (!existingSettlement && pickup.divisionId) {
      const cashHandoverExists = (dto.paymentType ?? SettlementType.CASH) === SettlementType.CASH && this.physicalCash
        ? await this.physicalCash.hasPickupCashHandover(String(pickup._id)) : false;
      const p7Cash = (dto.paymentType ?? SettlementType.CASH) === SettlementType.CASH
        && (process.env.ENABLE_PHYSICAL_CASH_CUSTODY === 'true' || cashHandoverExists);
      if (p7Cash && !this.physicalCash) throw new ServiceUnavailableException('P7.3 cash settlement enforcement is unavailable.');
      if (p7Cash && !this.paymentAuthorization?.enabled()) {
        throw new ServiceUnavailableException('P5 customer authorization is required to complete this physical cash handover.');
      }
      const readiness = this.financialPosting
        ? await this.financialPosting.pickupCompletionAccountReadiness(
          String(pickup.divisionId), dto.paymentType === SettlementType.DONATE ? 'DONATE' : dto.paymentType === SettlementType.UPI || p7Cash ? 'UPI' : 'CASH',
        )
        : { ready: false };
      if (!readiness.ready) {
        this.logger.error(`Pickup completion finance configuration is not ready for Service Location ${String(pickup.divisionId)}; missing accounts: ${'missingAccountCodes' in readiness ? readiness.missingAccountCodes.join(', ') : 'posting service unavailable'}.`);
        throw new ServiceUnavailableException('Pickup completion is temporarily unavailable. Please ask an administrator to check the payout setup.');
      }
    }

    const customer = await this.userModel.findById(pickup.customerId);
    if (!customer) {
      throw new NotFoundException('Customer not found');
    }

    const now = new Date();

    // Verify OTP Challenge
    const challenge = await this.otpModel
      .findOne({
        mobile: customer.mobile,
        purpose: OtpPurpose.PICKUP_COMPLETION,
        // A code only works for the pickup it was issued for, and for the summary it was issued with.
        pickupId: pickup._id.toString(),
        summaryHash: pickup.confirmation?.summaryHash ?? null,
        consumedAt: null,
        expiresAt: { $gt: now },
      })
      .sort({ createdAt: -1 });

    if (!challenge) {
      throw new BadRequestException(
        'The completion code is missing or has expired (or the amounts changed after the customer saw them). Ask the customer to open their pickup and tap refresh for a new code.',
      );
    }

    if (challenge.attempts >= challenge.maxAttempts) {
      throw new BadRequestException(
        'Too many wrong attempts. Ask the customer to tap refresh in their app for a new completion code.',
      );
    }

    const inputHash = CryptoUtil.hashSha256(dto.code, customer.mobile);
    if (challenge.codeHash !== inputHash) {
      let attemptCount: number;
      if (typeof this.otpModel.findOneAndUpdate === 'function') {
        const updatedChallenge = await this.otpModel
          .findOneAndUpdate(
            { _id: challenge._id, consumedAt: null, attempts: { $lt: challenge.maxAttempts } },
            { $inc: { attempts: 1 } },
            { new: true },
          )
          .exec();
        attemptCount = updatedChallenge ? updatedChallenge.attempts : challenge.maxAttempts;
      } else {
        if (process.env.NODE_ENV === 'production') {
          throw new ServiceUnavailableException('Atomic OTP tracking requires findOneAndUpdate support.');
        }
        challenge.attempts = Number(challenge.attempts || 0) + 1;
        if (typeof (challenge as any).save === 'function') {
          await (challenge as any).save();
        }
        attemptCount = challenge.attempts;
      }
      if (attemptCount >= challenge.maxAttempts && this.financialSecurity && pickup.divisionId) {
        await this.financialSecurity
          .evaluateExposureAndRisk({
            entityType: 'PICKUP',
            entityId: String(pickup._id),
            pickupId: String(pickup._id),
            customerId: String(pickup.customerId),
            divisionId: String(pickup.divisionId),
            employeeProfileId: String(employee._id),
            amountPaise: Math.max(100, pickup.totals?.totalAmount || 100),
            otpFailuresOnPickup: attemptCount,
          })
          .catch(() => undefined);
      }
      const remaining = Math.max(0, challenge.maxAttempts - attemptCount);
      throw new BadRequestException(`Incorrect completion code. ${remaining} attempts remaining.`);
    }

    // A payment recorded earlier (older flow); otherwise it is recorded inside the transaction below.
    if (!existingSettlement && pickup.status === PickupStatus.SETTLED) {
      throw new BadRequestException('Settlement record missing for this pickup');
    }

    // Execute atomic Multi-Document MongoDB Transaction (Rule 5.6 & 9).
    // The transaction runner fails closed when a transaction cannot be started.
    let completionStage = 'starting transaction';
    let result: { pickup: PickupDocument; invoice: InvoiceDocument; paymentStatus: Record<string, unknown> };
    try {
      result = await this.transactionRunner.runInTransaction(async (session) => {
      // MongoDB may retry a withTransaction callback. Reload every mutable document inside each
      // attempt so a rolled-back attempt cannot leak mutated Mongoose documents into the retry.
      completionStage = 'reload pickup and validate assignment';
      const validPickup = await this.pickupModel.findById(pickup._id).session(session).exec();
      if (!validPickup) throw new NotFoundException('Pickup not found');
      if (String(validPickup.assignment?.employeeProfileId || '') !== String(employee._id)) {
        throw new ForbiddenException('Access denied');
      }
      if (!COMPLETABLE_STATUSES.includes(validPickup.status)) {
        throw new BadRequestException(`Cannot complete with a code: the pickup status is ${validPickup.status}`);
      }
      this.assertPickupValuation(validPickup);

      completionStage = 'reload employee and customer';
      const transactionEmployee = await this.employeeProfileModel.findById(employee._id).session(session).exec();
      const transactionCustomer = await this.userModel.findById(validPickup.customerId).session(session).exec();
      if (!transactionEmployee) throw new NotFoundException('Employee profile not found');
      if (!transactionCustomer) throw new NotFoundException('Customer not found');

      const transactionNow = new Date();
      completionStage = 'revalidate completion OTP';
      const transactionChallenge = await this.otpModel.findOne({
        _id: challenge._id,
        mobile: transactionCustomer.mobile,
        purpose: OtpPurpose.PICKUP_COMPLETION,
        pickupId: validPickup._id.toString(),
        summaryHash: validPickup.confirmation?.summaryHash ?? null,
        consumedAt: null,
        expiresAt: { $gt: transactionNow },
      }).session(session).exec();
      if (!transactionChallenge || transactionChallenge.codeHash !== inputHash || transactionChallenge.attempts >= transactionChallenge.maxAttempts) {
        throw new BadRequestException('The completion code has changed, expired or already been used. Ask the customer to refresh it.');
      }
      const selectedMethod = String(validPickup.settlementPreference || SettlementType.CASH);
      const automatedUpi = selectedMethod === SettlementType.UPI && !validPickup.customerUpiId && this.paymentAuthorization?.enabled();
      if (selectedMethod === SettlementType.UPI && !automatedUpi && !/^[a-zA-Z0-9._-]{2,64}@[a-zA-Z0-9]{2,64}$/.test(validPickup.customerUpiId || '')) {
        throw new ConflictException('The customer UPI ID is missing or invalid. Ask the customer to update payment details and request a new completion code.');
      }
      if (transactionChallenge.amountPaise !== validPickup.totals.totalAmount
        || transactionChallenge.settlementMethod !== selectedMethod
        || !transactionChallenge.customerAcknowledgedAt
        || (selectedMethod === SettlementType.DONATE && String(transactionChallenge.donationRecipientId || '') !== String(validPickup.donationRecipientId || ''))) {
        throw new ConflictException('The pickup amount or payment method changed after the customer approved it. Request a new completion code.');
      }

      const cashHandoverExists = (dto.paymentType ?? SettlementType.CASH) === SettlementType.CASH && this.physicalCash
        ? await this.physicalCash.hasPickupCashHandover(String(validPickup._id), session) : false;
      const requiresPhysicalCash = (dto.paymentType ?? SettlementType.CASH) === SettlementType.CASH
        && (process.env.ENABLE_PHYSICAL_CASH_CUSTODY === 'true' || cashHandoverExists);
      if (requiresPhysicalCash && (!this.paymentAuthorization?.enabled() || !transactionChallenge.transactionAuthorizationId)) {
        throw new ServiceUnavailableException('P5 authorization is required to complete this physical cash handover.');
      }

      const authorization = this.paymentAuthorization?.enabled() && transactionChallenge.transactionAuthorizationId
        ? await this.paymentAuthorization.assertChallenge(validPickup, employeeUserId, transactionChallenge.transactionAuthorizationId, session, String(transactionChallenge._id))
        : null;
      if (this.paymentAuthorization?.enabled() && selectedMethod === SettlementType.CASH && !authorization) {
        throw new ConflictException('Cash payment authorization is missing. Request a new completion code.');
      }
      // Older in-app challenges have no authorization row. Bind their completion
      // to the payment choice saved with the pickup before consuming the OTP.
      const bookedPaymentType = selectedMethod as SettlementType;
      if (!authorization && bookedPaymentType
        && (dto.paymentType ?? SettlementType.CASH) !== bookedPaymentType) {
        throw new ConflictException('Payment method differs from the customer selection. Request a new completion code after correcting the pickup.');
      }
      const expectedSettlementType =
        authorization?.method === 'CASH'
          ? SettlementType.CASH
          : authorization?.method === 'BANK_TRANSFER'
            ? SettlementType.BANK_TRANSFER
            : SettlementType.UPI;
      if (authorization && (dto.paymentType ?? SettlementType.CASH) !== expectedSettlementType) {
        throw new ConflictException('Payment method changed after the customer reviewed the transaction.');
      }
      if (requiresPhysicalCash && (!authorization?.cashHandoverId || !authorization.cashReservationId)) {
        throw new ConflictException('The customer authorization is not bound to the reported physical cash handover.');
      }

      completionStage = 'resolve canonical financial location';
      const financialDivisionId = validPickup.divisionId && this.financialPosting
        ? await this.financialPosting.resolveFinancialLocationId(String(validPickup.divisionId), session)
        : validPickup.divisionId ?? null;
      // 0. Next invoice number (INV-10001...). Drawn inside the transaction so a failed completion
      //    does not burn a number and leave a gap in the sequence.
      completionStage = 'allocate invoice number';
      const invoiceNumber = await this.sequenceService.generateInvoiceNumber(session);

      // 1. Atomic single-use OTP consumption (prevents concurrent replay)
      if (typeof this.otpModel.findOneAndUpdate === 'function') {
        const consumedChallenge = await this.otpModel
          .findOneAndUpdate(
            {
              _id: transactionChallenge._id,
              consumedAt: null,
              attempts: { $lt: transactionChallenge.maxAttempts },
              expiresAt: { $gt: transactionNow },
            },
            { $set: { consumedAt: transactionNow } },
            { new: true, session },
          )
          .exec();
        if (!consumedChallenge) {
          throw new ConflictException('Transaction completion code was already consumed or expired concurrently.');
        }
      } else {
        if (process.env.NODE_ENV === 'production') {
          throw new ServiceUnavailableException('Atomic OTP consumption requires findOneAndUpdate support.');
        }
        transactionChallenge.consumedAt = transactionNow;
        if (typeof (transactionChallenge as any).save === 'function') {
          await (transactionChallenge as any).save({ session });
        }
      }

      // 1b. The code IS the customer's confirmation: record it, then the payment, in this same transaction.
      if (validPickup.status === PickupStatus.SUMMARY_READY) {
        const approvedAt = transactionNow;
        validPickup.confirmation = {
          confirmedBy: String(validPickup.customerId),
          method: 'COMPLETION_CODE',
          summaryHash: validPickup.confirmation?.summaryHash ?? null,
          confirmedAt: approvedAt,
        };
        await this.stateMachine.transition({
          pickup: validPickup,
          toStatus: PickupStatus.CUSTOMER_CONFIRMED,
          actor: { userId: String(validPickup.customerId), role: UserRole.CUSTOMER },
          payload: { summaryHash: validPickup.confirmation.summaryHash, approvedAt, via: 'COMPLETION_CODE' },
          session,
        });
      }
      completionStage = 'resolve or create settlement and financial postings';
      let recorded: SettlementDocument | null = await this.settlementModel
        .findOne({ pickupId: validPickup._id.toString() })
        .session(session)
        .exec();
      const settlementIsNew = !recorded;
      if (!recorded && validPickup.status === PickupStatus.SETTLED) {
        throw new BadRequestException('Settlement record missing for this pickup');
      }
      if (!recorded) {
        recorded = await this.applySettlement(
          validPickup,
          transactionEmployee,
          employeeUserId,
          {
            type: authorization?.method === 'BANK_TRANSFER' ? SettlementType.BANK_TRANSFER : bookedPaymentType,
            idempotencyKey: `completion-${validPickup._id.toString()}`,
            upiReference: validatedUpiReference ?? dto.upiReference,
            donationRecipientId: bookedPaymentType === SettlementType.DONATE ? String(validPickup.donationRecipientId) : undefined,
            customerAcknowledgedAt: transactionChallenge.customerAcknowledgedAt,
            automatedPayout: authorization?.method === 'UPI',
            cashHandoverId: authorization?.cashHandoverId || null,
          },
          session,
        );
      }
      if (!recorded) throw new Error('Pickup completion has no settlement record.');
      const commitment = authorization && this.paymentAuthorization
        ? await this.paymentAuthorization.commit(authorization, validPickup, String(recorded._id), employeeUserId, session)
        : null;
      if (recorded.type === SettlementType.CASH
        && (process.env.ENABLE_PHYSICAL_CASH_CUSTODY === 'true' || !!authorization?.cashHandoverId)) {
        if (!this.physicalCash || !authorization) throw new ServiceUnavailableException('P7.3 cash settlement authorization is unavailable.');
        completionStage = 'post confirmed physical cash handover';
        await this.physicalCash.commitPickupCashSettlement(validPickup, recorded, {
          cashReservationId: authorization.cashReservationId || null, cashHandoverId: authorization.cashHandoverId || null,
          amountPaise: authorization.amountPaise, summaryHash: authorization.summaryHash,
          employeeProfileId: String(authorization.employeeProfileId), customerId: String(authorization.customerId),
          divisionId: String(authorization.divisionId), otpChallengeId: String(transactionChallenge._id),
        }, { userId: employeeUserId, roles: [UserRole.EMPLOYEE] }, session);
      }

      // 2. Determine invoice type (Rule 5.10: Donation becomes donation receipt)
      const invoiceType =
        recorded.type === SettlementType.DONATE
          ? InvoiceType.DONATION_RECEIPT
          : InvoiceType.CUSTOMER_TAX_INVOICE;

      // 3. Create invoice / donation receipt
      completionStage = 'create invoice';
      const [invoice] = await this.invoiceModel.create(
        [
          {
            pickupId: validPickup._id.toString(),
            invoiceNumber,
            type: invoiceType,
            lineItems: validPickup.items.map((i) => ({
              productId: i.productId,
              productName: i.productName,
              grossWeightGrams: i.grossWeightGrams,
              wastageGrams: i.wastageGrams,
              netWeightGrams: i.netWeightGrams,
              ratePerKgSnapshot: i.ratePerKgSnapshot,
              pricingModel: i.pricingModel ?? 'FIXED_PER_KG',
              unit: i.unit ?? 'KG',
              pieceCount: i.pieceCount ?? 0,
              appliedUnitRatePaise: i.appliedUnitRatePaise ?? i.ratePerKgSnapshot,
              amount: i.amount,
            })),
            grossWeightGrams: validPickup.totals.grossWeightGrams,
            wastageGrams: validPickup.totals.wastageGrams,
            netWeightGrams: validPickup.totals.netWeightGrams,
            totalPieceCount: validPickup.totals.totalPieceCount ?? validPickup.items.reduce((sum, item) => sum + (item.unit === 'PIECE' ? item.pieceCount ?? 0 : 0), 0),
            totalAmount: validPickup.totals.totalAmount,
            settlementDetails: {
              settlementId: recorded._id.toString(),
              type: recorded.type,
              upiReference: recorded.upiReference || null,
              settledAt: recorded.settledAt,
            },
            issuedAt: transactionNow,
          },
        ],
        { session, ordered: true },
      );

      // Persist a unit-specific acquisition receipt atomically with payment and invoice.
      // Yard stock remains a separate physically received/processed balance.
      completionStage = 'create pickup acquisition receipt';
      if (!this.pickupInventoryReceiptModel) throw new Error('Pickup inventory receipt model is required for completion.');
      if (validPickup.items.length) {
        await this.pickupInventoryReceiptModel.create([{
          pickupId: validPickup._id.toString(),
          pickupCode: validPickup.pickupCode,
          idempotencyKey: `pickup-completion:${validPickup._id.toString()}`,
          divisionId: financialDivisionId,
          invoiceId: invoice._id.toString(),
          settlementId: recorded._id.toString(),
          recordedBy: employeeUserId,
          lines: validPickup.items.map((item) => ({
            productId: item.productId, productNameSnapshot: item.productName,
            categoryId: item.categoryId,
            rateId: item.rateId, pricingModel: item.pricingModel ?? 'FIXED_PER_KG',
            unit: item.unit === 'PIECE' ? 'PCS' : 'KG', quantityGrams: item.unit === 'PIECE' ? 0 : item.netWeightGrams,
            pieceCount: item.unit === 'PIECE' ? item.pieceCount ?? 0 : 0,
            appliedUnitRatePaise: item.appliedUnitRatePaise ?? item.ratePerKgSnapshot,
            acquisitionValuePaise: item.amount,
          })),
          totalAcquisitionValuePaise: validPickup.totals.totalAmount,
          status: 'AWAITING_YARD_RECEIPT',
        }], { session, ordered: true });
      }

      // 4. Complete the pickup. The state machine only allows one step at a time
      //    (SETTLED -> OTP_VERIFIED -> INVOICED -> COMPLETED), each stamping its own timestamp, so walk
      //    them in order. All three share this transaction: if anything later fails, none of them stick.
      completionStage = 'transition pickup to completed';
      const actor = { userId: employeeUserId, role: UserRole.EMPLOYEE, name: transactionEmployee.fullName };
      const employeeProfileId = transactionEmployee._id.toString();
      const steps: Array<[PickupStatus, Record<string, any>]> = [
        [PickupStatus.OTP_VERIFIED, { employeeProfileId }],
        [PickupStatus.INVOICED, { employeeProfileId, invoiceNumber }],
        [
          PickupStatus.COMPLETED,
          { employeeProfileId, invoiceNumber, totalAmount: validPickup.totals.totalAmount },
        ],
      ];
      for (const [toStatus, payload] of steps) {
        await this.stateMachine.transition({ pickup: validPickup, toStatus, actor, payload, session });
      }

      // 5. Update atomic pre-aggregated dailystats (Section 9 & 10)
      if (this.dailyStatsService) {
        completionStage = 'update completion daily statistics';
        await this.dailyStatsService.recordPickupCompletion(
          validPickup,
          recorded,
          session ?? undefined,
        );
      }

      // Outbox entries participate in the same transaction. A queue error can no longer turn a
      // committed pickup into an apparent failed HTTP response after the transaction has closed.
      if (this.outboxService) {
        completionStage = 'write transactional completion events';
        if (commitment?.instruction) await this.outboxService.createEvent('payment.instruction.recorded', {
          pickupId: String(validPickup._id), authorizationId: commitment.authorization.id,
          instructionId: String(commitment.instruction._id), dispatchEligible: false,
        }, session);
        if (settlementIsNew) {
          await this.outboxService.createEvent('settlement.completed', {
            pickupId: validPickup._id.toString(),
            pickupCode: validPickup.pickupCode,
            customerId: validPickup.customerId,
            amount: validPickup.totals.totalAmount,
            type: recorded.type,
            payoutStatus: recorded.payoutStatus ?? (recorded.type === SettlementType.CASH ? PayoutStatus.CONFIRMED : recorded.type === SettlementType.DONATE ? PayoutStatus.NOT_APPLICABLE : PayoutStatus.PENDING_CONFIRMATION),
            paymentReference: recorded.upiReference || null,
          }, session);
        }
        await this.outboxService.createEvent('otp.verified', {
          pickupId: validPickup._id.toString(),
          pickupCode: validPickup.pickupCode,
        }, session);
        await this.outboxService.createEvent('pickup.completed', {
          pickupId: validPickup._id.toString(),
          pickupCode: validPickup.pickupCode,
          customerId: validPickup.customerId,
          invoiceNumber: invoice.invoiceNumber,
          totalAmount: validPickup.totals.totalAmount,
        }, session);
      }

      return { pickup: validPickup, invoice, paymentStatus: { settlementId: String(recorded._id), status: recorded.status, payoutStatus: recorded.payoutStatus, amountPaise: recorded.amount, method: recorded.type, reference: recorded.upiReference || null, settledAt: recorded.settledAt }, transactionAuthorization: commitment?.authorization || null };
      });
    } catch (error) {
      this.logger.error(`Pickup completion failed for ${pickup.pickupCode} during ${completionStage}; the transaction was aborted.`, error instanceof Error ? error.stack : String(error));
      throw error;
    }

    return result;
  }

  /**
   * Retrieves generated invoice for a completed pickup with object-level security.
   */
  async getInvoiceForPickup(pickupId: string, user: CurrentUserPayload): Promise<InvoiceDocument> {
    const pickup = await this.pickupModel.findById(pickupId);
    if (!pickup) {
      throw new NotFoundException('Pickup not found');
    }

    let authorized = user.roles.includes(UserRole.CUSTOMER) && String(pickup.customerId) === user.userId;
    if (!authorized && user.roles.includes(UserRole.ADMIN) && user.staffRole) authorized = true;
    if (!authorized && user.roles.includes(UserRole.EMPLOYEE) && pickup.assignment?.employeeProfileId) {
      const employee = await this.employeeProfileModel.findOne({ userId: user.userId });
      authorized = !!employee && String(employee._id) === String(pickup.assignment.employeeProfileId);
    }
    if (!authorized) throw new ForbiddenException('Access denied');

    const invoice = await this.invoiceModel.findOne({ pickupId });
    if (!invoice) {
      throw new NotFoundException('Invoice not found for this pickup. The transaction may not be completed yet.');
    }

    return invoice;
  }

  // --- Donation Recipients Management ---

  async listDonationRecipients(): Promise<DonationRecipientDocument[]> {
    return this.donationRecipientModel.find({ isActive: true }).sort({ displayOrder: 1, name: 1 });
  }

  async createDonationRecipient(dto: CreateDonationRecipientDto): Promise<DonationRecipientDocument> {
    return this.donationRecipientModel.create({
      name: dto.name,
      registrationNumber: dto.registrationNumber,
      causeDescription: dto.causeDescription || '',
      accountDetails: dto.accountDetails || {},
      isActive: true,
    });
  }

  // --- Admin Finance & Settlements Foundation ---

  async querySettlements(dto: QuerySettlementsDto, pickupScope: Record<string, unknown> = {}) {
    const filter: any = {};
    const filterConditions: any[] = [];

    if (dto.dateFrom || dto.dateTo) {
      const settledAtFilter: any = {};
      if (dto.dateFrom) settledAtFilter.$gte = new Date(`${dto.dateFrom}T00:00:00.000Z`);
      if (dto.dateTo) settledAtFilter.$lte = new Date(`${dto.dateTo}T23:59:59.999Z`);
      filter.settledAt = settledAtFilter;
    }

    if (dto.type && dto.type !== 'ALL') {
      filter.type = dto.type;
    }

    if (dto.status && dto.status !== 'ALL') {
      filter.status = dto.status;
    }

    if (dto.payoutStatus && dto.payoutStatus !== 'ALL') {
      if (dto.payoutStatus === PayoutStatus.PENDING_CONFIRMATION) {
        filterConditions.push({ $or: [{ payoutStatus: PayoutStatus.PENDING_CONFIRMATION }, { payoutStatus: null, type: { $in: [SettlementType.UPI, SettlementType.BANK_TRANSFER] }, status: SettlementStatus.COMPLETED }] });
      } else if (dto.payoutStatus === PayoutStatus.CONFIRMED) {
        filterConditions.push({ payoutStatus: PayoutStatus.CONFIRMED });
      } else filter.payoutStatus = dto.payoutStatus;
    }

    const visiblePickups = await this.pickupModel.find(pickupScope).select('_id').lean();
    const visiblePickupIds = visiblePickups.map((pickup) => pickup._id);
    filter.pickupId = { $in: visiblePickupIds };

    if (dto.search?.trim()) {
      const regex = new RegExp(dto.search.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      const matchingPickups = await this.pickupModel
        .find({ ...pickupScope,
          $or: [
            { pickupCode: regex },
            { 'addressSnapshot.phone': regex },
            { 'addressSnapshot.name': regex },
            { 'assignment.employeeName': regex },
          ],
        })
        .select('_id')
        .lean();
      const matchedPickupIds = matchingPickups.map((p) => p._id.toString());

      filterConditions.push({ $or: [
        { upiReference: regex },
        { receiptNumber: regex },
        { pickupId: { $in: matchedPickupIds } },
      ] });
    }
    if (filterConditions.length) filter.$and = filterConditions;

    const page = Math.max(1, Number(dto.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(dto.limit) || 25));
    const skip = (page - 1) * limit;

    const [items, total] = await Promise.all([
      this.settlementModel.find(filter).sort({ settledAt: -1, _id: -1 }).skip(skip).limit(limit).lean(),
      this.settlementModel.countDocuments(filter),
    ]);

    const pickupIds = items.map((s) => s.pickupId);
    const pickups = await this.pickupModel
      .find({ _id: { $in: pickupIds } })
      .select('pickupCode customerId status addressSnapshot assignment totals scheduledDate timeSlotSnapshot')
      .lean();

    const pickupMap = new Map(pickups.map((p) => [p._id.toString(), p]));
    const customerIds = [...new Set(pickups.map(p => String(p.customerId)).filter(Boolean))];
    const [profiles, users] = this.customerProfileModel && customerIds.length
      ? await Promise.all([
          this.customerProfileModel.find({ userId: { $in: customerIds } }).select('userId fullName').lean(),
          this.userModel.find({ _id: { $in: customerIds } }).select('mobile').lean(),
        ]) : [[], []];
    const names = new Map(profiles.map(profile => [String(profile.userId), profile.fullName]));
    const phones = new Map(users.map(user => [String(user._id), user.mobile]));

    const enrichedItems = items.map((s) => {
      const p = pickupMap.get(s.pickupId?.toString() || '');
      const addr = p?.addressSnapshot as any;
      return {
        _id: s._id.toString(),
        pickupId: s.pickupId,
        pickupCode: p?.pickupCode || '—',
        pickupStatus: p?.status || '—',
        customerName: names.get(String(p?.customerId)) || addr?.name || (p as any)?.customerName || 'Customer',
        customerPhone: phones.get(String(p?.customerId)) || addr?.phone || (p as any)?.customerPhone || '—',
        city: p?.addressSnapshot?.city || '—',
        employeeName: p?.assignment?.employeeName || 'Unassigned',
        employeeCode: p?.assignment?.employeeCode || '—',
        vehicleNumber: p?.assignment?.vehicleNumber || '—',
        type: s.type,
        amount: s.amount,
        amountRupees: (s.amount / 100).toFixed(2),
        status: s.status,
        payoutStatus: effectivePayoutStatus(s),
        upiReference: s.upiReference || null,
        receiptNumber: s.receiptNumber || null,
        idempotencyKey: s.idempotencyKey,
        settledAt: s.settledAt,
      };
    });

    return {
      items: enrichedItems,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    };
  }

  async getSettlementsSummary(dateFrom?: string, dateTo?: string, pickupScope: Record<string, unknown> = {}) {
    const filter: any = {};
    if (dateFrom || dateTo) {
      const settledAtFilter: any = {};
      if (dateFrom) settledAtFilter.$gte = new Date(`${dateFrom}T00:00:00.000Z`);
      if (dateTo) settledAtFilter.$lte = new Date(`${dateTo}T23:59:59.999Z`);
      filter.settledAt = settledAtFilter;
    }

    const visiblePickups = await this.pickupModel.find(pickupScope).select('_id status totals scheduledDate').lean();
    const visiblePickupIds = visiblePickups.map((pickup) => pickup._id);
    const settlements = await this.settlementModel.find({ ...filter, pickupId: { $in: visiblePickupIds } }).lean();

    let totalSettledPaise = 0;
    let completedCount = 0;
    let failedCount = 0;
    let cashPaise = 0;
    let cashCount = 0;
    let upiPaise = 0;
    let upiCount = 0;
    let donatePaise = 0;
    let donateCount = 0;
    let pendingPayoutsPaise = 0;
    let pendingSettlementCount = 0;

    for (const s of settlements) {
      const payoutStatus = effectivePayoutStatus(s);
      if (s.status === SettlementStatus.COMPLETED && payoutStatus === PayoutStatus.CONFIRMED) {
        totalSettledPaise += s.amount || 0;
        completedCount++;
        if (s.type === SettlementType.CASH) {
          cashPaise += s.amount || 0;
          cashCount++;
        } else if (s.type === SettlementType.UPI) {
          upiPaise += s.amount || 0;
          upiCount++;
        }
      } else if (s.status === SettlementStatus.COMPLETED && s.type === SettlementType.DONATE && payoutStatus === PayoutStatus.NOT_APPLICABLE) {
        donatePaise += s.amount || 0;
        donateCount++;
      }
      if (s.status === SettlementStatus.FAILED || payoutStatus === PayoutStatus.FAILED) {
        failedCount++;
      }
      if (s.status === SettlementStatus.COMPLETED && payoutStatus === PayoutStatus.PENDING_CONFIRMATION) {
        pendingPayoutsPaise += s.amount || 0;
        pendingSettlementCount++;
      }
    }

    // Pending payouts: pickups in CUSTOMER_CONFIRMED or PAYMENT_PENDING waiting for settlement
    const settledPickupIdSet = new Set(settlements.map((settlement) => String(settlement.pickupId)));
    const pendingPickupFilter: any = {
      ...pickupScope,
      status: { $in: [PickupStatus.CUSTOMER_CONFIRMED, PickupStatus.PAYMENT_PENDING] },
      _id: { $nin: [...settledPickupIdSet] },
    };
    if (dateFrom || dateTo) {
      const scheduledDateFilter: any = {};
      if (dateFrom) scheduledDateFilter.$gte = dateFrom;
      if (dateTo) scheduledDateFilter.$lte = dateTo;
      pendingPickupFilter.scheduledDate = scheduledDateFilter;
    }

    const pendingPickups = await this.pickupModel.find(pendingPickupFilter).select('totals').lean();
    for (const p of pendingPickups) {
      pendingPayoutsPaise += p.totals?.totalAmount || 0;
    }

    return {
      totalSettledPaise,
      totalSettledRupees: (totalSettledPaise / 100).toFixed(2),
      completedCount,
      pendingPayoutsPaise,
      pendingPayoutsRupees: (pendingPayoutsPaise / 100).toFixed(2),
      pendingPayoutsCount: pendingPickups.length + pendingSettlementCount,
      failedCount,
      byType: {
        CASH: { count: cashCount, amountPaise: cashPaise, amountRupees: (cashPaise / 100).toFixed(2) },
        UPI: { count: upiCount, amountPaise: upiPaise, amountRupees: (upiPaise / 100).toFixed(2) },
        DONATE: { count: donateCount, amountPaise: donatePaise, amountRupees: (donatePaise / 100).toFixed(2) },
      },
    };
  }
}
