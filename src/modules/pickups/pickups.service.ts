import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Logger,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, isValidObjectId, type ClientSession } from 'mongoose';
import { DispatchPermission, ProductionDispatchPermission } from '../../common/security/dispatch-permission.js';
import { operationalPickupView } from './admin-pickup-projection.js';

import { Pickup, PickupDocument, PickupItem, type PickupDraftPurchaseLine } from './schemas/pickup.schema.js';
import { PickupEvent, PickupEventDocument } from './schemas/pickup-event.schema.js';
import { randomUUID } from 'node:crypto';
import { PickupStatus, SettlementPreference } from './schemas/pickup-status.enum.js';
import { PickupQrToken, PickupQrTokenDocument } from './schemas/pickup-qr-token.schema.js';
import { PickupStateMachineService } from './pickup-state-machine.service.js';
import {
  RequestPickupDto,
  UpdatePreparationDto,
  AssignPickupDto,
  ReassignPickupDto,
  CancelPickupDto,
  FailPickupDto,
  ReschedulePickupDto,
  UpdateCategoriesDto,
} from './dto/pickup.dto.js';
import {
  VerifyQrDto,
  ArrivalEvidenceDto,
  RecordItemsDto,
  ItemMeasurementInput,
  ApproveSummaryDto,
  CreateDraftPurchaseLineDto,
  CreateCustomPurchaseLineDto,
} from './dto/field-ops.dto.js';
import { SequenceService } from '../../common/database/sequence.service.js';
import { TransactionRunner } from '../../common/database/transaction-runner.js';
import { Address, AddressDocument } from '../customers/schemas/address.schema.js';
import { CustomerProfile, CustomerProfileDocument } from '../customers/schemas/customer-profile.schema.js';
import { User, UserDocument } from '../identity/schemas/user.schema.js';
import { UserStatus } from '../identity/schemas/user.schema.js';
import { TimeSlot, TimeSlotDocument } from '../catalog/schemas/time-slot.schema.js';
import { maxPickupsPerEmployeePerDay } from '../../common/utils/capacity.util.js';
import { MAX_PICKUP_PHOTOS, isTrustedPhotoUrl } from '../../common/utils/cloudinary.util.js';
import { WeightRange, WeightRangeDocument } from '../catalog/schemas/weight-range.schema.js';
import { matchesActiveWeightRangeRevision, snapshotWeightRange } from '../catalog/weight-range-contract.js';
import {
  EmployeeProfile,
  EmployeeProfileDocument,
  EmployeeStatus,
} from '../employees/schemas/employee-profile.schema.js';
import {
  EmployeeDocument,
  EmployeeDocumentDocument,
  DocumentStatus,
} from '../employees/schemas/employee-document.schema.js';
import { CatalogService } from '../catalog/catalog.service.js';
import { INITIAL_SCRAP_TYPES, ScrapTypesService } from '../catalog/scrap-types.service.js';
import { normalizeScrapTypeCode } from '../catalog/scrap-type-code.js';
import { CryptoUtil } from '../../common/utils/crypto.util.js';
import { WeightUtil } from '../../common/utils/weight.util.js';
import { CurrencyUtil } from '../../common/utils/currency.util.js';
import { priceItem, type PricingModel } from '../catalog/pricing.js';
import { OrderClassificationService } from '../routing/services/order-classification.service.js';
import { BulkAutoAssignService } from '../routing/services/bulk-auto-assign.service.js';
import { RouteRunsService } from '../routing/services/route-runs.service.js';
import { DivisionService } from '../routing/services/division.service.js';
import { CanonicalLocationService } from '../routing/services/canonical-location.service.js';
import { isValidCoordinate, validateCustomerPickupServiceability } from '../routing/services/serviceability.service.js';
import { GoogleGeoService } from '../geo/google-geo.service.js';
import { AppSettingsService } from '../routing/services/app-settings.service.js';
import { HolidayService } from '../routing/services/holiday.service.js';
import { UserRole } from '../../common/decorators/roles.decorator.js';
import { StaffRole } from '../../common/decorators/staff-access.decorator.js';
import type { CurrentUserPayload } from '../../common/decorators/current-user.decorator.js';
import { OutboxService } from '../outbox/outbox.service.js';
import { DailyStatsService } from '../analytics/daily-stats.service.js';
import { Vehicle, VehicleDocument, VehicleStatus } from '../routing/schemas/vehicle.schema.js';
import { FinancialPostingService } from '../operations/financial-posting.service.js';
import { assessArrival } from './arrival-verification.js';
import { FundAuthorizationService } from '../fund-authorization/fund-authorization.service.js';
import { PaymentInstruction, type PaymentInstructionDocument } from '../payment-authorization/payment-authorization.schema.js';
import { PhysicalCashService } from '../operations/physical-cash.service.js';
import { ScrapPhotoEvidenceService } from './scrap-photo-evidence.service.js';
import { OtpChallenge, type OtpChallengeDocument, OtpPurpose } from '../identity/schemas/otp-challenge.schema.js';
import { DonationRecipient, type DonationRecipientDocument } from '../settlements/schemas/donation-recipient.schema.js';
import { Settlement, type SettlementDocument } from '../settlements/schemas/settlement.schema.js';

function matchesFinalizedMeasurementInput(existing: PickupItem[], inputs: ItemMeasurementInput[]): boolean {
  if (existing.length !== inputs.length) return false;
  const existingByLine = new Map(existing.map((item) => [item.lineItemId, item]));
  if (existingByLine.size !== existing.length || existing.some((item) => !item.lineItemId)) return false;
  const seen = new Set<string>();
  return inputs.every((input) => {
    if (!input.lineItemId || seen.has(input.lineItemId)) return false;
    seen.add(input.lineItemId);
    const prior = existingByLine.get(input.lineItemId);
    const rangePriceChanged = prior?.pricingModel === 'RANGE_PER_PIECE' &&
      (prior.appliedUnitRatePaise !== input.evaluatedRatePaise || (prior.valuationReason || '') !== (input.valuationReason?.trim() || ''));
    if (!prior || String(prior.productId) !== String(input.productId) || prior.grossWeightGrams !== (input.grossWeightGrams ?? 0) ||
      prior.wastageGrams !== (input.wastageGrams ?? 0) || prior.pieceCount !== (input.pieceCount ?? 0) ||
      (prior.wastageReason || '') !== (input.wastageReason?.trim() || '') || rangePriceChanged) return false;
    const priorEvidence = (prior.purchaseEvidence || []).map((entry) => entry.evidenceId).filter(Boolean).sort();
    const inputEvidence = [...(input.evidenceIds || [])].sort();
    return priorEvidence.length === inputEvidence.length && priorEvidence.every((id, index) => id === inputEvidence[index]);
  });
}

@Injectable()
export class PickupsService {
  private readonly logger = new Logger(PickupsService.name);

  constructor(
    @InjectModel(Pickup.name)
    private readonly pickupModel: Model<PickupDocument>,
    @InjectModel(PickupQrToken.name)
    private readonly qrTokenModel: Model<PickupQrTokenDocument>,
    @InjectModel(Address.name)
    private readonly addressModel: Model<AddressDocument>,
    @InjectModel(TimeSlot.name)
    private readonly slotModel: Model<TimeSlotDocument>,
    @InjectModel(WeightRange.name)
    private readonly weightRangeModel: Model<WeightRangeDocument>,
    @InjectModel(EmployeeProfile.name)
    private readonly employeeProfileModel: Model<EmployeeProfileDocument>,
    @InjectModel(EmployeeDocument.name)
    private readonly employeeDocModel: Model<EmployeeDocumentDocument>,
    private readonly catalogService: CatalogService,
    private readonly stateMachine: PickupStateMachineService,
    private readonly sequenceService: SequenceService,
    @Optional() private readonly outboxService?: OutboxService,
    @Optional() private readonly dailyStatsService?: DailyStatsService,
    @Optional() private readonly classificationService?: OrderClassificationService,
    @Optional() private readonly bulkAutoAssignService?: BulkAutoAssignService,
    @Optional() private readonly routeRunsService?: RouteRunsService,
    @Optional() private readonly divisionService?: DivisionService,
    @Optional()
    @InjectModel(CustomerProfile.name)
    private readonly customerProfileModel?: Model<CustomerProfileDocument>,
    @Optional()
    @InjectModel(User.name)
    private readonly userModel?: Model<UserDocument>,
    @Optional() private readonly settingsService?: AppSettingsService,
    @Optional() private readonly holidayService?: HolidayService,
    @Optional() private readonly transactionRunner?: TransactionRunner,
    @Optional()
    @InjectModel(PickupEvent.name)
    private readonly pickupEventModel?: Model<PickupEventDocument>,
    @Optional() private readonly dispatchPermission?: DispatchPermission,
    @InjectModel(Vehicle.name)
    private readonly vehicleModel?: Model<VehicleDocument>,
    @Optional() private readonly financialPosting?: FinancialPostingService,
    @Optional() private readonly fundAuthorization?: FundAuthorizationService,
    @Optional() @InjectModel(PaymentInstruction.name)
    private readonly paymentInstructionModel?: Model<PaymentInstructionDocument>,
    @Optional() private readonly physicalCash?: PhysicalCashService,
    @Optional() private readonly scrapPhotoEvidence?: ScrapPhotoEvidenceService,
    @Optional() @InjectModel(OtpChallenge.name) private readonly otpChallengeModel?: Model<OtpChallengeDocument>,
    @Optional() @InjectModel(DonationRecipient.name) private readonly donationRecipientModel?: Model<DonationRecipientDocument>,
    @Optional() @InjectModel(Settlement.name) private readonly settlementModel?: Model<SettlementDocument>,
    @Optional() private readonly scrapTypesService?: ScrapTypesService,
    @Optional() private readonly canonicalLocationService?: CanonicalLocationService,
    @Optional() private readonly googleGeoService?: GoogleGeoService,
  ) {}

  /** Returns organization-wide manual choices and explains why each choice is unavailable. */
  async getManualAssignmentOptions(
    pickupId: string,
    _adminUserId: string,
    _staffRole?: string,
  ): Promise<{ employees: Array<Record<string, unknown>>; vehicles: Array<Record<string, unknown>> }> {
    const pickup = await this.pickupModel.findById(pickupId).select('divisionId status assignment scheduledDate timeSlotId estimatedWeightSnapshot estimatedPieceCount').lean();
    if (!pickup) throw new NotFoundException('Pickup not found.');
    if (![PickupStatus.REQUESTED, PickupStatus.SCHEDULED].includes(pickup.status) || pickup.assignment?.employeeProfileId) {
      throw new BadRequestException('Manual assignment options are available only for an unassigned requested or scheduled pickup.');
    }
    if (!this.userModel || !this.vehicleModel) {
      throw new ServiceUnavailableException('Employee or vehicle registry is unavailable.');
    }

    const profiles = await this.employeeProfileModel.find({}).select('_id userId employeeCode fullName designation divisionId status onDuty').sort({ fullName: 1 }).lean();
    const pickupOperationalLocationId = pickup.divisionId && this.divisionService
      ? await this.divisionService.resolveOperationalDivisionId(String(pickup.divisionId))
      : pickup.divisionId ? String(pickup.divisionId) : null;
    const operationalLocationIds = pickupOperationalLocationId && this.divisionService
      ? new Set(await this.divisionService.divisionIdsForOperationalOwner(pickupOperationalLocationId))
      : new Set(pickupOperationalLocationId ? [pickupOperationalLocationId] : []);
    const activeUsers = profiles.length
      ? await this.userModel.find({
          _id: { $in: profiles.map((profile) => profile.userId) },
        }).select('_id roles status').lean()
      : [];
    const userById = new Map(activeUsers.map((user) => [String(user._id), user]));
    const expiredDocs = profiles.length ? await this.employeeDocModel.find({
      employeeProfileId: { $in: profiles.map((profile) => String(profile._id)) },
      isCurrent: true,
      status: DocumentStatus.VERIFIED,
      expiresOn: { $lt: new Date() },
    }).select('employeeProfileId').lean() : [];
    const expiredProfileIds = new Set(expiredDocs.map((document) => String(document.employeeProfileId)));
    const activeSlotStatuses = [PickupStatus.ASSIGNED, PickupStatus.ON_THE_WAY, PickupStatus.ARRIVED, PickupStatus.VERIFIED, PickupStatus.IN_PROGRESS, PickupStatus.MEASURED, PickupStatus.SUMMARY_READY, PickupStatus.CUSTOMER_CONFIRMED, PickupStatus.PAYMENT_PENDING, PickupStatus.SETTLED, PickupStatus.OTP_VERIFIED, PickupStatus.INVOICED];
    const slotPickups = pickup.scheduledDate && pickup.timeSlotId
      ? await this.pickupModel.find({ _id: { $ne: pickupId }, scheduledDate: pickup.scheduledDate, timeSlotId: pickup.timeSlotId, status: { $in: activeSlotStatuses } }).select('assignment.employeeProfileId assignment.vehicleNumber').lean()
      : [];
    const dailyLimit = maxPickupsPerEmployeePerDay();
    const dailyAssignedPickups = pickup.scheduledDate
      ? await this.pickupModel.find({
          scheduledDate: pickup.scheduledDate,
          status: { $nin: [PickupStatus.CANCELLED, PickupStatus.FAILED] },
          'assignment.employeeProfileId': { $exists: true, $ne: null },
        }).select('assignment.employeeProfileId').lean()
      : [];
    const dailyCountByEmployee = new Map<string, number>();
    for (const item of dailyAssignedPickups) {
      const empId = String(item.assignment?.employeeProfileId || '');
      if (empId) dailyCountByEmployee.set(empId, (dailyCountByEmployee.get(empId) || 0) + 1);
    }
    const employeeIdsInSlot = new Set(slotPickups.map((item) => String(item.assignment?.employeeProfileId || '')).filter(Boolean));
    const vehicleNumbersInSlot = new Set(slotPickups.map((item) => String(item.assignment?.vehicleNumber || '').trim().toUpperCase()).filter(Boolean));
    const employees = profiles.map((profile) => {
      const user = userById.get(String(profile.userId));
      const dailyAssignedCount = dailyCountByEmployee.get(String(profile._id)) || 0;
      const availableCapacity = Math.max(0, dailyLimit - dailyAssignedCount);
      const reasons: string[] = [];
      if (profile.status !== EmployeeStatus.APPROVED) reasons.push(`Profile is ${String(profile.status).toLowerCase()}.`);
      if (!profile.onDuty) reasons.push('Employee is off duty.');
      if (!user || user.status !== UserStatus.ACTIVE) reasons.push('Linked account is not active.');
      if (!user?.roles?.includes(UserRole.EMPLOYEE)) reasons.push('Linked account does not have the Employee role.');
      if (expiredProfileIds.has(String(profile._id))) reasons.push('A verified employee document has expired.');
      if (employeeIdsInSlot.has(String(profile._id))) reasons.push('Employee already has a pickup in this time slot.');
      if (dailyAssignedCount >= dailyLimit) reasons.push(`Daily Capacity Reached: ${dailyAssignedCount}/${dailyLimit}.`);
      if (!profile.divisionId || !operationalLocationIds.has(String(profile.divisionId))) reasons.push('Employee is allocated to a different Service Location.');
      return {
        id: String(profile._id), name: profile.fullName, code: profile.employeeCode,
        designation: profile.designation || 'Collection Executive',
        divisionId: profile.divisionId ? String(profile.divisionId) : null,
        profileStatus: profile.status, onDuty: Boolean(profile.onDuty),
        accountStatus: user?.status || 'MISSING',
        assignmentStatus: employeeIdsInSlot.has(String(profile._id)) ? 'CONFLICTING_PICKUP' : 'NO_SLOT_CONFLICT',
        dailyAssignedCount,
        dailyCapacity: dailyLimit,
        availableCapacity,
        eligible: reasons.length === 0, reason: reasons.length ? reasons.join(' ') : null,
      };
    });
    const vehicles = await this.vehicleModel.find({}).select('_id name registrationNumber vehicleType divisionId capacityKg maxStops status').sort({ name: 1 }).lean();
    const estimatedGrams = pickup.estimatedWeightSnapshot?.maxGrams;
    return {
      employees,
      vehicles: vehicles.map((vehicle) => {
        const reasons: string[] = [];
        if (vehicle.status !== VehicleStatus.ACTIVE) reasons.push(`Vehicle is ${String(vehicle.status).toLowerCase()}.`);
        if (!vehicle.divisionId || !operationalLocationIds.has(String(vehicle.divisionId))) reasons.push('Vehicle is allocated to a different Service Location.');
        if (vehicleNumbersInSlot.has(String(vehicle.registrationNumber).trim().toUpperCase())) reasons.push('Vehicle is assigned to another pickup in this time slot.');
        if (Number.isFinite(estimatedGrams) && Number(estimatedGrams) > vehicle.capacityKg * 1000) reasons.push('Vehicle capacity is below the pickup estimate.');
        return {
          id: String(vehicle._id), name: vehicle.name, registrationNumber: vehicle.registrationNumber,
          vehicleType: vehicle.vehicleType, divisionId: vehicle.divisionId ? String(vehicle.divisionId) : null,
          capacityKg: vehicle.capacityKg, maxStops: vehicle.maxStops, status: vehicle.status,
          eligible: reasons.length === 0, reason: reasons.length ? reasons.join(' ') : null,
        };
      }),
    };
  }

