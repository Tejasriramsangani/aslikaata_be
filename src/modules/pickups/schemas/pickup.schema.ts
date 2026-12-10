import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema } from 'mongoose';
import { randomUUID } from 'node:crypto';
import { PickupStatus, SettlementPreference } from './pickup-status.enum.js';

export type PickupDocument = HydratedDocument<Pickup>;

@Schema({ _id: false })
export class AddressSnapshot {
  @Prop({ type: String, required: true })
  line1: string;

  @Prop({ type: String, default: '' })
  line2?: string;

  @Prop({ type: String, default: '' })
  houseNumber?: string;

  @Prop({ type: String, required: true })
  city: string;

  @Prop({ type: String, required: true })
  state: string;

  @Prop({ type: String, required: true })
  pincode: string;

  @Prop({
    type: {
      type: String,
      enum: ['Point'],
      default: 'Point',
    },
    coordinates: {
      type: [Number],
      required: true,
    },
  })
  location: { type: string; coordinates: number[] };

  @Prop({ type: String, default: null })
  landmark?: string | null;
}
export const AddressSnapshotSchema = SchemaFactory.createForClass(AddressSnapshot);

@Schema({ _id: false })
export class TimeSlotSnapshot {
  @Prop({ type: String, required: true })
  startTime: string;

  @Prop({ type: String, required: true })
  endTime: string;

  @Prop({ type: String, required: true })
  displayLabel: string;
}
export const TimeSlotSnapshotSchema = SchemaFactory.createForClass(TimeSlotSnapshot);

@Schema({ _id: false })
export class WeightRangeSnapshot {
  @Prop({ type: String, required: true })
  name: string;

  @Prop({ type: String, required: true })
  displayLabel: string;

  @Prop({ type: Number, required: true })
  minGrams: number;

  @Prop({ type: Number, required: true })
  maxGrams: number;

  @Prop({ type: Boolean, default: false })
  isOpenEnded?: boolean;

  @Prop({ type: Number, min: 1 })
  revision?: number;
}
export const WeightRangeSnapshotSchema = SchemaFactory.createForClass(WeightRangeSnapshot);

@Schema({ _id: false })
export class PickupAssignment {
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'EmployeeProfile', required: true })
  employeeProfileId: string;

  @Prop({ type: String, required: true })
  employeeCode: string;

  @Prop({ type: String, required: true })
  employeeName: string;

  @Prop({ type: String, default: null })
  employeePhone?: string | null;

  @Prop({ type: String, required: true })
  vehicleType: string;

  @Prop({ type: String, required: true })
  vehicleNumber: string;

  @Prop({ type: Date, required: true, default: () => new Date() })
  assignedAt: Date;

  @Prop({ type: Date, default: null })
  acceptedAt?: Date | null;

  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', required: true })
  assignedBy: string;

  @Prop({ type: String, enum: ['AUTO', 'ADMIN', 'ROUTE'], default: 'ADMIN' })
  method?: string; // Addendum 1: AUTO (instant bulk), ADMIN (manual ops), ROUTE (weekly route run)

  @Prop({ type: String, default: null, maxlength: 300 })
  notes?: string | null;
}
export const PickupAssignmentSchema = SchemaFactory.createForClass(PickupAssignment);

@Schema({ _id: false })
export class ArrivalExceptionApproval {
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'EmployeeProfile', required: true })
  employeeProfileId: string;

  @Prop({ type: Date, required: true })
  assignedAt: Date;

  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', required: true })
  approvedBy: string;

  @Prop({ type: Date, required: true })
  approvedAt: Date;

  @Prop({ type: String, required: true, maxlength: 500 })
  reason: string;
}
export const ArrivalExceptionApprovalSchema = SchemaFactory.createForClass(ArrivalExceptionApproval);

@Schema({ _id: false })
export class OrderMeta {
  @Prop({ type: String, enum: ['BULK', 'WEEKLY'], required: true, default: 'BULK' })
  orderType: 'BULK' | 'WEEKLY';

  @Prop({ type: Number, required: true, default: 10 })
  limitKgApplied: number; // bulkLimitKg active when order was classified