  private async validateManualAssignmentVehicle(
    pickup: PickupDocument,
    vehicleType: string,
    vehicleNumber: string,
    session: ClientSession,
  ): Promise<VehicleDocument> {
    if (!this.vehicleModel) throw new ServiceUnavailableException('Vehicle registry is unavailable.');
    const registration = vehicleNumber.trim().toUpperCase();
    await this.sequenceService.getNextSequence(`vehicle-assignment:${registration}:${pickup.scheduledDate}`, 0, session);
    const vehicle = await this.vehicleModel.findOne({ registrationNumber: registration }).session(session);
    if (!vehicle) throw new BadRequestException('Selected vehicle is not registered.');
    if (vehicle.status !== VehicleStatus.ACTIVE) throw new BadRequestException('Selected vehicle is not active.');
    if (vehicle.vehicleType !== vehicleType.trim()) throw new BadRequestException('Selected vehicle type does not match the registry.');
    const pickupLocationId = pickup.divisionId && this.divisionService
      ? await this.divisionService.resolveOperationalDivisionId(String(pickup.divisionId), session)
      : String(pickup.divisionId || '');
    const vehicleLocationId = vehicle.divisionId && this.divisionService
      ? await this.divisionService.resolveOperationalDivisionId(String(vehicle.divisionId), session)
      : String(vehicle.divisionId || '');
    if (!pickupLocationId || !vehicleLocationId || pickupLocationId !== vehicleLocationId) {
      throw new BadRequestException('The selected vehicle is allocated to a different Service Location.');
    }
    const assigned = await this.pickupModel.findOne({
      _id: { $ne: pickup._id },
      scheduledDate: pickup.scheduledDate,
      timeSlotId: pickup.timeSlotId,
      'assignment.vehicleNumber': registration,
      status: { $nin: [PickupStatus.REQUESTED, PickupStatus.SCHEDULED, PickupStatus.CANCELLED, PickupStatus.FAILED, PickupStatus.COMPLETED] },
    }).select('_id').session(session);
    if (assigned) throw new BadRequestException('This vehicle is already assigned to another pickup in the selected time slot.');
    const estimatedGrams = pickup.estimatedWeightSnapshot?.maxGrams;
    if (Number.isFinite(estimatedGrams) && Number(estimatedGrams) > vehicle.capacityKg * 1000) {
      throw new BadRequestException('The pickup estimate exceeds the selected vehicle capacity.');
    }
    return vehicle;
  }

  /** Returns only public pickup executive identity and contact fields to the customer. */
  private async withEmployeePhone(pickup: PickupDocument): Promise<any> {
    const plain: any = typeof (pickup as any).toObject === 'function' ? (pickup as any).toObject() : pickup;
    const profileId = plain.assignment?.employeeProfileId;
    if (!profileId) return plain;
    const profile = await this.employeeProfileModel.findById(profileId).select('userId profilePhotoUrl employeeCode fullName status');
    const user = profile && this.userModel && !plain.assignment.employeePhone ? await this.userModel.findById(profile.userId).select('mobile') : null;
    return { ...plain, assignment: {
      employeeName: profile?.fullName || plain.assignment.employeeName,
      employeeCode: profile?.employeeCode || plain.assignment.employeeCode,
      employeeVerified: profile?.status === EmployeeStatus.APPROVED,
      employeePhotoUrl: profile?.profilePhotoUrl || null,
      employeePhone: plain.assignment.employeePhone || user?.mobile || null,
    } };
  }

  /**
   * Adds the customer's name and mobile to pickups an employee is assigned to, so the picker can
   * greet and call them. Only used on employee-facing reads of their own assigned pickups.
   */
  private async withCustomerContact(pickups: PickupDocument[]): Promise<any[]> {
    const ids = [...new Set(pickups.map((p) => String(p.customerId)).filter(Boolean))];
    const [profiles, users] =
      ids.length && this.customerProfileModel && this.userModel
        ? await Promise.all([
            this.customerProfileModel.find({ userId: { $in: ids } }).select('userId fullName'),
            this.userModel.find({ _id: { $in: ids } }).select('mobile'),
          ])
        : [[], []];
    const nameById = new Map(profiles.map((p) => [String(p.userId), p.fullName]));
    const phoneById = new Map(users.map((u) => [String(u._id), u.mobile]));
    return pickups.map((p) => ({
      ...(typeof (p as any).toObject === 'function' ? (p as any).toObject() : p),
      customerName: nameById.get(String(p.customerId)) || null,
      customerPhone: phoneById.get(String(p.customerId)) || null,
    }));
  }

  // --- Phase 3 Methods: Booking, Assignment & Transit ---

  async requestPickup(customerId: string, dto: RequestPickupDto, actor?: { userId: string; role: string; name?: string }): Promise<PickupDocument> {
    // Admin staff cannot attest to the customer's current physical location.
    if (actor?.role === UserRole.ADMIN) {
      throw new ServiceUnavailableException('On-behalf pickup booking is unavailable until customer location verification is approved.');
    }
    if (dto.settlementPreference !== SettlementPreference.CASH && dto.settlementPreference !== SettlementPreference.UPI) {
      throw new BadRequestException('Choose Cash or UPI for a new pickup.');
    }
    // The requested address must belong to the customer; never substitute another address.
    const address = (dto.addressId && isValidObjectId(dto.addressId))
      ? await this.addressModel.findOne({ _id: dto.addressId, userId: customerId })
      : null;
    if (!address) throw new BadRequestException('Select a valid pickup address.');

    const [lng, lat] = address.location?.coordinates ?? [];
    if (!isValidCoordinate(lat, lng)) {
      throw new BadRequestException({ code: 'PICKUP_ADDRESS_VERIFICATION_REQUIRED', message: 'Verify the selected pickup address again.' });
    }
    if (!this.googleGeoService) throw new ServiceUnavailableException('Google location verification is unavailable.');
    let addressPlace: Awaited<ReturnType<GoogleGeoService['reverse']>>;
    try {
      addressPlace = await this.googleGeoService.reverse(lat, lng);
    } catch {
      throw new ServiceUnavailableException({ code: 'PICKUP_ADDRESS_VERIFICATION_REQUIRED', message: 'Verify the selected pickup address again.' });
    }
    validateCustomerPickupServiceability({ addressPlace });

    if (!this.canonicalLocationService) throw new ServiceUnavailableException('Pickup service is temporarily unavailable.');
    let division: Awaited<ReturnType<CanonicalLocationService['getCanonicalDivision']>>;
    try {
      division = await this.canonicalLocationService.getCanonicalDivision();
    } catch {
      throw new ServiceUnavailableException('Canonical Vijayawada Service Location is unavailable.');
    }

    if (!this.settingsService || !this.holidayService) throw new ServiceUnavailableException('Pickup scheduling is unavailable.');
    const requested = new Date(`${dto.scheduledDate}T00:00:00.000Z`);
    if (Number.isNaN(requested.getTime()) || requested.toISOString().slice(0, 10) !== dto.scheduledDate) throw new BadRequestException('Select a valid pickup date.');
    const todayIst = new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
    if (dto.scheduledDate < todayIst) {
      throw new BadRequestException('Cannot reschedule a pickup to a past date.');
    }
    const days = await this.settingsService.getWorkingDays();
    if (!days.includes(requested.getUTCDay() || 7)) throw new BadRequestException('Pickup service is closed on the selected day.');
    if (division) {
      if (!this.financialPosting) throw new ServiceUnavailableException('Pickup booking is temporarily unavailable. Please ask support to check Service Location readiness.');
      const readiness = await this.financialPosting.pickupCompletionAccountReadiness(String(division._id), 'CASH');
      if (!readiness.ready) throw new ServiceUnavailableException('Pickup booking is temporarily unavailable. The service location is not financially ready. Please try again later.');
    }
    if (await this.holidayService.isHoliday(dto.scheduledDate, undefined, division?._id?.toString())) throw new BadRequestException('Pickup service is closed on the selected holiday.');

    // 2. Resolve TimeSlot
    let slot = (dto.timeSlotId && isValidObjectId(dto.timeSlotId))
      ? await this.slotModel.findById(dto.timeSlotId)
      : null;
    if (!slot || !slot.isActive || slot.isArchived) throw new BadRequestException('Select an available pickup time slot.');

    // A piece-only estimate can replace weight, but eligibility is checked after mapped
    // products have been resolved. Existing weight-based requests retain the same revision check.
    let weightRange = dto.estimatedWeightRangeId && isValidObjectId(dto.estimatedWeightRangeId)
      ? await this.weightRangeModel.findById(dto.estimatedWeightRangeId)
      : null;
    if (dto.estimatedWeightRangeId && (!weightRange || dto.estimatedWeightRangeRevision == null || !matchesActiveWeightRangeRevision(weightRange, dto.estimatedWeightRangeRevision))) {
      throw new BadRequestException('Available weight ranges changed. Refresh the catalog and select a range again.');
    }

    // 4. Resolve Quick Scrap Types (dynamic server-owned config) & Legacy Catalogue Categories (backwards compatibility)
    const rawScrapTypes = dto.selectedScrapTypes || [];
    let selectedScrapTypes = rawScrapTypes.map((id) => String(id).trim()).filter(Boolean);
    const normalizedScrapTypeKeys = selectedScrapTypes.map(normalizeScrapTypeCode);
    if (rawScrapTypes.length !== selectedScrapTypes.length || new Set(normalizedScrapTypeKeys).size !== selectedScrapTypes.length) {
      throw new BadRequestException('Duplicate scrap types are not allowed.');
    }

    let selectedScrapTypeSnapshots: Array<{
      id?: string;
      code: string;
      name: string;
      imageUrl?: string | null;
      fallbackEmoji?: string;
      mappedProductIds?: string[];
    }> = [];

    if (selectedScrapTypes.length > 0) {
      if (this.scrapTypesService) {
        const resolved = await this.scrapTypesService.resolveActiveByCodes(selectedScrapTypes);
        const byCode = new Map(resolved.map((item) => [normalizeScrapTypeCode(item.code), item]));
        const missingCodes = selectedScrapTypes.filter((code) => !byCode.has(normalizeScrapTypeCode(code)));
        if (missingCodes.length > 0) {
          throw new BadRequestException('One or more selected scrap types are unavailable. Please refresh and try again.');
        }
        selectedScrapTypeSnapshots = selectedScrapTypes.map((code) => {
          const item = byCode.get(normalizeScrapTypeCode(code))!;
          return {
            id: item.id,
            code: item.code,
            name: item.name,
            imageUrl: item.imageUrl ?? null,
            fallbackEmoji: item.fallbackEmoji || '♻️',
            mappedProductIds: item.resolvedProductIds || [],
          };
        });
        selectedScrapTypes = selectedScrapTypeSnapshots.map((snapshot) => snapshot.code);
      } else {
        const byCode = new Map(INITIAL_SCRAP_TYPES.map((item) => [normalizeScrapTypeCode(item.code), item]));
        if (selectedScrapTypes.some((code) => !byCode.has(normalizeScrapTypeCode(code)))) {
          throw new BadRequestException('Select valid scrap types.');
        }
        selectedScrapTypeSnapshots = selectedScrapTypes.map((code) => {
          const item = byCode.get(normalizeScrapTypeCode(code))!;
          return {
            code: item.code,
            name: item.name,
            imageUrl: null,
            fallbackEmoji: item.fallbackEmoji || '♻️',
            mappedProductIds: [],
          };
        });
        selectedScrapTypes = selectedScrapTypeSnapshots.map((snapshot) => snapshot.code);
      }
    }

    let categoryIds: string[] = [];
    if (dto.categoryIds?.length) {
      const activeCats = await this.catalogService.listCategories(true);
      const activeCatIdSet = new Set(activeCats.map((c) => c._id.toString()));
      categoryIds = dto.categoryIds.filter(
        (id) => isValidObjectId(id) && activeCatIdSet.has(String(id)),
      );
      if (categoryIds.length !== dto.categoryIds.length) {
        throw new BadRequestException('Select valid scrap categories.');
      }
    }

    if (!selectedScrapTypes.length && !categoryIds.length) {
      throw new BadRequestException('Please select at least one scrap type.');
    }

    const mappedProductIds = Array.from(new Set(selectedScrapTypeSnapshots.flatMap((item) => item.mappedProductIds || [])));
    const selectedMappedProducts = mappedProductIds.length
      ? (await this.catalogService.listProducts(undefined, true)).filter((product) => mappedProductIds.includes(product._id.toString()))
      : [];
    const exclusivelyPieceMapped = mappedProductIds.length > 0 && selectedMappedProducts.length === mappedProductIds.length &&
      selectedMappedProducts.every((product) => (product.pricingModel ?? 'FIXED_PER_KG') !== 'FIXED_PER_KG');
    const validPieceEstimate = Number.isSafeInteger(dto.estimatedPieceCount) && dto.estimatedPieceCount! > 0 && dto.estimatedPieceCount! <= 100000;
    if (!weightRange && !(exclusivelyPieceMapped && validPieceEstimate)) {
      throw new BadRequestException('Select an estimated weight range, or provide a positive piece estimate for piece-only mapped scrap types.');
    }
    if (dto.estimatedPieceCount !== undefined && (!exclusivelyPieceMapped || !validPieceEstimate)) {
      throw new BadRequestException('A positive whole-number piece estimate is allowed only for scrap types mapped exclusively to piece-priced products.');
    }

    // New clients submit material IDs. Older APKs remain compatible with category-only requests.
    // Never trust the displayed client rate: eligibility and an active authoritative rate are checked now.
    let requestedProductIds: string[] = [];
    if (dto.productIds?.length) {
      requestedProductIds = Array.from(new Set(dto.productIds.map(String)));
      if (!requestedProductIds.length || requestedProductIds.length !== dto.productIds.length) {
        throw new BadRequestException('Select valid scrap materials.');
      }
      const [activeProducts, activeRates] = await Promise.all([
        this.catalogService.listProducts(undefined, true),
        this.catalogService.getActiveRates(),
      ]);
      const productMap = new Map(activeProducts.map((product) => [product._id.toString(), product]));
      const ratedProductIds = new Set(activeRates.map((rate) => rate.productId.toString()));
      const selectedCategoryIds = new Set(categoryIds.map(String));
      const invalid = requestedProductIds.some((id) => {
        const product = productMap.get(id);
        return !product || !ratedProductIds.has(id) || !selectedCategoryIds.has(product.categoryId.toString());
      });
      if (invalid) throw new BadRequestException('One or more scrap materials are no longer available. Refresh the catalog and try again.');
    }

    // Optional photos of the scrap: only links to our own Cloudinary account are accepted.
    const photoUrls = Array.from(new Set(dto.photoUrls ?? []));
    if (photoUrls.length > MAX_PICKUP_PHOTOS || !photoUrls.every((url) => isTrustedPhotoUrl(url))) {
      throw new BadRequestException(
        `Photos must be uploaded through the app (at most ${MAX_PICKUP_PHOTOS}). Please remove them and try again.`,
      );
    }

    const customerUpiId = dto.settlementPreference === SettlementPreference.UPI ? dto.upiId?.trim() : null;
    if (dto.settlementPreference === SettlementPreference.UPI && !customerUpiId) {
      throw new BadRequestException('Enter a valid UPI ID before booking a UPI pickup.');
    }
    const donationRecipientId = null;

    const pickupCode = await this.sequenceService.generatePickupCode(
      async (code) => !!(await this.pickupModel.exists({ pickupCode: code })),
    );

    if (!this.transactionRunner) throw new ServiceUnavailableException('Pickup booking transactions are unavailable.');
    const resultPickup = await this.transactionRunner.runInTransaction(async (session) => {
    if (!session) throw new ServiceUnavailableException('Pickup booking transactions are unavailable.');
    // Serialize booking against Admin catalog mutations, then verify the exact
    // range revision again inside the booking transaction before snapshotting.
    await this.weightRangeModel.db.collection('appsettings').findOneAndUpdate(
      { key: 'catalogConfigurationMutationLock' },
      { $inc: { value: 1 } },
      { upsert: true, session, returnDocument: 'after' },
    );
    const currentSlot = await this.slotModel.findById(dto.timeSlotId).session(session);
    if (!currentSlot || !currentSlot.isActive || currentSlot.isArchived) {
      throw new BadRequestException('The selected time slot changed. Refresh availability and choose another slot.');
    }
    slot = currentSlot;
    const currentWeightRange = dto.estimatedWeightRangeId
      ? await this.weightRangeModel.findById(dto.estimatedWeightRangeId).session(session)
      : null;
    if (dto.estimatedWeightRangeId && (!currentWeightRange || dto.estimatedWeightRangeRevision == null || !matchesActiveWeightRangeRevision(currentWeightRange, dto.estimatedWeightRangeRevision))) {
      throw new BadRequestException('Available weight ranges changed. Refresh the catalog and select a range again.');
    }
    weightRange = currentWeightRange;
    // A shared counter write serializes booking attempts for this date and slot.
    await this.sequenceService.getNextSequence(`pickup-slot:${dto.scheduledDate}:${slot._id.toString()}`, 0, session);
    const bookedCount = await this.pickupModel.countDocuments({
      scheduledDate: dto.scheduledDate,
      timeSlotId: slot._id.toString(),
      status: { $nin: [PickupStatus.CANCELLED, PickupStatus.FAILED] },
    }).session(session);
    if (bookedCount >= slot.maxPickups) throw new BadRequestException('Selected time slot is fully booked for this date. Please choose another slot.');
    const [pickup] = await this.pickupModel.create([{
      pickupCode,
      divisionId: division?._id?.toString() || null,
      pickupSize: dto.pickupSize ?? null,
      customerId,
      addressSnapshot: {
        line1: address.line1,
        line2: address.line2 || '',
        houseNumber: address.houseNumber || '',
        city: address.city,
        state: address.state,
        pincode: address.pincode,
        location: address.location,
        landmark: address.landmark || null,
      },
      scheduledDate: dto.scheduledDate,
      timeSlotId: slot._id.toString(),
      timeSlotSnapshot: {
        startTime: slot.startTime,
        endTime: slot.endTime,
        displayLabel: slot.displayLabel,
      },
      estimatedWeightRangeId: weightRange?._id?.toString() ?? null,
      estimatedWeightSnapshot: weightRange ? snapshotWeightRange(weightRange) : null,
      estimatedPieceCount: dto.estimatedPieceCount ?? null,
      categories: categoryIds,
      selectedScrapTypes,
      selectedScrapTypeSnapshots,
      requestedProducts: requestedProductIds,
      settlementPreference: dto.settlementPreference,
      customerUpiId,
      donationRecipientId,
      status: PickupStatus.REQUESTED,
      preparation: {
        tools: dto.tools || [],
        remarks: dto.remarks || '',
      },
      photos: photoUrls.map((fileUrl) => ({ fileUrl, uploadedAt: new Date() })),
      timestamps: {
        requestedAt: new Date(),
      },
    }], { session, ordered: true });

    // 1. Classification (Context Addendum 1)
    let orderMeta: {
      orderType: 'BULK' | 'WEEKLY';
      limitKgApplied: number;
      rangeMinKg: number;
      rangeMaxKg: number;
      decidedAt: Date;
    } = {
      orderType: 'BULK',
      limitKgApplied: 10,
      rangeMinKg: (weightRange?.minGrams || 0) / 1000,
      rangeMaxKg: (weightRange?.maxGrams || 0) / 1000,
      decidedAt: new Date(),
    };

    if (this.classificationService && weightRange) {
      orderMeta = await this.classificationService.classify({
        minGrams: weightRange.minGrams,
        maxGrams: weightRange.maxGrams,
      });
    }

    pickup.orderMeta = orderMeta;
    // Manual dispatch for now (weekly auto-routing is a future upgrade).
    // Customer slot is stored; admin accepts + assigns any available employee.
    pickup.unassigned = true;
    pickup.needsAdminReview = true;
    await pickup.save({ session });

    const scheduledPickup: PickupDocument = await this.stateMachine.transition({
      pickup,
      toStatus: PickupStatus.SCHEDULED,
      actor: actor ?? { userId: customerId, role: 'SYSTEM', name: 'System Scheduler' },
      payload: {
        bookedSlot: slot.displayLabel,
        scheduledDate: dto.scheduledDate,
        awaitAdminAssign: true,
        orderType: orderMeta.orderType,
      },
      session,
    });

    if (this.outboxService) {
      await this.outboxService.createEvent('pickup.requested', {
        pickupId: scheduledPickup._id.toString(),
        pickupCode: scheduledPickup.pickupCode,
        customerId: scheduledPickup.customerId,
        scheduledDate: scheduledPickup.scheduledDate,
        timeSlotId: scheduledPickup.timeSlotId,
        orderType: orderMeta.orderType,
        pincode: scheduledPickup.addressSnapshot?.pincode,
      }, session);
    }
    return scheduledPickup;
    });
    return resultPickup;
  }

  async updatePreparation(
    pickupId: string,
    customerId: string,
    dto: UpdatePreparationDto,
  ): Promise<PickupDocument> {
    if (!isValidObjectId(pickupId)) throw new BadRequestException('Invalid pickup ID');
    const allowedTools = ['Cutting Tools', 'Ladder', 'Rope / Ties', 'Trolley', 'Gloves'];
    if (dto.tools !== undefined && (!Array.isArray(dto.tools) || dto.tools.length > 5 || dto.tools.some(tool => !allowedTools.includes(tool)))) throw new BadRequestException('Invalid pickup requirements');
    if (dto.remarks !== undefined && (typeof dto.remarks !== 'string' || dto.remarks.length > 300)) throw new BadRequestException('Remarks must be at most 300 characters');
    const update = async (session?: any) => {
      const query = this.pickupModel.findOne({ _id: pickupId, customerId });
      const pickup = await (session ? query.session(session) : query);
      if (!pickup) throw new NotFoundException('Pickup not found');
      if (![PickupStatus.REQUESTED, PickupStatus.SCHEDULED, PickupStatus.ASSIGNED, PickupStatus.ON_THE_WAY, PickupStatus.ARRIVED, PickupStatus.VERIFIED].includes(pickup.status)) throw new BadRequestException('Pickup instructions can no longer be changed');
      const before = { tools: [...(pickup.preparation?.tools || [])], remarks: pickup.preparation?.remarks || '' };
      if (!pickup.preparation) pickup.preparation = { tools: [], remarks: '' };
      if (dto.tools !== undefined) pickup.preparation.tools = Array.from(new Set(dto.tools));
      if (dto.remarks !== undefined) pickup.preparation.remarks = dto.remarks;
      if (dto.photoUrls?.length) {
        if (pickup.photos.length + dto.photoUrls.length > MAX_PICKUP_PHOTOS || !dto.photoUrls.every(isTrustedPhotoUrl)) throw new BadRequestException('Invalid pickup photos');
        pickup.photos.push(...dto.photoUrls.map(fileUrl => ({ fileUrl, uploadedAt: new Date() })));
      }
      await pickup.save(session ? { session } : undefined);
      if (this.pickupEventModel && (JSON.stringify(before) !== JSON.stringify(pickup.preparation) || dto.photoUrls?.length)) {
        await this.pickupEventModel.create([{
          pickupId: pickup._id.toString(), eventType: 'PREPARATION_UPDATED', fromStatus: pickup.status, toStatus: pickup.status,
          actor: { userId: customerId, role: UserRole.CUSTOMER }, payload: { before, after: { tools: [...pickup.preparation.tools], remarks: pickup.preparation.remarks } },
        }], session ? { session, ordered: true } : { ordered: true });
      }
      return pickup;
    };
    return this.transactionRunner ? this.transactionRunner.runInTransaction(session => update(session)) : update();
  }

  async reschedulePickup(
    pickupId: string,
    customerId: string,
    dto: ReschedulePickupDto,
  ): Promise<PickupDocument> {
    const pickup = await this.pickupModel.findOne({ _id: pickupId, customerId });
    if (!pickup) {
      throw new NotFoundException('Pickup not found');
    }
    return this.applyReschedule(pickup, dto, 'CUSTOMER');
  }

  /** Admin can move a pending order to another date/slot when no employee is free. */
  async adminReschedulePickup(
    pickupId: string,
    adminUserId: string,
    dto: ReschedulePickupDto,
  ): Promise<PickupDocument> {
    const pickup = await this.pickupModel.findById(pickupId);
    if (!pickup) {
      throw new NotFoundException('Pickup not found');
    }
    return this.applyReschedule(pickup, dto, 'ADMIN', adminUserId);
  }

  private async applyReschedule(
    pickup: PickupDocument,
    dto: ReschedulePickupDto,
    actor: 'CUSTOMER' | 'ADMIN',
    adminUserId?: string,
  ): Promise<PickupDocument> {
    const lockedStatuses = [
      PickupStatus.ON_THE_WAY,
      PickupStatus.ARRIVED,
      PickupStatus.VERIFIED,
      PickupStatus.IN_PROGRESS,
      PickupStatus.SETTLED,
      PickupStatus.COMPLETED,
      PickupStatus.CANCELLED,
      PickupStatus.FAILED,
    ];
    if (lockedStatuses.includes(pickup.status)) {
      throw new BadRequestException(`Cannot reschedule pickup in ${pickup.status} status`);
    }

    if (!this.transactionRunner || !this.settingsService || !this.holidayService) throw new ServiceUnavailableException('Pickup scheduling is unavailable.');
    const requested = new Date(`${dto.scheduledDate}T00:00:00.000Z`);
    if (Number.isNaN(requested.getTime()) || requested.toISOString().slice(0, 10) !== dto.scheduledDate) throw new BadRequestException('Select a valid pickup date.');
    const todayIst = new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
    if (dto.scheduledDate < todayIst) {
      throw new BadRequestException('Cannot reschedule a pickup to a past date.');
    }
    if (!(await this.settingsService.getWorkingDays()).includes(requested.getUTCDay() || 7)) throw new BadRequestException('Pickup service is closed on the selected day.');
    const division = this.divisionService ? await this.divisionService.findDivisionForAddress(pickup.addressSnapshot) : null;
    if (await this.holidayService.isHoliday(dto.scheduledDate, undefined, division?._id?.toString())) throw new BadRequestException('Pickup service is closed on the selected holiday.');
    const slotId = dto.timeSlotId || String(pickup.timeSlotId);
    if (!isValidObjectId(slotId)) throw new BadRequestException('Select a valid pickup time slot.');
    return this.transactionRunner.runInTransaction(async (session) => {
    if (!session) throw new ServiceUnavailableException('Pickup scheduling is unavailable.');
    await this.sequenceService.getNextSequence(`pickup-slot:${dto.scheduledDate}:${slotId}`, 0, session);
    const latest = await this.pickupModel.findById(pickup._id).session(session);
    if (!latest) throw new NotFoundException('Pickup not found');
    if (lockedStatuses.includes(latest.status)) throw new BadRequestException(`Cannot reschedule pickup in ${latest.status} status`);
    if (actor === 'CUSTOMER' && String(latest.customerId) !== String(pickup.customerId)) throw new ForbiddenException('Access denied');
    if (!dto.timeSlotId && String(latest.timeSlotId) !== slotId) throw new BadRequestException('Pickup slot changed. Please refresh and try again.');
    pickup = latest;
    const slot = await this.slotModel.findById(slotId).session(session);
    if (!slot || !slot.isActive) throw new BadRequestException('Select an available pickup time slot.');
    const booked = await this.pickupModel.countDocuments({ _id: { $ne: pickup._id }, scheduledDate: dto.scheduledDate, timeSlotId: slotId, status: { $nin: [PickupStatus.CANCELLED, PickupStatus.FAILED] } }).session(session);
    if (booked >= slot.maxPickups) throw new BadRequestException('Selected time slot is fully booked for this date. Please choose another slot.');
    if (pickup.assignment?.employeeProfileId) {
      const dailyLimit = maxPickupsPerEmployeePerDay();
      const empCount = await this.pickupModel.countDocuments({
        _id: { $ne: pickup._id },
        'assignment.employeeProfileId': pickup.assignment.employeeProfileId,
        scheduledDate: dto.scheduledDate,
        status: { $nin: [PickupStatus.CANCELLED, PickupStatus.FAILED] },
      }).session(session);
      if (empCount >= dailyLimit) {
        throw new BadRequestException(`Assigned employee has reached the daily capacity of ${dailyLimit} pickups on ${dto.scheduledDate}. Please reassign or choose another date.`);
      }
    }

    pickup.scheduledDate = dto.scheduledDate;
    pickup.timeSlotId = slot._id.toString();
    pickup.timeSlotSnapshot = { startTime: slot.startTime, endTime: slot.endTime, displayLabel: slot.displayLabel };

    // Keep in queue for later assign after admin moves the slot
    if (
      pickup.status === PickupStatus.REQUESTED ||
      pickup.status === PickupStatus.SCHEDULED
    ) {
      pickup.unassigned = true;
      pickup.needsAdminReview = true;
    }

    if (!pickup.timestamps.scheduledAt) {
      pickup.timestamps.scheduledAt = new Date();
    }

    await pickup.save({ session });

    if (this.outboxService) {
      await this.outboxService.createEvent('pickup.status_changed', {
        pickupId: pickup._id.toString(),
        pickupCode: pickup.pickupCode,
        customerId: pickup.customerId.toString(),
        employeeUserId: (pickup.assignment as { employeeUserId?: string } | undefined)?.employeeUserId || undefined,
        status: pickup.status,
        scheduledDate: pickup.scheduledDate,
        timeSlot: pickup.timeSlotSnapshot?.displayLabel,
        action: 'RESCHEDULED',
        actor,
        adminUserId,
        reason: dto.reason || '',
      }, session);
    }

    return pickup;
    });
  }

  async updateCategories(
    pickupId: string,
    customerId: string,
    dto: UpdateCategoriesDto,
  ): Promise<PickupDocument> {
    const pickup = await this.pickupModel.findOne({ _id: pickupId, customerId });
    if (!pickup) {
      throw new NotFoundException('Pickup not found');
    }

    const lockedStatuses = [
      PickupStatus.VERIFIED,
      PickupStatus.IN_PROGRESS,
      PickupStatus.CUSTOMER_CONFIRMED,
      PickupStatus.CUSTOMER_CONFIRMED,
      PickupStatus.SETTLED,
      PickupStatus.COMPLETED,
      PickupStatus.CANCELLED,
      PickupStatus.FAILED,
    ];
    if (lockedStatuses.includes(pickup.status)) {
      throw new BadRequestException(`Cannot modify categories in ${pickup.status} status`);
    }

    const validCategoryIds = (dto.categoryIds || []).filter((id) => isValidObjectId(id));
    if (validCategoryIds.length > 0) {
      pickup.categories = validCategoryIds;
    }
    await pickup.save();
    return pickup;
  }

  async assignPickup(
    pickupId: string,
    adminUserId: string,
    dto: AssignPickupDto,
    _staffRole?: string,
  ): Promise<PickupDocument> {
    await (this.dispatchPermission ?? new ProductionDispatchPermission()).assertAllowed('assignment', { pickupId, adminUserId, employeeProfileId: dto.employeeProfileId });
    if (!this.transactionRunner) throw new ServiceUnavailableException('Pickup assignment transactions are unavailable.');
    return this.transactionRunner.runInTransaction(async (session) => {
    if (!session) throw new ServiceUnavailableException('Pickup assignment transactions are unavailable.');
    const initial = await this.pickupModel.findById(pickupId).session(session);
    if (!initial) throw new NotFoundException('Pickup not found');
    if (![PickupStatus.REQUESTED, PickupStatus.SCHEDULED].includes(initial.status) || initial.assignment?.employeeProfileId) {
      throw new BadRequestException(
        initial.assignment?.employeeProfileId
          ? 'Pickup is already assigned. Use reassignment to change the assigned employee.'
          : `Cannot assign pickup in ${initial.status} status. Only unassigned REQUESTED or SCHEDULED pickups can be assigned.`,
      );
    }
    // All assignments for an employee/day contend on the same transactional lock.
    await this.sequenceService.getNextSequence(`employee-assignment:${dto.employeeProfileId}:${initial.scheduledDate}`, 0, session);
    const pickup = await this.pickupModel.findById(pickupId).session(session);
    if (!pickup) {
      throw new NotFoundException('Pickup not found');
    }
    if (![PickupStatus.REQUESTED, PickupStatus.SCHEDULED].includes(pickup.status) || pickup.assignment?.employeeProfileId) {
      throw new BadRequestException(
        pickup.assignment?.employeeProfileId
          ? 'Pickup was already assigned by another session. Refresh and try again.'
          : `Pickup changed to ${pickup.status} status. Refresh and try again.`,
      );
    }

    const employee = await this.employeeProfileModel.findById(dto.employeeProfileId).session(session);
    if (!employee) {
      throw new NotFoundException('Employee profile not found');
    }
    if (employee.status !== EmployeeStatus.APPROVED) {
      throw new BadRequestException(
        `Cannot assign employee: status is ${employee.status}. Only APPROVED employees can be assigned.`,
      );
    }
    if (!employee.onDuty) throw new BadRequestException('Cannot assign employee: they are currently off duty.');
    if (!this.userModel) throw new ServiceUnavailableException('Employee account verification is unavailable.');
    const employeeAccount = await this.userModel.findById(employee.userId).session(session);
    if (!employeeAccount || employeeAccount.status !== UserStatus.ACTIVE || !employeeAccount.roles?.includes(UserRole.EMPLOYEE)) {
      throw new BadRequestException('Cannot assign employee: the linked employee account is not active.');
    }
    const pickupLocationId = pickup.divisionId && this.divisionService
      ? await this.divisionService.resolveOperationalDivisionId(String(pickup.divisionId), session)
      : String(pickup.divisionId || '');
    const employeeLocationId = employee.divisionId && this.divisionService
      ? await this.divisionService.resolveOperationalDivisionId(String(employee.divisionId), session)
      : String(employee.divisionId || '');
    if (!pickupLocationId || !employeeLocationId || pickupLocationId !== employeeLocationId) {
      throw new BadRequestException('The employee is allocated to a different Service Location.');
    }
    const activeDocs = await this.employeeDocModel.find({
      employeeProfileId: dto.employeeProfileId,
      isCurrent: true,
      status: DocumentStatus.VERIFIED,
    }).session(session);

    const now = new Date();
    const hasExpired = activeDocs.some((d) => d.expiresOn && d.expiresOn < now);
    if (hasExpired) {
      throw new BadRequestException('Cannot assign employee: one or more required documents have expired.');
    }

    // Manual assignment prevents a direct same-slot conflict without workload scoring.
    const alreadyInSlot = pickup.timeSlotId ? await this.pickupModel.findOne({
      _id: { $ne: pickup._id },
      'assignment.employeeProfileId': employee._id.toString(),
      scheduledDate: pickup.scheduledDate,
      timeSlotId: pickup.timeSlotId,
      status: {
        $in: [
          PickupStatus.ASSIGNED,
          PickupStatus.ON_THE_WAY,
          PickupStatus.ARRIVED,
          PickupStatus.VERIFIED,
          PickupStatus.IN_PROGRESS,
          PickupStatus.MEASURED,
          PickupStatus.SUMMARY_READY,
          PickupStatus.CUSTOMER_CONFIRMED,
          PickupStatus.PAYMENT_PENDING,
          PickupStatus.SETTLED,
          PickupStatus.OTP_VERIFIED,
          PickupStatus.INVOICED,
        ],
      },
    }).select('_id').session(session) : null;
    if (alreadyInSlot) {
      throw new BadRequestException(`${employee.fullName} already has a pickup in this time slot. Choose another employee or reschedule the pickup.`);
    }

    const vehicle = await this.validateManualAssignmentVehicle(pickup, dto.vehicleType, dto.vehicleNumber, session);
    pickup.assignment = {
      employeeProfileId: employee._id.toString(),
      employeeCode: employee.employeeCode,
      employeeName: employee.fullName,
      vehicleType: vehicle.vehicleType,
      vehicleNumber: vehicle.registrationNumber,
      assignedAt: now,
      assignedBy: adminUserId,
      method: 'ADMIN',
      notes: dto.notes?.trim() || null,
    };
    pickup.assignmentRevision = (pickup.assignmentRevision || 0) + 1;
    pickup.unassigned = false;

    if (process.env.ENABLE_EMPLOYEE_ONLINE_AUTHORIZATION === 'true') {
      if (!this.fundAuthorization) throw new ServiceUnavailableException('Online authorization service is unavailable.');
      await this.fundAuthorization.reserveAssignment(pickup, String(employee._id), adminUserId, session);
    }

    const assignedPickup = await this.stateMachine.transition({
      pickup,
      toStatus: PickupStatus.ASSIGNED,
      actor: { userId: adminUserId, role: UserRole.ADMIN, name: 'Operations Admin' },
      payload: {
        employeeCode: employee.employeeCode,
        employeeName: employee.fullName,
        vehicleNumber: vehicle.registrationNumber,
        notes: dto.notes?.trim() || undefined,
      },
      session,
    });

    if (this.outboxService) {
      await this.outboxService.createEvent('pickup.assigned', {
        pickupId: assignedPickup._id.toString(),
        pickupCode: assignedPickup.pickupCode,
        customerId: assignedPickup.customerId,
        employeeUserId: employee.userId,
        employeeProfileId: employee._id.toString(),
      }, session);
    }

    return assignedPickup;
    });
  }