  @Prop({ type: Number, required: true, default: 0 })
  rangeMinKg: number;

  @Prop({ type: Number, required: true, default: 0 })
  rangeMaxKg: number;

  @Prop({ type: Date, required: true, default: () => new Date() })
  decidedAt: Date;
}
export const OrderMetaSchema = SchemaFactory.createForClass(OrderMeta);

@Schema({ _id: false })
export class PickupTimestamps {
  @Prop({ type: Date, default: () => new Date() })
  requestedAt: Date;

  @Prop({ type: Date, default: null })
  scheduledAt?: Date | null;

  @Prop({ type: Date, default: null })
  assignedAt?: Date | null;

  @Prop({ type: Date, default: null })
  onTheWayAt?: Date | null;

  @Prop({ type: Date, default: null })
  arrivedAt?: Date | null;

  @Prop({ type: Date, default: null })
  verifiedAt?: Date | null;

  @Prop({ type: Date, default: null })
  startedAt?: Date | null;

  @Prop({ type: Date, default: null })
  weighingStartedAt?: Date | null;

  @Prop({ type: Date, default: null })
  measuredAt?: Date | null;

  @Prop({ type: Date, default: null })
  handoverAt?: Date | null;

  @Prop({ type: Date, default: null })
  reviewStartedAt?: Date | null;

  @Prop({ type: String, default: null })
  reviewStartedSummaryHash?: string | null;

  @Prop({ type: Date, default: null })
  confirmedAt?: Date | null;

  @Prop({ type: Date, default: null })
  settledAt?: Date | null;

  @Prop({ type: Date, default: null })
  otpVerifiedAt?: Date | null;

  @Prop({ type: Date, default: null })
  invoicedAt?: Date | null;

  @Prop({ type: Date, default: null })
  completedAt?: Date | null;

  @Prop({ type: Date, default: null })
  cancelledAt?: Date | null;

  @Prop({ type: Date, default: null })
  failedAt?: Date | null;
}
export const PickupTimestampsSchema = SchemaFactory.createForClass(PickupTimestamps);

@Schema({ _id: false })
export class PickupItemEvidence {
  @Prop({ type: String, default: undefined })
  evidenceId?: string;

  @Prop({ type: String, default: undefined })
  pieceId?: string;

  @Prop({ type: String, default: undefined })
  fileUrl?: string;

  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', required: true })
  uploadedBy: string;

  @Prop({ type: Date, required: true, default: () => new Date() })
  uploadedAt: Date;

  @Prop({ type: String, enum: ['VERIFIED', 'FINALIZED'], default: undefined })
  verificationStatus?: 'VERIFIED' | 'FINALIZED';

  @Prop({ type: Date, default: undefined })
  verifiedAt?: Date;

  @Prop({ type: Date, default: undefined })
  finalizedAt?: Date;
}
export const PickupItemEvidenceSchema = SchemaFactory.createForClass(PickupItemEvidence);

@Schema({ _id: false })
export class PickupItem {
  /** Server-issued immutable identity for this purchase line; historical rows may not have one. */
  @Prop({ type: String, default: undefined })
  lineItemId?: string;

  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'ScrapProduct', required: false, default: undefined })
  productId?: string;

  @Prop({ type: String, required: true })
  productName: string;

  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'ScrapCategory', required: false, default: undefined })
  categoryId?: string;

  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'ScrapSubcategory', default: null })
  subcategoryId?: string | null;

  @Prop({ type: Number, required: true, default: 0, min: 0 })
  grossWeightGrams: number;

  @Prop({ type: Number, required: true, default: 0, min: 0 })
  wastageGrams: number;

  @Prop({ type: Number, required: true, default: 0, min: 0 })
  netWeightGrams: number;

  @Prop({ type: String, enum: ['FIXED_PER_KG', 'FIXED_PER_PIECE', 'RANGE_PER_PIECE'], default: 'FIXED_PER_KG' })
  pricingModel?: string;

  @Prop({ type: String, enum: ['KG', 'PIECE'], default: 'KG' })
  unit?: 'KG' | 'PIECE';

  @Prop({ type: Number, default: 0, min: 0 })
  pieceCount?: number;

  /** Stable server-owned identities for the pieces in this measured revision. */
  @Prop({ type: [String], default: [] })
  pieceIds?: string[];

  @Prop({ type: Number, default: null, min: 1 })
  appliedUnitRatePaise?: number | null;

  @Prop({ type: String, default: null })
  valuationReason?: string | null;

  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', default: null })
  evaluatedBy?: string | null;

  @Prop({ type: Date, default: null })
  evaluatedAt?: Date | null;

  @Prop({ type: String, default: null })
  wastageReason?: string | null;

  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'ScrapRate', required: false, default: undefined })
  rateId?: string;

  @Prop({ type: Number, required: true })
  ratePerKgSnapshot: number; // in integer paise

  @Prop({ type: Number, required: true })
  amount: number; // in integer paise

  /** Employee evidence is attached to its exact measured line; customer photos live on Pickup.photos. */
  @Prop({ type: [PickupItemEvidenceSchema], default: [] })
  purchaseEvidence: PickupItemEvidence[];
}
export const PickupItemSchema = SchemaFactory.createForClass(PickupItem);

/** Server-owned pre-measurement purchase line. Its ID remains stable through edits/retries. */
@Schema({ _id: false })
export class PickupDraftPurchaseLine {
  @Prop({ type: String, required: true, default: () => randomUUID() })
  lineItemId: string;

  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'ScrapProduct', required: false, default: null })
  productId?: string | null;

  @Prop({ type: Boolean, default: false })
  isCustom?: boolean;

  @Prop({ type: String, default: null })
  categoryName?: string | null;

  @Prop({ type: String, default: null })
  productName?: string | null;

  @Prop({ type: String, enum: ['KG', 'PIECE'], default: null })
  measurementType?: 'KG' | 'PIECE' | null;

  @Prop({ type: Number, default: null })
  quantity?: number | null;

  @Prop({ type: Number, default: null })
  manualRatePaise?: number | null;

  @Prop({ type: Number, default: null })
  amountPaise?: number | null;

  @Prop({ type: String, required: true })
  createdByEmployeeUserId: string;

  @Prop({ type: String, required: true })
  idempotencyKey: string;

  /** Active piece slots survive review/edit cycles and photo replacement. */
  @Prop({ type: [String], default: [] })
  pieceIds?: string[];

  @Prop({ type: Boolean, required: true, default: false })
  customerRequested: boolean;

  @Prop({ type: Date, required: true, default: () => new Date() })
  createdAt: Date;

  @Prop({ type: Date, default: null })
  removedAt?: Date | null;
}
export const PickupDraftPurchaseLineSchema = SchemaFactory.createForClass(PickupDraftPurchaseLine);

@Schema({ _id: false })
export class PickupTotals {
  @Prop({ type: Number, required: true, default: 0 })
  grossWeightGrams: number;

  @Prop({ type: Number, required: true, default: 0 })
  wastageGrams: number;

  @Prop({ type: Number, required: true, default: 0 })
  netWeightGrams: number;

  @Prop({ type: Number, required: true, default: 0, min: 0 })
  totalPieceCount: number;

  @Prop({ type: Number, required: true, default: 0 })
  totalAmount: number; // in integer paise
}
export const PickupTotalsSchema = SchemaFactory.createForClass(PickupTotals);

@Schema({ _id: false })
export class PickupConfirmation {
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', default: null })
  confirmedBy?: string | null;

  @Prop({ type: String, default: 'IN_APP' })
  method: string;

  @Prop({ type: String, default: null })
  summaryHash?: string | null;

  @Prop({ type: Date, default: null })
  confirmedAt?: Date | null;
}
export const PickupConfirmationSchema = SchemaFactory.createForClass(PickupConfirmation);

@Schema({ _id: false })
export class PickupClosure {
  @Prop({ type: String, default: null })
  reason?: string | null;

  @Prop({ type: String, default: null })
  notes?: string | null;

  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', default: null })
  closedBy?: string | null;
}
export const PickupClosureSchema = SchemaFactory.createForClass(PickupClosure);