  async unassignPickup(pickupId: string, adminUserId: string, reason: string): Promise<PickupDocument> {
    if (typeof reason !== 'string' || !reason.trim() || reason.trim().length > 300) throw new BadRequestException('A reason is required to remove an assignment.');
    await (this.dispatchPermission ?? new ProductionDispatchPermission()).assertAllowed('unassignment', { pickupId, adminUserId });
    if (!this.transactionRunner) throw new ServiceUnavailableException('Pickup assignment transactions are unavailable.');
    return this.transactionRunner.runInTransaction(async (session) => {
      if (!session) throw new ServiceUnavailableException('Pickup assignment transactions are unavailable.');
      const pickup = await this.pickupModel.findById(pickupId).session(session);
      if (!pickup) throw new NotFoundException('Pickup not found');
      if (pickup.status !== PickupStatus.ASSIGNED || !pickup.assignment?.employeeProfileId) throw new BadRequestException('Only an assigned pickup that has not started can be unassigned.');
      const previousEmployeeId = String(pickup.assignment.employeeProfileId);
      await this.sequenceService.getNextSequence(`employee-assignment:${previousEmployeeId}:${pickup.scheduledDate}`, 0, session);
      if (process.env.ENABLE_EMPLOYEE_ONLINE_AUTHORIZATION === 'true') {
        if (!this.fundAuthorization) throw new ServiceUnavailableException('Online authorization service is unavailable.');
        await this.fundAuthorization.releaseForPickup(pickup, adminUserId, reason.trim(), session);
      }
      pickup.assignment = null;
      pickup.assignmentRevision = (pickup.assignmentRevision || 0) + 1;
      pickup.unassigned = true;
      pickup.needsAdminReview = true;
      return this.stateMachine.transition({ pickup, toStatus: PickupStatus.SCHEDULED, actor: { userId: adminUserId, role: UserRole.ADMIN, name: 'Operations Admin' }, reason: reason.trim(), payload: { previousEmployeeProfileId: previousEmployeeId, action: 'UNASSIGNED' }, session });
    });
  }

  async reassignPickup(pickupId: string, adminUserId: string, dto: ReassignPickupDto): Promise<PickupDocument> {
    await (this.dispatchPermission ?? new ProductionDispatchPermission()).assertAllowed('reassignment', { pickupId, adminUserId, employeeProfileId: dto.employeeProfileId });
    if (!this.transactionRunner) throw new ServiceUnavailableException('Pickup assignment transactions are unavailable.');
    if (!dto.reason?.trim() || dto.reason.trim().length > 300) throw new BadRequestException('A reason of up to 300 characters is required.');

    return this.transactionRunner.runInTransaction(async (session) => {
      if (!session) throw new ServiceUnavailableException('Pickup assignment transactions are unavailable.');
      const initial = await this.pickupModel.findById(pickupId).session(session);
      if (!initial) throw new NotFoundException('Pickup not found');
      if (initial.status !== PickupStatus.ASSIGNED || !initial.assignment?.employeeProfileId) {
        throw new BadRequestException('Only an assigned pickup that has not started can be reassigned.');
      }

      const previousEmployeeId = String(initial.assignment.employeeProfileId);
      const nextEmployeeId = String(dto.employeeProfileId);
      if (!isValidObjectId(nextEmployeeId)) throw new BadRequestException('Employee profile ID is invalid.');
      if (previousEmployeeId === nextEmployeeId) throw new BadRequestException('Choose a different employee for reassignment.');

      // Lock both daily capacity buckets in the same order to avoid deadlocks on opposite reassignment requests.
      for (const employeeId of [previousEmployeeId, nextEmployeeId].sort()) {
        await this.sequenceService.getNextSequence(`employee-assignment:${employeeId}:${initial.scheduledDate}`, 0, session);
      }

      const pickup = await this.pickupModel.findById(pickupId).session(session);
      if (!pickup) throw new NotFoundException('Pickup not found');
      if (pickup.status !== PickupStatus.ASSIGNED || String(pickup.assignment?.employeeProfileId || '') !== previousEmployeeId) {
        throw new BadRequestException('Pickup assignment changed. Refresh and try again.');
      }

      const employee = await this.employeeProfileModel.findById(nextEmployeeId).session(session);
      if (!employee) throw new NotFoundException('Employee profile not found');
      if (employee.status !== EmployeeStatus.APPROVED) throw new BadRequestException(`Cannot assign employee: status is ${employee.status}. Only APPROVED employees can be assigned.`);
      if (!employee.onDuty) throw new BadRequestException('Cannot assign employee: they are currently off duty.');
      const pickupLocationId = pickup.divisionId && this.divisionService
        ? await this.divisionService.resolveOperationalDivisionId(String(pickup.divisionId), session)
        : String(pickup.divisionId || '');
      const employeeLocationId = employee.divisionId && this.divisionService
        ? await this.divisionService.resolveOperationalDivisionId(String(employee.divisionId), session)
        : String(employee.divisionId || '');
      if (!pickupLocationId || !employeeLocationId || pickupLocationId !== employeeLocationId) {
        throw new BadRequestException('The employee is allocated to a different Service Location.');
      }
      const activeDocs = await this.employeeDocModel.find({ employeeProfileId: nextEmployeeId, isCurrent: true, status: DocumentStatus.VERIFIED }).session(session);
      if (activeDocs.some((document) => document.expiresOn && document.expiresOn < new Date())) {
        throw new BadRequestException('Cannot assign employee: one or more required documents have expired.');
      }

      const activeStatuses = [PickupStatus.ASSIGNED, PickupStatus.ON_THE_WAY, PickupStatus.ARRIVED, PickupStatus.VERIFIED, PickupStatus.IN_PROGRESS, PickupStatus.MEASURED, PickupStatus.SUMMARY_READY, PickupStatus.CUSTOMER_CONFIRMED, PickupStatus.PAYMENT_PENDING, PickupStatus.SETTLED, PickupStatus.OTP_VERIFIED, PickupStatus.INVOICED, PickupStatus.COMPLETED];
      const alreadyThatDay = await this.pickupModel.countDocuments({
        _id: { $ne: pickup._id },
        'assignment.employeeProfileId': nextEmployeeId,
        scheduledDate: pickup.scheduledDate,
        status: { $in: activeStatuses },
      }).session(session);
      const dailyLimit = maxPickupsPerEmployeePerDay();
      if (alreadyThatDay >= dailyLimit) throw new BadRequestException(`${employee.fullName} already has ${alreadyThatDay} pickups on ${pickup.scheduledDate} (limit ${dailyLimit} per day). Choose another employee or reschedule the order.`);

      if (pickup.timeSlotId) {
        const slotBookings = await this.pickupModel.countDocuments({
          _id: { $ne: pickup._id },
          'assignment.employeeProfileId': nextEmployeeId,
          scheduledDate: pickup.scheduledDate,
          timeSlotId: pickup.timeSlotId,
          status: { $in: activeStatuses },
        }).session(session);
        if (slotBookings >= 2) {
          throw new BadRequestException(
            `${employee.fullName} already has ${slotBookings} pickups scheduled in this time slot on ${pickup.scheduledDate}. Choose another employee or reschedule the order.`,
          );
        }
      }

      const vehicle = await this.validateManualAssignmentVehicle(pickup, dto.vehicleType, dto.vehicleNumber, session);
      pickup.assignment = {
        employeeProfileId: employee._id.toString(),
        employeeCode: employee.employeeCode,
        employeeName: employee.fullName,
        vehicleType: vehicle.vehicleType,
        vehicleNumber: vehicle.registrationNumber,
        assignedAt: new Date(),
        assignedBy: adminUserId,
        method: 'ADMIN',
      };
      pickup.assignmentRevision = (pickup.assignmentRevision || 0) + 1;
      if (process.env.ENABLE_EMPLOYEE_ONLINE_AUTHORIZATION === 'true') {
        if (!this.fundAuthorization) throw new ServiceUnavailableException('Online authorization service is unavailable.');
        await this.fundAuthorization.releaseForPickup(initial, adminUserId, dto.reason.trim(), session);
        await this.fundAuthorization.reserveAssignment(pickup, nextEmployeeId, adminUserId, session);
      }
      await pickup.save({ session });
      if (!this.pickupEventModel) throw new ServiceUnavailableException('Pickup assignment history is unavailable.');
      await this.pickupEventModel.create([{
        pickupId: pickup._id.toString(), eventType: 'ASSIGNMENT_REASSIGNED', fromStatus: PickupStatus.ASSIGNED, toStatus: PickupStatus.ASSIGNED,
        actor: { userId: adminUserId, role: UserRole.ADMIN, name: 'Operations Admin' },
        payload: {
          action: 'REASSIGNED', reason: dto.reason.trim(),
          previousEmployeeProfileId: previousEmployeeId, previousEmployeeName: initial.assignment.employeeName,
          employeeProfileId: employee._id.toString(), employeeName: employee.fullName, employeeCode: employee.employeeCode,
          vehicleNumber: vehicle.registrationNumber,
        },
      }], { session, ordered: true });
      if (this.outboxService) {
        await this.outboxService.createEvent('pickup.assigned', {
          pickupId: pickup._id.toString(), pickupCode: pickup.pickupCode, customerId: pickup.customerId,
          employeeUserId: employee.userId, employeeProfileId: employee._id.toString(),
          previousEmployeeProfileId: previousEmployeeId, reassigned: true,
        }, session);
      }
      return pickup;
    });
  }

  async acceptPickup(pickupId: string, employeeUserId: string): Promise<PickupDocument> {
    if (!this.transactionRunner || !this.pickupEventModel) throw new ServiceUnavailableException('Pickup activity recording is unavailable.');
    const eventModel = this.pickupEventModel;
    const employee = await this.employeeProfileModel.findOne({ userId: employeeUserId });
    if (!employee) throw new NotFoundException('Employee profile not found');
    return this.transactionRunner.runInTransaction(async (session) => {
      const pickup = await this.pickupModel.findById(pickupId).session(session);
      if (!pickup) throw new NotFoundException('Pickup not found');
      const assignment = pickup.assignment;
      if (pickup.status !== PickupStatus.ASSIGNED || !assignment || String(assignment.employeeProfileId) !== String(employee._id)) {
        throw new ForbiddenException('Only the currently assigned employee can accept an assigned pickup.');
      }
      if (this.divisionService) {
        const pickupLocation = await this.divisionService.resolveOperationalDivisionId(String(pickup.divisionId), session);
        const employeeLocation = await this.divisionService.resolveOperationalDivisionId(String(employee.divisionId), session);
        if (!pickupLocation || pickupLocation !== employeeLocation) throw new ForbiddenException('Pickup belongs to another Service Location.');
      }
      if (assignment.acceptedAt) return pickup;
      const acceptedAt = new Date();
      assignment.acceptedAt = acceptedAt;
      await pickup.save({ session });
      await eventModel.create([{
        pickupId: String(pickup._id), eventType: 'PICKUP_ACCEPTED', fromStatus: PickupStatus.ASSIGNED, toStatus: PickupStatus.ASSIGNED,
        actor: { userId: employeeUserId, role: UserRole.EMPLOYEE, name: employee.fullName },
        payload: { employeeProfileId: String(employee._id), serviceLocationId: String(pickup.divisionId), source: 'EMPLOYEE_APP',
          assignmentResponseMs: assignment.assignedAt ? Math.max(0, acceptedAt.getTime() - new Date(assignment.assignedAt).getTime()) : null },
      }], { session, ordered: true });
      if (this.outboxService) await this.outboxService.createEvent('pickup.activity', { pickupId: String(pickup._id), customerId: String(pickup.customerId), eventType: 'PICKUP_ACCEPTED' }, session);
      return pickup;
    });
  }

  async startWeighing(pickupId: string, employeeUserId: string): Promise<PickupDocument> {
    if (!this.transactionRunner || !this.pickupEventModel) throw new ServiceUnavailableException('Pickup activity recording is unavailable.');
    const eventModel = this.pickupEventModel;
    const employee = await this.employeeProfileModel.findOne({ userId: employeeUserId });
    if (!employee) throw new NotFoundException('Employee profile not found');
    return this.transactionRunner.runInTransaction(async (session) => {
      const pickup = await this.pickupModel.findById(pickupId).session(session);
      if (!pickup) throw new NotFoundException('Pickup not found');
      if (String(pickup.assignment?.employeeProfileId || '') !== String(employee._id)) throw new ForbiddenException('Only the assigned employee can start weighing.');
      if (pickup.status !== PickupStatus.IN_PROGRESS) throw new BadRequestException('Weighing may start only during active collection.');
      await this.ensureRequestedDraftPurchaseLines(pickup, employeeUserId, session);
      if (pickup.timestamps?.weighingStartedAt) return pickup;
      pickup.set('timestamps.weighingStartedAt', new Date());
      await pickup.save({ session });
      await eventModel.create([{
        pickupId: String(pickup._id), eventType: 'WEIGHING_STARTED', fromStatus: pickup.status, toStatus: pickup.status,
        actor: { userId: employeeUserId, role: UserRole.EMPLOYEE, name: employee.fullName },
        payload: { employeeProfileId: String(employee._id), serviceLocationId: String(pickup.divisionId), source: 'EMPLOYEE_APP' },
      }], { session, ordered: true });
      if (this.outboxService) await this.outboxService.createEvent('pickup.activity', { pickupId: String(pickup._id), eventType: 'WEIGHING_STARTED' }, session);
      return pickup;
    });
  }

  private async ensureRequestedDraftPurchaseLines(pickup: PickupDocument, employeeUserId: string, session?: ClientSession): Promise<void> {
    const requested = [...new Set((pickup.requestedProducts || []).map(String))];
    if (!requested.length) return;
    const existingKeys = new Set((pickup.purchaseDraftLines || []).map((line) => line.idempotencyKey));
    // Older collections may already have a server-owned line for a customer request
    // under an employee or migrated idempotency key. Do not create a second line
    // merely because its key differs from the current customer-requested key.
    const existingRequestedProducts = new Set((pickup.purchaseDraftLines || [])
      .filter((line) => line.customerRequested)
      .map((line) => String(line.productId)));
    const products = await this.catalogService.listProducts(undefined, true);
    const byId = new Map(products.map((product) => [String(product._id), product]));
    let changed = false;
    for (const productId of requested) {
      const key = `customer-requested:${productId}`;
      if (existingKeys.has(key) || existingRequestedProducts.has(productId)) continue;
      const product = byId.get(productId);
      if (!product) continue; // An inactive historical request remains visible but cannot become a purchase line.
      pickup.purchaseDraftLines ??= [];
      const line: PickupDraftPurchaseLine = {
        lineItemId: randomUUID(), productId, createdByEmployeeUserId: employeeUserId,
        idempotencyKey: key, customerRequested: true, createdAt: new Date(), removedAt: null,
      };
      pickup.purchaseDraftLines.push(line);
      existingKeys.add(key);
      existingRequestedProducts.add(productId);
      changed = true;
    }
    if (changed) await pickup.save({ session });
  }

  async getDraftPurchaseLines(pickupId: string, employeeUserId: string) {
    const employee = await this.employeeProfileModel.findOne({ userId: employeeUserId });
    if (!employee) throw new NotFoundException('Employee profile not found.');
    const pickup = await this.pickupModel.findById(pickupId);
    if (!pickup) throw new NotFoundException('Pickup not found.');
    if (String(pickup.assignment?.employeeProfileId || '') !== String(employee._id)) throw new ForbiddenException('Only the assigned employee may access purchase lines.');
    if (![PickupStatus.IN_PROGRESS, PickupStatus.MEASURED, PickupStatus.SUMMARY_READY, PickupStatus.CUSTOMER_CONFIRMED].includes(pickup.status)) {
      throw new BadRequestException('Purchase lines are available only during collection and summary review.');
    }
    if (pickup.status === PickupStatus.IN_PROGRESS) await this.ensureRequestedDraftPurchaseLines(pickup, employeeUserId);
    return (pickup.purchaseDraftLines || []).map((line) => ({
      lineItemId: line.lineItemId,
      productId: line.productId ? String(line.productId) : null,
      idempotencyKey: line.idempotencyKey,
      customerRequested: line.customerRequested,
      createdAt: line.createdAt,
      removedAt: line.removedAt ?? null,
      pieceIds: line.pieceIds || [],
      isCustom: Boolean(line.isCustom),
      categoryName: line.categoryName ?? null,
      productName: line.productName ?? null,
      measurementType: line.measurementType ?? null,
      quantity: line.quantity ?? null,
      manualRatePaise: line.manualRatePaise ?? null,
      amountPaise: line.amountPaise ?? null,
    }));
  }

  async setPurchaseLinePieceCount(pickupId: string, employeeUserId: string, lineItemId: string, pieceCount: number) {
    if (!this.scrapPhotoEvidence) throw new ServiceUnavailableException('Piece evidence service is unavailable.');
    const employee = await this.employeeProfileModel.findOne({ userId: employeeUserId });
    if (!employee) throw new NotFoundException('Employee profile not found.');
    const pickup = await this.pickupModel.findById(pickupId);
    if (!pickup) throw new NotFoundException('Pickup not found.');
    const line = (pickup.purchaseDraftLines || []).find((entry) => entry.lineItemId === lineItemId && !entry.removedAt);
    if (!line) throw new NotFoundException('Active purchase line not found.');
    const isCustomPiece = Boolean((line as any).isCustom && (line as any).measurementType === 'PIECE');
    if (!isCustomPiece) {
      const product = (await this.catalogService.listProducts(undefined, true)).find((entry) => String(entry._id) === String(line.productId));
      if (!product || product.pricingModel === 'FIXED_PER_KG') throw new BadRequestException('Piece slots are available only for active PIECE products.');
    }
    await this.editablePurchaseRevision(pickup, String(employee._id));
    return this.scrapPhotoEvidence.setPieceSlots({ pickupId, lineItemId, employeeId: employeeUserId, pieceCount });
  }

  /** Compare and swap the persisted review state before any employee mutation. */
  private async editablePurchaseRevision(pickup: PickupDocument, employeeProfileId: string): Promise<PickupDocument> {
    if (String(pickup.assignment?.employeeProfileId || '') !== employeeProfileId) {
      throw new ForbiddenException('Only the assigned employee may edit this collection.');
    }
    if (pickup.status === PickupStatus.IN_PROGRESS) return pickup;
    if (![PickupStatus.MEASURED, PickupStatus.SUMMARY_READY].includes(pickup.status)) {
      throw new ConflictException('Purchase lines can be added only during active collection.');
    }
    const snapshot = pickup.status === PickupStatus.SUMMARY_READY && pickup.confirmation?.summaryHash
      ? { revisionVersion: pickup.collectionSession?.revisionVersion || 1,
          summaryVersion: pickup.summaryVersion || 0, summaryHash: pickup.confirmation.summaryHash,
          items: JSON.parse(JSON.stringify(pickup.items)) as PickupItem[],
          totals: JSON.parse(JSON.stringify(pickup.totals)) as typeof pickup.totals, savedAt: new Date() }
      : null;
    const update: Record<string, unknown> = {
      $set: { status: PickupStatus.IN_PROGRESS, 'confirmation.summaryHash': null,
        'timestamps.reviewStartedAt': null, 'timestamps.reviewStartedSummaryHash': null,
        collectionSession: { ...(pickup.collectionSession ? JSON.parse(JSON.stringify(pickup.collectionSession)) : {}),
          revisionVersion: (pickup.collectionSession?.revisionVersion || 1) + 1 } },
      $inc: { __v: 1 },
    };
    if (snapshot) update.$push = { reviewSnapshots: snapshot };
    const transition = async (session?: ClientSession) => {
      const reopened = await this.pickupModel.findOneAndUpdate({ _id: pickup._id,
        status: pickup.status, __v: pickup.__v ?? 0,
        'assignment.employeeProfileId': employeeProfileId,
        'confirmation.confirmedAt': null }, update, { new: true, ...(session ? { session } : {}) });
      if (reopened && this.outboxService) await this.outboxService.createEvent('pickup.status_changed', {
        pickupId: String(reopened._id), pickupCode: reopened.pickupCode, customerId: reopened.customerId,
        fromStatus: pickup.status, toStatus: PickupStatus.IN_PROGRESS, actorRole: UserRole.EMPLOYEE,
        revisionVersion: reopened.collectionSession?.revisionVersion,
      }, session);
      return reopened;
    };
    const reopened = this.transactionRunner && this.outboxService
      ? await this.transactionRunner.runInTransaction((session) => transition(session))
      : await transition();
    if (reopened) return reopened;
    const current = await this.pickupModel.findById(pickup._id);
    if (!current) throw new NotFoundException('Pickup not found.');
    if (String(current.assignment?.employeeProfileId || '') !== employeeProfileId) throw new ForbiddenException('Pickup assignment changed.');
    if (current.status === PickupStatus.IN_PROGRESS) return current;
    throw new ConflictException('Collection changed while reopening. Reload its latest revision.');
  }

  async createDraftPurchaseLine(pickupId: string, employeeUserId: string, dto: CreateDraftPurchaseLineDto) {
    const key = dto.idempotencyKey.trim();
    if (!key || key.length > 160 || key.startsWith('customer-requested:')) throw new BadRequestException('A valid employee request idempotency key is required.');
    const employee = await this.employeeProfileModel.findOne({ userId: employeeUserId });
    if (!employee) throw new NotFoundException('Employee profile not found.');
    const pickup = await this.pickupModel.findById(pickupId);
    if (!pickup) throw new NotFoundException('Pickup not found.');
    if (String(pickup.assignment?.employeeProfileId || '') !== String(employee._id)) throw new ForbiddenException('Only the assigned employee may add purchase lines.');
    if (![PickupStatus.IN_PROGRESS, PickupStatus.MEASURED, PickupStatus.SUMMARY_READY].includes(pickup.status)) throw new BadRequestException('Purchase lines can be added only during active collection.');
    const prior = (pickup.purchaseDraftLines || []).find((line) => line.idempotencyKey === key);
    if (prior) {
      if (String(prior.productId) !== dto.productId) throw new ConflictException('This idempotency key is already bound to another product.');
      if (prior.removedAt) throw new ConflictException('This purchase line was removed; create a new line with a new idempotency key.');
      return { lineItemId: prior.lineItemId, productId: String(prior.productId), customerRequested: prior.customerRequested, createdAt: prior.createdAt };
    }
    const product = (await this.catalogService.listProducts(undefined, true)).find((candidate) => String(candidate._id) === dto.productId);
    if (!product) throw new BadRequestException('Selected scrap product is inactive or unavailable.');
    const editable = await this.editablePurchaseRevision(pickup, String(employee._id));
    const line = { lineItemId: randomUUID(), productId: String(product._id), createdByEmployeeUserId: employeeUserId,
      idempotencyKey: key, customerRequested: false, createdAt: new Date(), removedAt: null };
    const result = await this.pickupModel.updateOne({
      _id: pickupId, status: PickupStatus.IN_PROGRESS, __v: editable.__v ?? 0,
      'assignment.employeeProfileId': String(employee._id),
      purchaseDraftLines: { $not: { $elemMatch: { idempotencyKey: key } } },
    }, { $push: { purchaseDraftLines: line }, $inc: { __v: 1 } });
    if (!result.modifiedCount) {
      const current = await this.pickupModel.findById(pickupId);
      if (!current) throw new NotFoundException('Pickup not found.');
      if (String(current.assignment?.employeeProfileId || '') !== String(employee._id)) throw new ForbiddenException('Pickup assignment changed.');
      const concurrent = (current.purchaseDraftLines || []).find((candidate) => candidate.idempotencyKey === key);
      if (concurrent && String(concurrent.productId) === dto.productId && !concurrent.removedAt) {
        return { lineItemId: concurrent.lineItemId, productId: String(concurrent.productId), customerRequested: concurrent.customerRequested, createdAt: concurrent.createdAt };
      }
      throw new ConflictException('Pickup changed while adding the purchase line. Refresh and retry with the same idempotency key.');
    }
    return { lineItemId: line.lineItemId, productId: line.productId, customerRequested: false, createdAt: line.createdAt };
  }

  async createCustomPurchaseLine(pickupId: string, employeeUserId: string, dto: CreateCustomPurchaseLineDto) {
    const key = dto.idempotencyKey.trim();
    if (!key || key.length > 160) throw new BadRequestException('A valid idempotency key is required.');
    const productName = dto.productName.trim();
    if (productName.length < 2) throw new BadRequestException('Product name must be at least 2 characters.');
    if (dto.measurementType === 'PIECE' && !Number.isInteger(dto.quantity)) {
      throw new BadRequestException('Piece quantity must be a whole integer.');
    }

    const employee = await this.employeeProfileModel.findOne({ userId: employeeUserId });
    if (!employee) throw new NotFoundException('Employee profile not found.');
    const pickup = await this.pickupModel.findById(pickupId);
    if (!pickup) throw new NotFoundException('Pickup not found.');
    if (String(pickup.assignment?.employeeProfileId || '') !== String(employee._id)) {
      throw new ForbiddenException('Only the assigned employee may add purchase lines.');
    }
    if (![PickupStatus.IN_PROGRESS, PickupStatus.MEASURED, PickupStatus.SUMMARY_READY].includes(pickup.status)) {
      throw new BadRequestException('Purchase lines can be added only during active collection.');
    }

    const prior = (pickup.purchaseDraftLines || []).find((line: any) => line.idempotencyKey === key);
    if (prior) {
      if ((prior as any).removedAt) throw new ConflictException('This custom line was removed; use a new idempotency key.');
      return prior;
    }

    const amountPaise = Math.round(dto.quantity * dto.manualRatePaise);
    const editable = await this.editablePurchaseRevision(pickup, String(employee._id));
    const line: any = {
      lineItemId: randomUUID(),
      isCustom: true,
      categoryName: 'Others',
      productName,
      measurementType: dto.measurementType,
      quantity: dto.quantity,
      manualRatePaise: dto.manualRatePaise,
      amountPaise,
      createdByEmployeeUserId: employeeUserId,
      idempotencyKey: key,
      customerRequested: false,
      ...(dto.measurementType === 'PIECE' ? { pieceIds: Array.from({ length: dto.quantity }, () => randomUUID()) } : {}),
      createdAt: new Date(),
      removedAt: null,
    };

    const result = await this.pickupModel.updateOne(
      {
        _id: pickupId,
        __v: editable.__v ?? 0,
        'assignment.employeeProfileId': String(employee._id),
        purchaseDraftLines: { $not: { $elemMatch: { idempotencyKey: key } } },
      },
      { $push: { purchaseDraftLines: line }, $inc: { __v: 1 } },
    );
    if (!result.modifiedCount) {
      throw new ConflictException('Pickup changed while adding custom purchase line. Refresh and retry.');
    }
    return line;
  }

  async updateCustomPurchaseLine(
    pickupId: string,
    employeeUserId: string,
    lineItemId: string,
    dto: Partial<CreateCustomPurchaseLineDto>,
  ) {
    const employee = await this.employeeProfileModel.findOne({ userId: employeeUserId });
    if (!employee) throw new NotFoundException('Employee profile not found.');
    const pickup = await this.pickupModel.findById(pickupId);
    if (!pickup) throw new NotFoundException('Pickup not found.');
    if (String(pickup.assignment?.employeeProfileId || '') !== String(employee._id)) {
      throw new ForbiddenException('Only the assigned employee may update purchase lines.');
    }
    if (![PickupStatus.IN_PROGRESS, PickupStatus.MEASURED, PickupStatus.SUMMARY_READY].includes(pickup.status)) {
      throw new BadRequestException('Purchase lines can be updated only during active collection.');
    }

    const existing = (pickup.purchaseDraftLines || []).find(
      (l: any) => l.lineItemId === lineItemId && l.isCustom && !l.removedAt,
    ) as any;
    if (!existing) throw new NotFoundException('Custom purchase line not found.');

    const productName = dto.productName !== undefined ? dto.productName.trim() : existing.productName;
    if (!productName || productName.length < 2) throw new BadRequestException('Product name must be at least 2 characters.');
    const measurementType = dto.measurementType ?? existing.measurementType;
    const quantity = dto.quantity !== undefined ? dto.quantity : existing.quantity;
    if (typeof quantity !== 'number' || quantity <= 0) throw new BadRequestException('Quantity must be positive.');
    if (measurementType === 'PIECE' && !Number.isInteger(quantity)) {
      throw new BadRequestException('Piece quantity must be a whole integer.');
    }
    const manualRatePaise = dto.manualRatePaise !== undefined ? dto.manualRatePaise : existing.manualRatePaise;
    if (!Number.isInteger(manualRatePaise) || manualRatePaise < 1) {
      throw new BadRequestException('Manual rate must be a positive integer in paise.');
    }
    const amountPaise = Math.round(quantity * manualRatePaise);

    const editable = await this.editablePurchaseRevision(pickup, String(employee._id));
    const res = await this.pickupModel.updateOne(
      {
        _id: pickupId,
        __v: editable.__v ?? 0,
        'assignment.employeeProfileId': String(employee._id),
        'purchaseDraftLines.lineItemId': lineItemId,
      },
      {
        $set: {
          'purchaseDraftLines.$.productName': productName,
          'purchaseDraftLines.$.measurementType': measurementType,
          'purchaseDraftLines.$.quantity': quantity,
          'purchaseDraftLines.$.manualRatePaise': manualRatePaise,
          'purchaseDraftLines.$.amountPaise': amountPaise,
        },
        $inc: { __v: 1 },
      },
    );
    if (!res.modifiedCount) {
      throw new ConflictException('Pickup changed while updating custom purchase line. Refresh and retry.');
    }
    let pieceIds: string[] | undefined = Array.isArray(existing.pieceIds) ? existing.pieceIds : undefined;
    if (this.scrapPhotoEvidence) {
      if (measurementType === 'PIECE' && (quantity !== existing.quantity || existing.measurementType !== 'PIECE' || !existing.pieceIds?.length)) {
        const synced = await this.scrapPhotoEvidence.setPieceSlots({ pickupId, lineItemId, employeeId: employeeUserId, pieceCount: quantity });
        pieceIds = synced.pieceIds;
      } else if (measurementType === 'KG' && existing.pieceIds?.length) {
        await this.scrapPhotoEvidence.setPieceSlots({ pickupId, lineItemId, employeeId: employeeUserId, pieceCount: 0 });
        pieceIds = [];
      }
    }
    return { lineItemId, isCustom: true, categoryName: 'Others', productName, measurementType, quantity, manualRatePaise, amountPaise, ...(pieceIds ? { pieceIds } : {}) };
  }

  async createDraftPurchaseLinesBatch(
    pickupId: string,
    employeeUserId: string,
    items: Array<{ productId: string; idempotencyKey: string }>,
  ) {
    if (!Array.isArray(items) || items.length === 0) return { items: [] };
    if (items.length > 50) throw new BadRequestException('Batch size cannot exceed 50 items.');
    const employee = await this.employeeProfileModel.findOne({ userId: employeeUserId });
    if (!employee) throw new NotFoundException('Employee profile not found.');
    const pickup = await this.pickupModel.findById(pickupId);
    if (!pickup) throw new NotFoundException('Pickup not found.');
    if (String(pickup.assignment?.employeeProfileId || '') !== String(employee._id)) {
      throw new ForbiddenException('Only the assigned employee may add purchase lines.');
    }
    if (![PickupStatus.IN_PROGRESS, PickupStatus.MEASURED, PickupStatus.SUMMARY_READY].includes(pickup.status)) {
      throw new BadRequestException('Purchase lines can be added only during active collection.');
    }
    const activeProducts = await this.catalogService.listProducts(undefined, true);
    const productById = new Map(activeProducts.map((p) => [String(p._id), p]));
    const existingByKey = new Map((pickup.purchaseDraftLines || []).map((l) => [l.idempotencyKey, l]));

    const results: Array<{ lineItemId: string; productId: string; idempotencyKey: string; customerRequested: boolean; createdAt: Date }> = [];
    const newLines: Array<{
      lineItemId: string;
      productId: string;
      createdByEmployeeUserId: string;
      idempotencyKey: string;
      customerRequested: boolean;
      createdAt: Date;
      removedAt: null;
    }> = [];

    for (const entry of items) {
      const key = String(entry.idempotencyKey || '').trim();
      if (!key || key.length > 160 || key.startsWith('customer-requested:')) {
        throw new BadRequestException('A valid employee request idempotency key is required.');
      }
      const prior = existingByKey.get(key);
      if (prior) {
        if (String(prior.productId) !== entry.productId) {
          throw new ConflictException('This idempotency key is already bound to another product.');
        }
        if (prior.removedAt) {
          throw new ConflictException('This purchase line was removed; create a new line with a new idempotency key.');
        }
        results.push({
          lineItemId: prior.lineItemId,
          productId: String(prior.productId),
          idempotencyKey: key,
          customerRequested: prior.customerRequested,
          createdAt: prior.createdAt,
        });
        continue;
      }
      const product = productById.get(entry.productId);
      if (!product) throw new BadRequestException('Selected scrap product is inactive or unavailable.');
      const line = {
        lineItemId: randomUUID(),
        productId: String(product._id),
        createdByEmployeeUserId: employeeUserId,
        idempotencyKey: key,
        customerRequested: false,
        createdAt: new Date(),
        removedAt: null,
      };
      newLines.push(line);
      existingByKey.set(key, line as never);
      results.push({
        lineItemId: line.lineItemId,
        productId: line.productId,
        idempotencyKey: key,
        customerRequested: false,
        createdAt: line.createdAt,
      });
    }

    if (newLines.length > 0) {
      const editable = await this.editablePurchaseRevision(pickup, String(employee._id));
      const newKeys = newLines.map((l) => l.idempotencyKey);
      const updateRes = await this.pickupModel.updateOne(
        {
          _id: pickupId,
          status: PickupStatus.IN_PROGRESS,
          __v: editable.__v ?? 0,
          'assignment.employeeProfileId': String(employee._id),
          purchaseDraftLines: { $not: { $elemMatch: { idempotencyKey: { $in: newKeys } } } },
        },
        {
          $push: { purchaseDraftLines: { $each: newLines } },
          $set: { status: PickupStatus.IN_PROGRESS, 'confirmation.summaryHash': null },
          $inc: { __v: 1 },
        },
      );
      if (!updateRes.modifiedCount) {
        const refreshed = await this.pickupModel.findById(pickupId);
        if (!refreshed) throw new NotFoundException('Pickup not found.');
        if (String(refreshed.assignment?.employeeProfileId || '') !== String(employee._id)) {
          throw new ForbiddenException('Pickup assignment changed.');
        }
        if (![PickupStatus.IN_PROGRESS, PickupStatus.MEASURED, PickupStatus.SUMMARY_READY].includes(refreshed.status)) {
          throw new ConflictException('Pickup is no longer in active collection.');
        }
        throw new ConflictException('Concurrent purchase-line update detected. Retry with the same idempotency keys.');
      }
    }

    return { items: results };
  }