@Schema({ _id: false })
export class PickupPreparation {
  @Prop({ type: [String], default: [] })
  tools: string[];

  @Prop({ type: String, default: '' })
  remarks: string;
}
export const PickupPreparationSchema = SchemaFactory.createForClass(PickupPreparation);

@Schema({ _id: false })
export class PickupPhoto {
  @Prop({ type: String, required: true })
  fileUrl: string;

  @Prop({ type: Date, default: () => new Date() })
  uploadedAt: Date;
}
export const PickupPhotoSchema = SchemaFactory.createForClass(PickupPhoto);

// All pickup document saves participate in version-based compare-and-swap.
// Direct update queries must also include and increment __v explicitly.
@Schema({ collection: 'pickups', timestamps: true, optimisticConcurrency: true })
export class Pickup {
  /** Transactional write fence for final customer authorization issuance. */
  @Prop({ type: Number, required: true, default: 0 })
  authorizationWriteVersion: number;
  @Prop({ type: Number, required: true, default: 0 })
  assignmentRevision: number;
  @Prop({ type: Number, required: true, default: 0 })
  summaryVersion: number;
  @Prop({ type: String, enum: ['SMALL', 'LARGE'], default: null })
  pickupSize?: 'SMALL' | 'LARGE' | null;
  @Prop({ type: String, required: true, unique: true, index: true })
  pickupCode: string;

  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', required: true, index: true })
  customerId: string;

  @Prop({ type: AddressSnapshotSchema, required: true })
  addressSnapshot: AddressSnapshot;