  async removeDraftPurchaseLine(pickupId: string, employeeUserId: string, lineItemId: string) {
    const employee = await this.employeeProfileModel.findOne({ userId: employeeUserId });
    if (!employee) throw new NotFoundException('Employee profile not found.');
    const pickup = await this.pickupModel.findById(pickupId);
    if (!pickup) throw new NotFoundException('Pickup not found.');
    if (String(pickup.assignment?.employeeProfileId || '') !== String(employee._id)) throw new ForbiddenException('Only the assigned employee may remove purchase lines.');
    if (![PickupStatus.IN_PROGRESS, PickupStatus.MEASURED, PickupStatus.SUMMARY_READY].includes(pickup.status)) throw new ConflictException('Purchase lines cannot be removed after measurement finalization.');
    const line = (pickup.purchaseDraftLines || []).find((candidate) => candidate.lineItemId === lineItemId);
    if (!line || line.removedAt) throw new NotFoundException('Active purchase line not found.');
    if (line.createdByEmployeeUserId !== employeeUserId) throw new ForbiddenException('Purchase line belongs to a different assigned employee.');
    const editable = await this.editablePurchaseRevision(pickup, String(employee._id));
    const removedAt = new Date();
    const result = await this.pickupModel.updateOne({
      _id: pickupId,
      status: PickupStatus.IN_PROGRESS,
      __v: editable.__v ?? 0,
      'assignment.employeeProfileId': String(employee._id),
      purchaseDraftLines: { $elemMatch: { lineItemId, removedAt: null } },
    }, {
      $set: {
        'purchaseDraftLines.$.removedAt': removedAt,
        status: PickupStatus.IN_PROGRESS,
        'confirmation.summaryHash': null,
      },
      $inc: { __v: 1 },
    });
    if (!result.modifiedCount) throw new ConflictException('Purchase line changed or collection finalized. Refresh before continuing.');
    return { lineItemId, removedAt };
  }

  async recordHandover(pickupId: string, employeeUserId: string): Promise<PickupDocument> {
    if (!this.transactionRunner || !this.pickupEventModel) throw new ServiceUnavailableException('Pickup activity recording is unavailable.');
    const eventModel = this.pickupEventModel;
    const employee = await this.employeeProfileModel.findOne({ userId: employeeUserId });
    if (!employee) throw new NotFoundException('Employee profile not found');
    return this.transactionRunner.runInTransaction(async (session) => {
      const pickup = await this.pickupModel.findById(pickupId).session(session);
      if (!pickup) throw new NotFoundException('Pickup not found');
      if (String(pickup.assignment?.employeeProfileId || '') !== String(employee._id)) throw new ForbiddenException('Only the assigned employee can record handover.');
      if (this.divisionService) {
        const pickupLocation = await this.divisionService.resolveOperationalDivisionId(String(pickup.divisionId), session);
        const employeeLocation = await this.divisionService.resolveOperationalDivisionId(String(employee.divisionId), session);
        if (!pickupLocation || pickupLocation !== employeeLocation) throw new ForbiddenException('Pickup belongs to another Service Location.');
      }
      if (![PickupStatus.SUMMARY_READY, PickupStatus.CUSTOMER_CONFIRMED, PickupStatus.PAYMENT_PENDING, PickupStatus.SETTLED].includes(pickup.status)) {
        throw new BadRequestException('Physical handover can be recorded only after the final scrap summary and before completion.');
      }
      if (pickup.timestamps?.handoverAt) return pickup;
      const handoverAt = new Date();
      pickup.set('timestamps.handoverAt', handoverAt);
      await pickup.save({ session });
      await eventModel.create([{
        pickupId: String(pickup._id), eventType: 'PHYSICAL_HANDOVER_COMPLETED', fromStatus: pickup.status, toStatus: pickup.status,
        actor: { userId: employeeUserId, role: UserRole.EMPLOYEE, name: employee.fullName },
        payload: { employeeProfileId: String(employee._id), serviceLocationId: String(pickup.divisionId), source: 'EMPLOYEE_APP' },
      }], { session, ordered: true });
      if (this.outboxService) await this.outboxService.createEvent('pickup.activity', { pickupId: String(pickup._id), eventType: 'PHYSICAL_HANDOVER_COMPLETED' }, session);
      return pickup;
    });
  }

  async startJourney(pickupId: string, employeeUserId: string): Promise<PickupDocument> {
    const employee = await this.employeeProfileModel.findOne({ userId: employeeUserId });
    if (!employee) {
      throw new NotFoundException('Employee profile not found');
    }
    if (employee.status && employee.status !== EmployeeStatus.APPROVED) {
      throw new ForbiddenException('Approved active employee status is required to start a pickup journey.');
    }
    const p5Enabled = process.env.ENABLE_TRANSACTION_AUTHORIZATION === 'true';
    const transition = (pickup: PickupDocument, session?: ClientSession) => {
      if (String(pickup.assignment?.employeeProfileId || '') !== String(employee._id)) throw new ForbiddenException('Only the assigned employee can start this pickup journey.');
      return this.stateMachine.transition({ pickup, toStatus: PickupStatus.ON_THE_WAY,
        actor: { userId: employeeUserId, role: UserRole.EMPLOYEE, name: employee.fullName },
        payload: { employeeProfileId: employee._id.toString() }, session });
    };
    if (!this.physicalCash && !p5Enabled) {
      // Compatibility for existing unit tests and deployments without the custody module.
      const unresolved = this.paymentInstructionModel ? await this.paymentInstructionModel.findOne({ employeeProfileId: String(employee._id), state: { $ne: 'SUCCESSFUL' } }) : null;
      if (unresolved) throw new ConflictException('An earlier online pickup payment is unresolved. Do not start another journey until authorized financial resolution.');
      const pickup = await this.pickupModel.findById(pickupId);
      if (!pickup) throw new NotFoundException('Pickup not found');
      return transition(pickup);
    }
    if (!this.transactionRunner || (p5Enabled && !this.paymentInstructionModel)) {
      throw new ServiceUnavailableException('Employee departure protection is unavailable.');
    }
    return this.transactionRunner.runInTransaction(async (session) => {
      const fence = await this.employeeProfileModel.updateOne({ _id: employee._id },
        { $inc: { operationalGateVersion: 1 } }, { session });
      if (fence.matchedCount !== 1) throw new ForbiddenException('Employee profile is no longer active.');
      if (this.paymentInstructionModel) {
        const unresolvedOnline = await this.paymentInstructionModel.findOne({ employeeProfileId: String(employee._id), state: { $ne: 'SUCCESSFUL' } }).session(session).exec();
        if (unresolvedOnline) throw new ConflictException('An earlier online pickup payment is unresolved. Do not start another journey until authorized financial resolution.');
      }
      if (this.physicalCash) await this.physicalCash.assertEmployeeNoUnresolvedPickupCash(String(employee._id), session);
      const pickup = await this.pickupModel.findById(pickupId).session(session);
      if (!pickup) throw new NotFoundException('Pickup not found');
      return transition(pickup, session);
    });
  }

  async markArrived(pickupId: string, employeeUserId: string, dto: ArrivalEvidenceDto = {}): Promise<PickupDocument> {
    const employee = await this.employeeProfileModel.findOne({ userId: employeeUserId });
    if (!employee) throw new NotFoundException('Employee profile not found');
    if (employee.status && employee.status !== EmployeeStatus.APPROVED) {
      throw new ForbiddenException('Approved active employee status is required.');
    }
    if (!this.transactionRunner) throw new ServiceUnavailableException('Pickup arrival recording is unavailable.');
    return this.transactionRunner.runInTransaction(async (session) => {
      const pickup = await this.pickupModel.findById(pickupId).session(session);
      if (!pickup) throw new NotFoundException('Pickup not found');
      if (String(pickup.assignment?.employeeProfileId || '') !== String(employee._id)) throw new ForbiddenException('Only the assigned employee can record arrival.');
      if (this.divisionService) {
        const pickupLocation = await this.divisionService.resolveOperationalDivisionId(String(pickup.divisionId), session);
        const employeeLocation = await this.divisionService.resolveOperationalDivisionId(String(employee.divisionId), session);
        if (!pickupLocation || pickupLocation !== employeeLocation) throw new ForbiddenException('Pickup belongs to another Service Location.');
      }
      let evidence;
      try {
        evidence = assessArrival(pickup.addressSnapshot?.location?.coordinates, dto, process.env.PICKUP_ARRIVAL_RADIUS_METERS);
      } catch (error) {
        if (!(error instanceof BadRequestException)) throw error;
        const approval = pickup.arrivalExceptionApproval;
        const validApproval = approval && pickup.assignment
          && String(approval.employeeProfileId) === String(employee._id)
          && new Date(approval.assignedAt).getTime() === new Date(pickup.assignment.assignedAt).getTime()
          && Date.now() - new Date(approval.approvedAt).getTime() >= 0
          && Date.now() - new Date(approval.approvedAt).getTime() <= 30 * 60 * 1000;
        if (!validApproval) throw error;
        evidence = { verificationResult: 'ADMIN_APPROVED_EXCEPTION', exceptionReason: approval.reason,
          approvedBy: String(approval.approvedBy), approvedAt: approval.approvedAt,
          gpsFailure: error.message, distanceMeters: null, accuracyMeters: null,
          capturedAt: null, reportedCoordinates: null, pickupCoordinates: pickup.addressSnapshot?.location?.coordinates || null };
      }
      return this.stateMachine.transition({
        pickup, toStatus: PickupStatus.ARRIVED,
        actor: { userId: employeeUserId, role: UserRole.EMPLOYEE, name: employee.fullName },
        payload: { employeeProfileId: String(employee._id), serviceLocationId: String(pickup.divisionId), arrivalEvidence: evidence, source: 'EMPLOYEE_APP' },
        session,
      });
    });
  }

  async approveArrivalException(pickupId: string, adminUserId: string, reason: string): Promise<PickupDocument> {
    const trimmedReason = typeof reason === 'string' ? reason.trim() : '';
    if (!trimmedReason || trimmedReason.length < 10 || trimmedReason.length > 500) throw new BadRequestException('Provide an arrival exception reason of 10 to 500 characters.');
    if (!this.transactionRunner || !this.pickupEventModel) throw new ServiceUnavailableException('Arrival exception approval is unavailable.');
    return this.transactionRunner.runInTransaction(async (session) => {
      const pickup = await this.pickupModel.findById(pickupId).session(session);
      if (!pickup) throw new NotFoundException('Pickup not found');
      if (pickup.status !== PickupStatus.ON_THE_WAY || !pickup.assignment?.employeeProfileId) throw new BadRequestException('Arrival exception is available only for an employee en route.');
      const existing = pickup.arrivalExceptionApproval;
      if (existing && String(existing.employeeProfileId) === String(pickup.assignment.employeeProfileId)
        && new Date(existing.assignedAt).getTime() === new Date(pickup.assignment.assignedAt).getTime()
        && Date.now() - new Date(existing.approvedAt).getTime() >= 0
        && Date.now() - new Date(existing.approvedAt).getTime() <= 30 * 60 * 1000) {
        if (existing.reason === trimmedReason) return pickup;
        throw new ConflictException('An arrival exception has already been approved for this assignment.');
      }
      const approvedAt = new Date();
      pickup.arrivalExceptionApproval = { employeeProfileId: pickup.assignment.employeeProfileId,
        assignedAt: pickup.assignment.assignedAt, approvedBy: adminUserId, approvedAt, reason: trimmedReason };
      await pickup.save({ session });
      await this.pickupEventModel!.create([{
        pickupId: String(pickup._id), eventType: 'ARRIVAL_EXCEPTION_APPROVED', fromStatus: pickup.status, toStatus: pickup.status,
        actor: { userId: adminUserId, role: UserRole.ADMIN },
        payload: { employeeProfileId: String(pickup.assignment.employeeProfileId), assignedAt: pickup.assignment.assignedAt.toISOString(), serviceLocationId: String(pickup.divisionId), reason: trimmedReason, source: 'ADMIN_PANEL' },
      }], { session, ordered: true });
      if (this.outboxService) await this.outboxService.createEvent('pickup.activity', { pickupId: String(pickup._id), eventType: 'ARRIVAL_EXCEPTION_APPROVED' }, session);
      return pickup;
    });
  }

  // --- Phase 4 Methods: Field Ops, QR Gate, Measurement & Customer Approval ---

  /**
   * Gate 1 - Dynamic QR Token Generation:
   * Customer generates QR token in their app to present to employee upon arrival.
   */
  async generateQrToken(
    pickupId: string,
    customerId: string,
  ): Promise<{ qrToken: string; expiresAt: Date; pickupCode: string }> {
    const pickup = await this.pickupModel.findOne({ _id: pickupId, customerId });
    if (!pickup) {
      throw new NotFoundException('Pickup not found');
    }

    const validStatuses = [PickupStatus.ASSIGNED, PickupStatus.ON_THE_WAY, PickupStatus.ARRIVED];
    if (!validStatuses.includes(pickup.status)) {
      throw new BadRequestException(
        `QR token cannot be generated for pickup with status ${pickup.status}. Employee must be assigned or en route.`,
      );
    }

    const rawToken = `AK-QR-${CryptoUtil.generateRandomToken(20)}-${Date.now()}`;
    const tokenHash = CryptoUtil.hashSha256(rawToken, pickup._id.toString());
    const expiresAt = new Date(Date.now() + 30 * 60 * 1000); // 30 minutes validity

    // Invalidate prior unused tokens for this pickup
    await this.qrTokenModel.updateMany(
      { pickupId, usedAt: null },
      { usedAt: new Date(0) }, // Expire / consume
    );

    await this.qrTokenModel.create({
      pickupId,
      tokenHash,
      expiresAt,
    });

    return {
      qrToken: rawToken,
      expiresAt,
      pickupCode: pickup.pickupCode,
    };
  }

  /**
   * Gate 1 - Dynamic QR Verification:
   * Employee scans the customer's QR. Proves correct job at physical location.
   * Transitions pickup from ARRIVED to VERIFIED.
   */
  async verifyQrToken(
    pickupId: string,
    employeeUserId: string,
    dto: VerifyQrDto,
  ): Promise<PickupDocument> {
    const employee = await this.employeeProfileModel.findOne({ userId: employeeUserId });
    if (!employee) throw new NotFoundException('Employee profile not found');
    const assignedPickup = await this.pickupModel.findById(pickupId);
    if (!assignedPickup) throw new NotFoundException('Pickup not found');
    if (String(assignedPickup.assignment?.employeeProfileId || '') !== String(employee._id)) throw new ForbiddenException('Access denied');
    if (!this.transactionRunner) throw new ServiceUnavailableException('QR verification requires transactional storage.');
    return this.transactionRunner.runInTransaction(async (session) => {
      const pickup = await this.pickupModel.findById(pickupId).session(session);
      if (!pickup) throw new NotFoundException('Pickup not found');
      if (String(pickup.assignment?.employeeProfileId || '') !== String(employee._id)) throw new ForbiddenException('Access denied');
      if (this.divisionService) {
        const pickupLocation = await this.divisionService.resolveOperationalDivisionId(String(pickup.divisionId), session);
        const employeeLocation = await this.divisionService.resolveOperationalDivisionId(String(employee.divisionId), session);
        if (!pickupLocation || pickupLocation !== employeeLocation) throw new ForbiddenException('Pickup belongs to another Service Location.');
      }
      if (pickup.status !== PickupStatus.ARRIVED) throw new BadRequestException(`Cannot verify QR token: pickup must be in ARRIVED status, but is currently ${pickup.status}`);
      const now = new Date();
      const tokenHash = CryptoUtil.hashSha256(dto.qrToken, String(pickup._id));
      const validToken = await this.qrTokenModel.findOneAndUpdate(
        { pickupId: String(pickup._id), tokenHash, usedAt: null, expiresAt: { $gt: now } },
        { $set: { usedAt: now } }, { session, new: true },
      );
      if (!validToken) throw new BadRequestException('Invalid, expired, or already used QR token');
      return this.stateMachine.transition({
        pickup, toStatus: PickupStatus.VERIFIED, session,
        actor: { userId: employeeUserId, role: UserRole.EMPLOYEE, name: employee.fullName },
        payload: { employeeProfileId: String(employee._id), verifiedTokenId: String(validToken._id), serviceLocationId: String(pickup.divisionId) },
      });
    });
  }

  /**
   * Flow Step 5: Explicit Start.
   * Employee starts the collection job after QR verification.
   * Transitions pickup from VERIFIED to IN_PROGRESS.
   */
  async startPickup(pickupId: string, employeeUserId: string): Promise<PickupDocument> {
    const employee = await this.employeeProfileModel.findOne({ userId: employeeUserId });
    if (!employee) {
      throw new NotFoundException('Employee profile not found');
    }

    const pickup = await this.pickupModel.findById(pickupId);
    if (!pickup) {
      throw new NotFoundException('Pickup not found');
    }
    if (String(pickup.assignment?.employeeProfileId || '') !== String(employee._id)) {
      throw new ForbiddenException('Access denied');
    }
    if (pickup.status === PickupStatus.IN_PROGRESS) {
      return pickup;
    }

    return this.stateMachine.transition({
      pickup,
      toStatus: PickupStatus.IN_PROGRESS,
      actor: {
        userId: employeeUserId,
        role: UserRole.EMPLOYEE,
        name: employee.fullName,
      },
      payload: { employeeProfileId: employee._id.toString() },
    });
  }

  /**
   * Scale Measurement & Calculation Engine:
   * Employee records gross weights and wastage for each product found.
   * Server validates Rule 5.2 (wastage < gross), fetches immutable rate snapshots (Rule 5.4),
   * calculates line and total amounts in integer paise (Rule 5.3), computes summaryHash,
   * locks items and transitions pickup to SUMMARY_READY.
   */
  async reopenForEditing(employeeUserId: string, pickupId: string): Promise<PickupDocument> {
    const employee = await this.employeeProfileModel.findOne({ userId: employeeUserId });
    if (!employee) throw new NotFoundException('Employee profile not found');
    const pickup = await this.pickupModel.findById(pickupId);
    if (!pickup) throw new NotFoundException('Pickup not found');
    if (!pickup.assignment?.employeeProfileId || String(pickup.assignment.employeeProfileId) !== String(employee._id)) {
      throw new ForbiddenException('Access denied');
    }
    if (![PickupStatus.MEASURED, PickupStatus.SUMMARY_READY].includes(pickup.status)) {
      throw new BadRequestException(`Cannot reopen pickup in ${pickup.status} status for editing.`);
    }
    return this.editablePurchaseRevision(pickup, String(employee._id));
  }

  async recordItems(
    pickupId: string,
    employeeUserId: string,
    dto: RecordItemsDto,
  ): Promise<PickupDocument> {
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

    const allowedEntryStatuses = [
      PickupStatus.IN_PROGRESS,
      PickupStatus.MEASURED,
      PickupStatus.SUMMARY_READY,
    ];

    if (!allowedEntryStatuses.includes(pickup.status)) {
      throw new BadRequestException(
        `Cannot record measurements when pickup is in ${pickup.status} status. Pickup must be started first.`,
      );
    }
    if ([PickupStatus.MEASURED, PickupStatus.SUMMARY_READY].includes(pickup.status) && matchesFinalizedMeasurementInput(pickup.items, dto.items)) return pickup;

    const activeProducts = await this.catalogService.listProducts(undefined, true);
    const productById = new Map(activeProducts.map((product) => [product._id.toString(), product]));
    const activeDraftLines = (pickup.purchaseDraftLines || []).filter((line) => !line.removedAt);
    const submittedLines = new Map(dto.items.map((item) => [item.lineItemId, item.productId]));
    if (dto.items.length !== activeDraftLines.length || activeDraftLines.some((line) => (line as any).isCustom ? !submittedLines.has(line.lineItemId) : submittedLines.get(line.lineItemId) !== String(line.productId))) {
      throw new BadRequestException('Measurement must include exactly every active purchase line. Remove unwanted lines before finalizing.');
    }
    const processedItems: PickupItem[] = [];
    const seenLineIds = new Set<string>();
    const seenEvidenceIds = new Set<string>();
    let grossTotal = 0;
    let wastageTotal = 0;
    let netTotal = 0;
    let pieceTotal = 0;
    let grandAmountTotal = 0;

    for (const itemInput of dto.items) {
      if (seenLineIds.has(itemInput.lineItemId)) throw new BadRequestException('A purchase line may appear only once in a measurement submission.');
      seenLineIds.add(itemInput.lineItemId);
      const matchingDraftLines = (pickup.purchaseDraftLines || []).filter((line) => line.lineItemId === itemInput.lineItemId && !line.removedAt);
      if (matchingDraftLines.length > 1) throw new ConflictException('Duplicate active server purchase line identifiers were detected. Contact support before finalizing.');
      const draftLine = matchingDraftLines[0];
      const isCustomDraft = Boolean((draftLine as any)?.isCustom);
      if (!draftLine || (!isCustomDraft && String(draftLine.productId) !== itemInput.productId)) {
        throw new BadRequestException('Each measured product must reference its existing active server-owned purchase line.');
      }
      if (draftLine.createdByEmployeeUserId !== employeeUserId) throw new ForbiddenException('Purchase line belongs to a different assigned employee.');
      if ((itemInput.evidenceUrls || []).length) throw new BadRequestException('Client-supplied image URLs are not accepted as purchase evidence. Use server-issued evidence IDs.');
      if (!itemInput.evidenceIds?.length || !this.scrapPhotoEvidence) throw new BadRequestException('Verified server-owned photo evidence is required for every purchase line.');
      for (const evidenceId of itemInput.evidenceIds) {
        if (seenEvidenceIds.has(evidenceId)) throw new BadRequestException('A server evidence record may be associated with only one purchase line.');
        seenEvidenceIds.add(evidenceId);
      }
      const purchaseEvidence = await this.scrapPhotoEvidence.getVerifiedEvidenceForMeasurement({ pickupId, lineItemId: draftLine.lineItemId,
        productId: isCustomDraft ? null : (itemInput.productId ?? null), employeeId: employeeUserId, evidenceIds: itemInput.evidenceIds });
      if (isCustomDraft) {
        const isKg = (draftLine as any).measurementType !== 'PIECE';
        const ratePaise = Number((draftLine as any).manualRatePaise || 0);
        const netWeightGrams = isKg ? WeightUtil.calculateNetWeight(itemInput.grossWeightGrams ?? Math.round(Number((draftLine as any).quantity || 0) * 1000), itemInput.wastageGrams || 0) : 0;
        const pieceCount = isKg ? 0 : (itemInput.pieceCount ?? Number((draftLine as any).quantity || 0));
        if (!isKg && itemInput.evidenceIds.length !== pieceCount) {
          throw new BadRequestException(`Individual photo evidence is required for each piece (exactly ${pieceCount} photo(s) required).`);
        }
        const amountPaise = isKg ? Math.round((netWeightGrams / 1000) * ratePaise) : Math.round(pieceCount * ratePaise);
        const gw = isKg ? (itemInput.grossWeightGrams ?? netWeightGrams) : 0;
        grossTotal += gw;
        netTotal += netWeightGrams;
        pieceTotal += pieceCount;
        grandAmountTotal += amountPaise;
        processedItems.push({
          lineItemId: draftLine.lineItemId,
          productName: String((draftLine as any).productName || 'Custom Scrap Item'),
          grossWeightGrams: gw,
          wastageGrams: isKg ? (itemInput.wastageGrams || 0) : 0,
          netWeightGrams,
          pricingModel: isKg ? 'FIXED_PER_KG' : 'FIXED_PER_PIECE',
          unit: isKg ? 'KG' : 'PIECE',
          pieceCount,
          appliedUnitRatePaise: ratePaise,
          ratePerKgSnapshot: isKg ? ratePaise : 0,
          amount: amountPaise,
          purchaseEvidence: purchaseEvidence as PickupItem['purchaseEvidence'],
        } as any);
        continue;
      }
      // Booking is only a customer declaration. At collection, require the product to remain in the
      // active hierarchy and snapshot the currently published rate rather than any client-submitted price.
      if (!itemInput.productId) throw new BadRequestException('Catalogue productId is required for non-custom items.');
      const matchedProduct = productById.get(itemInput.productId);
      if (!matchedProduct) throw new BadRequestException('One or more selected products are no longer active for pickup.');
      const activeRate = await this.catalogService.getActiveRateForProduct(itemInput.productId);

      const model = (matchedProduct.pricingModel ?? 'FIXED_PER_KG') as PricingModel;
      if (model !== (activeRate.pricingModel ?? 'FIXED_PER_KG')) throw new BadRequestException('The product rate changed. Refresh and try again.');
      const isKg = model === 'FIXED_PER_KG';
      const savedLine = pickup.items.find((item) => item.lineItemId === draftLine.lineItemId && item.pricingModel === model);
      const fixedUnitRatePaise = savedLine?.appliedUnitRatePaise || (isKg ? activeRate.ratePerKg : activeRate.ratePerPiece);
      if (isKg && (itemInput.grossWeightGrams == null || itemInput.pieceCount !== undefined || itemInput.evaluatedRatePaise !== undefined) ||
          !isKg && (itemInput.grossWeightGrams !== undefined || itemInput.wastageGrams !== undefined || itemInput.pieceCount == null)) {
        throw new BadRequestException('Provide a weight for KG items or a piece count for piece items.');
      }
      if (model === 'RANGE_PER_PIECE' && !itemInput.valuationReason?.trim()) throw new BadRequestException('A valuation reason is required for range-priced items.');
      const netWeightGrams = isKg ? WeightUtil.calculateNetWeight(itemInput.grossWeightGrams!, itemInput.wastageGrams || 0) : 0;
      let priced: ReturnType<typeof priceItem>;
      try {
        priced = priceItem({ model, netWeightGrams: isKg ? netWeightGrams : undefined,
          pieceCount: isKg ? undefined : itemInput.pieceCount,
          ratePaise: fixedUnitRatePaise ?? undefined,
          minimumPaise: activeRate.minimumPerPiece ?? undefined,
          maximumPaise: activeRate.maximumPerPiece ?? undefined,
          evaluatedRatePaise: itemInput.evaluatedRatePaise });
      } catch (error) { throw new BadRequestException(error instanceof Error ? error.message : 'Invalid item valuation.'); }
      if (!isKg && itemInput.evidenceIds.length !== itemInput.pieceCount) {
        throw new BadRequestException(`Individual photo evidence is required for each piece (exactly ${itemInput.pieceCount} photo(s) required).`);
      }
      if (!isKg) {
        const covered = new Set(purchaseEvidence.map((photo) => photo.pieceId));
        if (draftLine.pieceIds?.length !== itemInput.pieceCount || covered.size !== itemInput.pieceCount ||
          draftLine.pieceIds?.some((pieceId) => !covered.has(pieceId))) {
          throw new ConflictException('Each active server-owned piece must have its own verified photo. Refresh piece slots and retry.');
        }
      }
      const amountPaise = priced.amountPaise;

      processedItems.push({
        lineItemId: draftLine.lineItemId,
        productId: matchedProduct._id.toString(),
        productName: matchedProduct.name,
        categoryId: matchedProduct.categoryId.toString(),
        grossWeightGrams: isKg ? itemInput.grossWeightGrams! : 0,
        wastageGrams: isKg ? itemInput.wastageGrams || 0 : 0,
        netWeightGrams,
        pricingModel: model,
        unit: priced.unit,
        pieceCount: isKg ? 0 : itemInput.pieceCount,
        pieceIds: isKg ? [] : (draftLine.pieceIds || []),
        appliedUnitRatePaise: priced.unitRatePaise,
        valuationReason: model === 'RANGE_PER_PIECE' ? itemInput.valuationReason!.trim() : null,
        evaluatedBy: model === 'RANGE_PER_PIECE' ? employeeUserId : null,
        evaluatedAt: model === 'RANGE_PER_PIECE' ? new Date() : null,
        wastageReason: itemInput.wastageReason?.trim() || null,
        rateId: savedLine?.rateId || activeRate._id.toString(),
        ratePerKgSnapshot: isKg ? fixedUnitRatePaise! : 0,
        amount: amountPaise,
        purchaseEvidence: purchaseEvidence.map((evidence) => ({ evidenceId: evidence.evidenceId, pieceId: evidence.pieceId,
          uploadedBy: evidence.uploadedBy, uploadedAt: evidence.uploadedAt, verifiedAt: evidence.verifiedAt,
          verificationStatus: evidence.verificationStatus })),
      });

      grossTotal += isKg ? itemInput.grossWeightGrams! : 0;
      wastageTotal += isKg ? itemInput.wastageGrams || 0 : 0;
      netTotal += netWeightGrams;
      pieceTotal += isKg ? 0 : itemInput.pieceCount!;
      grandAmountTotal += amountPaise;
    }

    // Generate cryptographic summary hash
    const summaryPayload = {
      pickupCode: pickup.pickupCode,
      itemCount: processedItems.length,
      netWeightGrams: netTotal,
      totalAmountPaise: grandAmountTotal,
      items: processedItems.map((i) => ({
        line: i.lineItemId,
        p: i.productId,
        category: i.categoryId,
        gross: i.grossWeightGrams,
        wastage: i.wastageGrams,
        net: i.netWeightGrams,
        unit: i.unit ?? 'KG',
        pieces: i.pieceCount ?? 0,
        rateId: i.rateId,
        rate: i.ratePerKgSnapshot,
        appliedRate: i.appliedUnitRatePaise ?? i.ratePerKgSnapshot,
        amt: i.amount,
        evidence: (i.purchaseEvidence || []).map((evidence) => evidence.evidenceId).sort(),
      })),
    };

    const summaryHash = CryptoUtil.hashSha256(JSON.stringify(summaryPayload), pickup.pickupCode);

    const finalizeSummary = async (current: PickupDocument, session?: ClientSession, applyExistingFinancialSummaryEffects = false) => {
      if (String(current.assignment?.employeeProfileId || '') !== String(employee._id) || !allowedEntryStatuses.includes(current.status)) {
        throw new ConflictException('Pickup assignment or status changed while measuring. Refresh and try again.');
      }
      if (current.status === PickupStatus.SUMMARY_READY && matchesFinalizedMeasurementInput(current.items, dto.items)) return current;
      if (!session || !this.scrapPhotoEvidence) throw new ServiceUnavailableException('Purchase and evidence finalization require transactional storage.');
      for (const item of processedItems) {
        const finalizedEvidence = await this.scrapPhotoEvidence.finalizeEvidenceForMeasurement({ pickupId, lineItemId: item.lineItemId!, productId: item.productId ?? null,
          employeeId: employeeUserId, evidenceIds: (item.purchaseEvidence || []).map((evidence) => evidence.evidenceId!).filter(Boolean) }, session);
        item.purchaseEvidence = finalizedEvidence as PickupItem['purchaseEvidence'];
      }
      current.items = processedItems;
      current.totals = { grossWeightGrams: grossTotal, wastageGrams: wastageTotal, netWeightGrams: netTotal, totalPieceCount: pieceTotal, totalAmount: grandAmountTotal };
      current.summaryVersion = (current.summaryVersion || 0) + 1;
      current.confirmation = { confirmedBy: null, method: 'IN_APP', summaryHash, confirmedAt: null };
      if (current.timestamps?.reviewStartedSummaryHash !== summaryHash) {
        current.timestamps.reviewStartedAt = null;
        current.timestamps.reviewStartedSummaryHash = null;
      }
      if (session && applyExistingFinancialSummaryEffects) {
        if (!this.fundAuthorization) throw new ServiceUnavailableException('Online authorization service is unavailable.');
        await this.fundAuthorization.adjustForSummary(current, grandAmountTotal, summaryHash, employeeUserId, session);
      }
      if ([PickupStatus.IN_PROGRESS, PickupStatus.SUMMARY_READY, PickupStatus.CUSTOMER_CONFIRMED].includes(current.status)) {
        await this.stateMachine.transition({ pickup: current,
          toStatus: PickupStatus.MEASURED,
          actor: { userId: employeeUserId, role: UserRole.EMPLOYEE, name: employee.fullName },
          payload: { employeeProfileId: employee._id.toString(), grossTotal, netTotal }, session });
      }
      const summaryReadyPickup = await this.stateMachine.transition({ pickup: current,
        toStatus: PickupStatus.SUMMARY_READY,
        actor: { userId: null, role: 'SYSTEM', name: 'Measurement Calculator' },
        payload: { summaryHash, totalAmount: grandAmountTotal }, session });
      if (session && this.physicalCash?.isCustodyEnabled() && summaryReadyPickup.settlementPreference === SettlementPreference.CASH) {
        await this.physicalCash.reservePickupCash(summaryReadyPickup, { userId: employeeUserId, roles: [UserRole.EMPLOYEE] }, session);
      }
      if (this.outboxService) {
        await this.outboxService.createEvent('summary.ready', {
          pickupId: summaryReadyPickup._id.toString(), pickupCode: summaryReadyPickup.pickupCode,
          customerId: summaryReadyPickup.customerId, grossWeightGrams: summaryReadyPickup.totals.grossWeightGrams,
          wastageGrams: summaryReadyPickup.totals.wastageGrams, netWeightGrams: summaryReadyPickup.totals.netWeightGrams,
          totalAmount: summaryReadyPickup.totals.totalAmount, summaryHash,
        }, session);
      }
      return summaryReadyPickup;
    };
    const applyExistingFinancialSummaryEffects = (process.env.ENABLE_EMPLOYEE_ONLINE_AUTHORIZATION === 'true' && pickup.settlementPreference === SettlementPreference.UPI)
      || (this.physicalCash?.isCustodyEnabled() === true && pickup.settlementPreference === SettlementPreference.CASH);
    if (!this.transactionRunner) throw new ServiceUnavailableException('Purchase measurement and evidence finalization require transactional storage.');
    if (pickup.status !== PickupStatus.IN_PROGRESS) {
      await this.editablePurchaseRevision(pickup, String(employee._id));
    }
    return this.transactionRunner.runInTransaction(async (session) => {
      const current = await this.pickupModel.findById(pickupId).session(session);
      if (!current) throw new NotFoundException('Pickup not found');
      return finalizeSummary(current, session, applyExistingFinancialSummaryEffects);
    });
  }