  @Prop({ type: String, required: true, index: true })
  scheduledDate: string; // "YYYY-MM-DD"

  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'TimeSlot', required: true })
  timeSlotId: string;

  @Prop({ type: TimeSlotSnapshotSchema, required: true })
  timeSlotSnapshot: TimeSlotSnapshot;

  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'WeightRange', default: null })
  estimatedWeightRangeId?: string | null;

  @Prop({ type: WeightRangeSnapshotSchema, default: null })
  estimatedWeightSnapshot?: WeightRangeSnapshot | null;

  @Prop({ type: Number, default: null, min: 1, max: 100000 })
  estimatedPieceCount?: number | null;

  @Prop({ type: [{ type: MongooseSchema.Types.ObjectId, ref: 'ScrapCategory' }], default: [] })
  categories: string[];

  /** Customer-declared indicative quick scrap types (independent of official 5-category catalogue). */
  @Prop({ type: [String], default: [] })
  selectedScrapTypes?: string[];

  /** Immutable booking-time snapshots of customer-selected scrap types for historical protection. */
  @Prop({
    type: [
      {
        _id: false,
        id: { type: String },
        code: { type: String, required: true },
        name: { type: String, required: true },
        imageUrl: { type: String, default: null },
        fallbackEmoji: { type: String, default: '♻️' },
        mappedProductIds: { type: [String], default: [] },
      },
    ],
    default: [],
  })
  selectedScrapTypeSnapshots?: Array<{
    id?: string;
    code: string;
    name: string;
    imageUrl?: string | null;
    fallbackEmoji?: string;
    mappedProductIds?: string[];
  }>;

  /** Customer-declared materials at booking time. Settlement still uses immutable measured-item snapshots. */
  @Prop({ type: [{ type: MongooseSchema.Types.ObjectId, ref: 'ScrapProduct' }], default: [] })
  requestedProducts: string[];

  @Prop({ type: String, required: true, enum: SettlementPreference, default: SettlementPreference.CASH })
  settlementPreference: SettlementPreference;

  /** Customer-selected destination for an employee-initiated manual UPI payment. */
  @Prop({ type: String, default: null, trim: true, maxlength: 129 })
  customerUpiId?: string | null;

  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'DonationRecipient', default: null })
  donationRecipientId?: string | null;

  @Prop({ type: String, required: true, enum: PickupStatus, default: PickupStatus.REQUESTED, index: true })
  status: PickupStatus;

  @Prop({ type: PickupAssignmentSchema, default: null })
  assignment?: PickupAssignment | null;

  @Prop({ type: ArrivalExceptionApprovalSchema, default: null })
  arrivalExceptionApproval?: ArrivalExceptionApproval | null;

  @Prop({ type: PickupTimestampsSchema, default: () => ({ requestedAt: new Date() }) })
  timestamps: PickupTimestamps;

  @Prop({ type: PickupPreparationSchema, default: () => ({ tools: [], remarks: '' }) })
  preparation: PickupPreparation;

  @Prop({ type: [PickupPhotoSchema], default: [] })
  photos: PickupPhoto[];

  @Prop({ type: [PickupItemSchema], default: [] })
  items: PickupItem[];

  /** Review versions remain available after an employee opens a new editable revision. */
  @Prop({ type: [MongooseSchema.Types.Mixed], default: [] })
  reviewSnapshots: Array<{ revisionVersion: number; summaryVersion: number; summaryHash: string | null; items: PickupItem[]; totals: PickupTotals; savedAt: Date }>;

  /** Draft lines are stored on the pickup so IDs survive app/backend restarts and retries. */
  @Prop({ type: [PickupDraftPurchaseLineSchema], default: [] })
  purchaseDraftLines: PickupDraftPurchaseLine[];

  @Prop({ type: PickupTotalsSchema, default: () => ({ grossWeightGrams: 0, wastageGrams: 0, netWeightGrams: 0, totalAmount: 0 }) })
  totals: PickupTotals;

  @Prop({ type: PickupConfirmationSchema, default: () => ({}) })
  confirmation: PickupConfirmation;

  @Prop({ type: PickupClosureSchema, default: () => ({}) })
  closure: PickupClosure;

  @Prop({ type: OrderMetaSchema, default: () => ({ orderType: 'BULK', limitKgApplied: 10, rangeMinKg: 0, rangeMaxKg: 10, decidedAt: new Date() }) })
  orderMeta: OrderMeta;

  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'Division', default: null })
  divisionId?: string | null;

  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'RouteRun', default: null })
  routeRunId?: string | null;

  @Prop({ type: Number, default: null })
  stopSequence?: number | null;

  @Prop({ type: Boolean, default: false, index: true })
  unassigned: boolean;

  @Prop({ type: Boolean, default: false })
  needsAdminReview: boolean;

  createdAt?: Date;
  updatedAt?: Date;
  @Prop({
    type: {
      startedAt: { type: Date, default: null },
      expiresAt: { type: Date, default: null },
      closedAt: { type: Date, default: null },
      closureReason: { type: String, default: null },
      revisionVersion: { type: Number, default: 1 },
      extensions: {
        type: [
          {
            extendedByAdminId: { type: String, required: true },
            reason: { type: String, required: true },
            previousExpiresAt: { type: Date, required: true },
            newExpiresAt: { type: Date, required: true },
            extendedAt: { type: Date, required: true },
          },
        ],
        default: [],
      },
    },
    default: null,
  })
  collectionSession?: {
    startedAt?: Date | null;
    expiresAt?: Date | null;
    closedAt?: Date | null;
    closureReason?: string | null;
    revisionVersion?: number;
    extensions?: Array<{
      extendedByAdminId: string;
      reason: string;
      previousExpiresAt: Date;
      newExpiresAt: Date;
      extendedAt: Date;
    }>;
  } | null;
}

export const PickupSchema = SchemaFactory.createForClass(Pickup);
PickupSchema.index({ status: 1, scheduledDate: 1 });
PickupSchema.index({ 'assignment.employeeProfileId': 1, status: 1 });
PickupSchema.index({ customerId: 1, createdAt: -1 });
PickupSchema.index({ 'addressSnapshot.pincode': 1 });
PickupSchema.index({ 'timestamps.completedAt': 1 });
PickupSchema.index({ 'orderMeta.orderType': 1, status: 1 });
PickupSchema.index({ divisionId: 1, status: 1 });
PickupSchema.index({ divisionId: 1, scheduledDate: 1, createdAt: -1 });
PickupSchema.index({ unassigned: 1, createdAt: -1 });