  /**
   * Customer fetches itemized summary to review on their own device.
   */
  async getSummary(pickupId: string, customerId: string) {
    const pickup = await this.pickupModel.findOne({ _id: pickupId, customerId });
    if (!pickup) {
      throw new NotFoundException('Pickup not found');
    }

    return {
      pickupCode: pickup.pickupCode,
      status: pickup.status,
      summaryHash: pickup.confirmation?.summaryHash || null,
      isApproved: !!pickup.confirmation?.confirmedAt,
      items: pickup.items.map((item) => ({
        lineItemId: item.lineItemId ?? null,
        productId: item.productId ? String(item.productId) : null,
        isCustom: Boolean((item as any).isCustom ?? !item.productId),
        categoryName: (item as any).categoryName ?? (!item.productId ? 'Others' : null),
        productName: item.productName,
        pricingModel: item.pricingModel ?? 'FIXED_PER_KG',
        unit: item.unit ?? 'KG',
        pieceCount: item.pieceCount ?? 0,
        appliedUnitRatePaise: item.appliedUnitRatePaise ?? item.ratePerKgSnapshot,
        valuationReason: item.valuationReason ?? null,
        grossWeightGrams: item.grossWeightGrams,
        grossWeightKg: WeightUtil.toKgString(item.grossWeightGrams),
        wastageGrams: item.wastageGrams,
        wastageKg: WeightUtil.toKgString(item.wastageGrams),
        netWeightGrams: item.netWeightGrams,
        netWeightKg: WeightUtil.toKgString(item.netWeightGrams),
        wastageReason: item.wastageReason,
        ratePerKgPaise: item.ratePerKgSnapshot,
        ratePerKgRupees: CurrencyUtil.toRupeesString(item.ratePerKgSnapshot),
        amountPaise: item.amount,
        amountRupees: CurrencyUtil.toRupeesString(item.amount),
      })),
      totals: {
        grossWeightGrams: pickup.totals.grossWeightGrams,
        grossWeightKg: WeightUtil.toKgString(pickup.totals.grossWeightGrams),
        wastageGrams: pickup.totals.wastageGrams,
        wastageKg: WeightUtil.toKgString(pickup.totals.wastageGrams),
        netWeightGrams: pickup.totals.netWeightGrams,
        netWeightKg: WeightUtil.toKgString(pickup.totals.netWeightGrams),
        totalPieceCount: pickup.totals.totalPieceCount ?? pickup.items.reduce((sum, item) => sum + (item.unit === 'PIECE' ? item.pieceCount ?? 0 : 0), 0),
        totalAmountPaise: pickup.totals.totalAmount,
        totalAmountRupees: CurrencyUtil.toRupeesString(pickup.totals.totalAmount),
      },
    };
  }

  async startSummaryReview(pickupId: string, customerId: string): Promise<{ startedAt: Date; summaryHash: string }> {
    if (!this.transactionRunner || !this.pickupEventModel) throw new ServiceUnavailableException('Customer summary review recording is unavailable.');
    return this.transactionRunner.runInTransaction(async (session) => {
      const pickup = await this.pickupModel.findOne({ _id: pickupId, customerId }).session(session);
      if (!pickup) throw new NotFoundException('Pickup not found');
      if (pickup.status !== PickupStatus.SUMMARY_READY || !pickup.confirmation?.summaryHash) throw new BadRequestException('The final summary is not ready for customer review.');
      const summaryHash = pickup.confirmation.summaryHash;
      if (pickup.timestamps?.reviewStartedAt && pickup.timestamps.reviewStartedSummaryHash === summaryHash) {
        return { startedAt: pickup.timestamps.reviewStartedAt, summaryHash };
      }
      const startedAt = new Date();
      pickup.set('timestamps.reviewStartedAt', startedAt);
      pickup.set('timestamps.reviewStartedSummaryHash', summaryHash);
      await pickup.save({ session });
      await this.pickupEventModel!.create([{
        pickupId: String(pickup._id), eventType: 'CUSTOMER_REVIEW_STARTED', fromStatus: pickup.status, toStatus: pickup.status,
        actor: { userId: customerId, role: UserRole.CUSTOMER },
        payload: { summaryHash, serviceLocationId: String(pickup.divisionId), source: 'CUSTOMER_APP' },
      }], { session, ordered: true });
      if (this.outboxService) await this.outboxService.createEvent('pickup.activity', { pickupId: String(pickup._id), eventType: 'CUSTOMER_REVIEW_STARTED' }, session);
      return { startedAt, summaryHash };
    });
  }

  /**
   * Gate 2 - In-App Customer Approval:
   * Customer approves the itemized gross/wastage/net weights, rates, and grand total in-app.
   * Validates summaryHash match and transitions pickup from SUMMARY_READY to CUSTOMER_CONFIRMED.
   */
  async approveSummary(
    pickupId: string,
    customerId: string,
    dto: ApproveSummaryDto,
  ): Promise<PickupDocument> {
    const pickup = await this.pickupModel.findOne({ _id: pickupId, customerId });
    if (!pickup) {
      throw new NotFoundException('Pickup not found');
    }

    if (pickup.status !== PickupStatus.SUMMARY_READY) {
      throw new BadRequestException(
        `Cannot approve pickup: status must be SUMMARY_READY, but is currently ${pickup.status}`,
      );
    }

    if (!pickup.confirmation?.summaryHash || pickup.confirmation.summaryHash !== dto.summaryHash) {
      throw new BadRequestException(
        'Summary hash mismatch. The measurement items may have changed. Please refresh and review again.',
      );
    }

    const now = new Date();
    pickup.confirmation = {
      confirmedBy: customerId,
      method: 'IN_APP',
      summaryHash: dto.summaryHash,
      confirmedAt: now,
    };

    return this.stateMachine.transition({
      pickup,
      toStatus: PickupStatus.CUSTOMER_CONFIRMED,
      actor: { userId: customerId, role: UserRole.CUSTOMER },
      payload: { summaryHash: dto.summaryHash, approvedAt: now },
    });
  }

  // --- Cancellation & Failure Handlers ---

  async cancelPickup(
    pickupId: string,
    userId: string,
    role: string,
    dto: CancelPickupDto,
  ): Promise<PickupDocument> {
    if (process.env.ENABLE_EMPLOYEE_ONLINE_AUTHORIZATION === 'true' || this.physicalCash) {
      if (!this.transactionRunner) throw new ServiceUnavailableException('Pickup cancellation requires a transaction.');
      if (process.env.ENABLE_EMPLOYEE_ONLINE_AUTHORIZATION === 'true' && !this.fundAuthorization) throw new ServiceUnavailableException('Online authorization cancellation is unavailable.');
      const cancelled = await this.transactionRunner.runInTransaction(async (session) => {
        const current = await this.pickupModel.findById(pickupId).session(session);
        if (!current) throw new NotFoundException('Pickup not found');
        if (role === UserRole.CUSTOMER && String(current.customerId) !== userId) throw new ForbiddenException('You can only cancel your own pickups');
        if (process.env.ENABLE_EMPLOYEE_ONLINE_AUTHORIZATION === 'true') await this.fundAuthorization!.releaseForPickup(current, userId, dto.reason, session, role);
        if (this.physicalCash) await this.physicalCash.releasePickupCashOnCancellation(current, { userId, staffRole: role }, session);
        return this.stateMachine.transition({ pickup: current, toStatus: PickupStatus.CANCELLED,
          actor: { userId, role }, reason: dto.reason, payload: dto.remarks?.trim() ? { notes: dto.remarks.trim() } : undefined, session });
      });
      if (this.dailyStatsService) await this.dailyStatsService.recordPickupCancellation(new Date());
      return cancelled;
    }
    const pickup = await this.pickupModel.findById(pickupId);
    if (!pickup) {
      throw new NotFoundException('Pickup not found');
    }

    if (role === UserRole.CUSTOMER && pickup.customerId.toString() !== userId) {
      throw new ForbiddenException('You can only cancel your own pickups');
    }

    const cancelled = await this.stateMachine.transition({
      pickup,
      toStatus: PickupStatus.CANCELLED,
      actor: { userId, role },
      reason: dto.reason,
      payload: dto.remarks?.trim() ? { notes: dto.remarks.trim() } : undefined,
    });

    if (this.dailyStatsService) {
      await this.dailyStatsService.recordPickupCancellation(new Date());
    }

    return cancelled;
  }

  async failPickup(
    pickupId: string,
    userId: string,
    role: string,
    dto: FailPickupDto,
  ): Promise<PickupDocument> {
    if (process.env.ENABLE_EMPLOYEE_ONLINE_AUTHORIZATION === 'true') {
      if (!this.transactionRunner || !this.fundAuthorization) throw new ServiceUnavailableException('Online authorization failure handling requires a transaction.');
      const failed = await this.transactionRunner.runInTransaction(async (session) => {
        const current = await this.pickupModel.findById(pickupId).session(session);
        if (!current) throw new NotFoundException('Pickup not found');
        if (role === UserRole.EMPLOYEE) {
          const employee = await this.employeeProfileModel.findOne({ userId }).session(session);
          if (!employee || String(current.assignment?.employeeProfileId) !== String(employee._id)) throw new ForbiddenException('Access denied');
        } else if (role !== UserRole.ADMIN && role !== 'SYSTEM') throw new ForbiddenException('Access denied');
        await this.fundAuthorization!.releaseForPickup(current, userId, dto.reason, session, role);
        return this.stateMachine.transition({ pickup: current, toStatus: PickupStatus.FAILED, actor: { userId, role }, reason: dto.reason, session });
      });
      if (this.dailyStatsService) await this.dailyStatsService.recordPickupFailure(new Date());
      return failed;
    }
    const pickup = await this.pickupModel.findById(pickupId);
    if (!pickup) {
      throw new NotFoundException('Pickup not found');
    }

    if (role === UserRole.EMPLOYEE) {
      const employee = await this.employeeProfileModel.findOne({ userId });
      if (!employee || !pickup.assignment?.employeeProfileId || String(employee._id) !== String(pickup.assignment.employeeProfileId)) {
        throw new ForbiddenException('Access denied');
      }
    } else if (role !== UserRole.ADMIN && role !== 'SYSTEM') {
      throw new ForbiddenException('Access denied');
    }

    const failed = await this.stateMachine.transition({
      pickup,
      toStatus: PickupStatus.FAILED,
      actor: { userId, role },
      reason: dto.reason,
    });

    if (this.dailyStatsService) {
      await this.dailyStatsService.recordPickupFailure(new Date());
    }

    return failed;
  }

  // --- Query Methods with Object-Level Security ---

  async getPickupById(pickupId: string, user: CurrentUserPayload): Promise<any> {
    const query = isValidObjectId(pickupId)
      ? this.pickupModel.findById(pickupId)
      : this.pickupModel.findOne({ pickupCode: pickupId });
    const pickupRecord = typeof query?.populate === 'function' ? await query.populate('categories') : await query;
    if (!pickupRecord) {
      throw new NotFoundException('Pickup not found');
    }
    const [pickup] = this.scrapTypesService
      ? await this.scrapTypesService.withPickupScrapTypeNames([pickupRecord])
      : [pickupRecord];

    if (user.roles.includes(UserRole.ADMIN) && user.staffRole) {
      if (user.staffRole === StaffRole.SUPER_ADMIN || user.staffRole === StaffRole.ACCOUNTANT) return pickup;
      return operationalPickupView(pickup);
    }

    if (user.roles.includes(UserRole.CUSTOMER)) {
      if (pickup.customerId.toString() !== user.userId) {
        throw new ForbiddenException('Access denied: You do not own this pickup');
      }
      return this.withEmployeePhone(pickup);
    }

    if (user.roles.includes(UserRole.EMPLOYEE)) {
      const employee = await this.employeeProfileModel.findOne({ userId: user.userId });
      if (!employee || pickup.assignment?.employeeProfileId.toString() !== employee._id.toString()) {
        throw new ForbiddenException('Access denied: This pickup is not assigned to you');
      }
      return (await this.withCustomerContact([pickup]))[0];
    }

    throw new ForbiddenException('Access denied');
  }

  async listCustomerPickups(customerId: string, status?: PickupStatus): Promise<any[]> {
    const filter: Record<string, any> = { customerId };
    if (status) filter.status = status;
    const query = this.pickupModel.find(filter).sort({ createdAt: -1 });
    const records = typeof query?.populate === 'function' ? await query.populate('categories') : await query;
    const pickups = this.scrapTypesService ? await this.scrapTypesService.withPickupScrapTypeNames(records) : records;
    const profileIds = [...new Set(pickups.map((pickup) => String(pickup.assignment?.employeeProfileId || '')).filter(Boolean))];
    if (!profileIds.length) return pickups;
    const profiles = await this.employeeProfileModel.find({ _id: { $in: profileIds } }).select('_id profilePhotoUrl employeeCode fullName status');
    const profileById = new Map(profiles.map((profile) => [String(profile._id), profile]));
    return pickups.map((pickup) => {
      const plain: any = typeof pickup.toObject === 'function' ? pickup.toObject() : pickup;
      if (!plain.assignment?.employeeProfileId) return plain;
      const profile = profileById.get(String(plain.assignment.employeeProfileId));
      return { ...plain, assignment: {
        employeeName: profile?.fullName || plain.assignment.employeeName,
        employeeCode: profile?.employeeCode || plain.assignment.employeeCode,
        employeeVerified: profile?.status === EmployeeStatus.APPROVED,
        employeePhotoUrl: profile?.profilePhotoUrl || null,
      } };
    });
  }

  async listEmployeePickups(employeeUserId: string, status?: PickupStatus): Promise<any[]> {
    const employee = await this.employeeProfileModel.findOne({ userId: employeeUserId });
    if (!employee) return [];

    const filter: Record<string, any> = { 'assignment.employeeProfileId': employee._id.toString() };
    if (status) filter.status = status;
    const query = this.pickupModel.find(filter).sort({ scheduledDate: 1, createdAt: -1 });
    const records = typeof query?.populate === 'function' ? await query.populate('categories') : await query;
    const withContact = await this.withCustomerContact(records);
    return this.scrapTypesService ? this.scrapTypesService.withPickupScrapTypeNames(withContact) : withContact;
  }

  async listAdminPickups(status?: PickupStatus, date?: string): Promise<any[]> {
    const filter: Record<string, any> = {};
    if (status) filter.status = status;
    if (date) filter.scheduledDate = date;
    const query = this.pickupModel.find(filter).sort({ scheduledDate: -1, createdAt: -1 });
    const records = typeof query?.populate === 'function' ? await query.populate('categories') : await query;
    const pickups = this.scrapTypesService ? await this.scrapTypesService.withPickupScrapTypeNames(records) : records;
    return pickups;
  }

  async searchAdminPickups(options: { q?: string; status?: string; date?: string; pickupSize?: string; page: number; limit: number }) {
    const filter: Record<string, unknown> = {};
    if (options.q) filter.pickupCode = { $regex: options.q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' };
    if (options.status) filter.status = options.status;
    if (options.date) filter.scheduledDate = options.date;
    if (options.pickupSize) filter.pickupSize = options.pickupSize;
    const [rawItems, total] = await Promise.all([
      this.pickupModel.find(filter).select('pickupCode status pickupSize scheduledDate timeSlotSnapshot estimatedWeightSnapshot estimatedPieceCount addressSnapshot.line1 addressSnapshot.city addressSnapshot.pincode assignment.employeeName categories selectedScrapTypes selectedScrapTypeSnapshots settlementPreference customerUpiId').populate('categories').sort({ createdAt: -1, _id: -1 }).skip((options.page - 1) * options.limit).limit(options.limit).lean(),
      this.pickupModel.countDocuments(filter),
    ]);
    const items = this.scrapTypesService ? await this.scrapTypesService.withPickupScrapTypeNames(rawItems) : rawItems;
    return { items, total, page: options.page, limit: options.limit };
  }

  async updateCustomerPaymentMethod(pickupId: string, customerId: string, input: { settlementPreference: 'CASH' | 'UPI' | 'DONATE'; upiId?: string; donationRecipientId?: string }) {
    const pickup = await this.pickupModel.findOne({ _id: pickupId, customerId });
    if (!pickup) { throw new NotFoundException('Pickup not found'); }
    const lockedStatuses = new Set<string>([PickupStatus.SETTLED, PickupStatus.OTP_VERIFIED, PickupStatus.INVOICED, PickupStatus.PAYMENT_PENDING, PickupStatus.COMPLETED, PickupStatus.CANCELLED]);
    if (lockedStatuses.has(pickup.status)) { throw new BadRequestException('Payment method cannot be changed after settlement has started.'); }
    if (!['CASH', 'UPI'].includes(input.settlementPreference)) { throw new BadRequestException('Choose Cash or UPI as the payment method.'); }
    const trimmedUpi = typeof input.upiId === 'string' ? input.upiId.trim() : '';
    if (input.settlementPreference === 'UPI' && !/^[a-zA-Z0-9.\-_]{2,64}@[a-zA-Z0-9]{2,64}$/.test(trimmedUpi)) { throw new BadRequestException('Please enter a valid UPI ID (for example: name@upi).'); }
    if (!this.transactionRunner || !this.otpChallengeModel || !this.settlementModel) throw new ServiceUnavailableException('Payment preference updates require transactional OTP invalidation.');
    await this.transactionRunner.runInTransaction(async (session) => {
      const current = await this.pickupModel.findOne({ _id: pickupId, customerId }).session(session).exec();
      if (!current || lockedStatuses.has(current.status)) throw new ConflictException('Pickup payment method can no longer be changed.');
      if (await this.settlementModel!.exists({ pickupId: String(current._id) }).session(session)) throw new ConflictException('A settlement already exists for this pickup.');
      const changed = current.settlementPreference !== input.settlementPreference
        || (current.customerUpiId || '') !== (input.settlementPreference === 'UPI' ? trimmedUpi : '')
        || String(current.donationRecipientId || '') !== (input.settlementPreference === 'DONATE' ? input.donationRecipientId : '');
      if (!changed) return;
      current.settlementPreference = input.settlementPreference as any;
      current.customerUpiId = input.settlementPreference === 'UPI' ? trimmedUpi : null;
      current.donationRecipientId = input.settlementPreference === 'DONATE' ? input.donationRecipientId : null;
      await current.save({ session });
      await this.otpChallengeModel!.updateMany({ pickupId: String(current._id), purpose: OtpPurpose.PICKUP_COMPLETION, consumedAt: null }, { $set: { consumedAt: new Date() } }, { session });
      if (this.outboxService) {
        const assignedEmployee = current.assignment?.employeeProfileId
          ? await this.employeeProfileModel.findById(current.assignment.employeeProfileId).select('userId').session(session).lean()
          : null;
        await this.outboxService.createEvent('pickup.payment_details_changed', {
          pickupId: String(current._id), customerId: String(current.customerId),
          employeeUserId: assignedEmployee?.userId ? String(assignedEmployee.userId) : undefined,
        }, session);
      }
    });
    return { pickupId: pickup._id.toString(), settlementPreference: input.settlementPreference, customerUpiId: input.settlementPreference === 'UPI' ? trimmedUpi : null, donationRecipientId: input.settlementPreference === 'DONATE' ? input.donationRecipientId : null };
  }
}
