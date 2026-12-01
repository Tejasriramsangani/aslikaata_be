import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema } from 'mongoose';

export type EmployeeProfileDocument = HydratedDocument<EmployeeProfile>;

export enum EmployeeStatus {
  ONBOARDING = 'ONBOARDING',
  PENDING_REVIEW = 'PENDING_REVIEW',
  APPROVED = 'APPROVED',
  SUSPENDED = 'SUSPENDED',
  REJECTED = 'REJECTED',
}

@Schema({ collection: 'employeeprofiles', timestamps: true })
export class EmployeeProfile {
  /** Approved comparison identifiers only; no raw bank or UPI destination is exposed here. */
  @Prop({ type: [{ method: String, fingerprint: String, active: Boolean, approvedBy: String,
    approvedAt: Date, revokedBy: String, revokedAt: Date }], default: [], select: false })
  paymentIdentityFingerprints?: Array<{ method: 'UPI' | 'BANK_TRANSFER'; fingerprint: string;
    active: boolean; approvedBy: string; approvedAt: Date; revokedBy?: string; revokedAt?: Date }>;
  /** Serializes P5 online commitment with the employee's next journey start. */
  @Prop({ type: Number, required: true, default: 0 })
  operationalGateVersion: number;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'Division', default: null, index: true })
  divisionId?: string | null;
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', required: true, unique: true, index: true })
  userId: string;

  @Prop({ required: true, unique: true, index: true })
  employeeCode: string; // e.g. EMP-101

  @Prop({ required: true, trim: true })
  fullName: string;

  /** Employee-controlled, provider-verified public profile image. No KYC media is exposed to customers. */
  @Prop({ type: String, default: null })
  profilePhotoUrl?: string | null;

  @Prop({ type: Object, default: null })
  profilePhotoAsset?: { provider: 'CLOUDINARY'; publicId: string; version: number; format: string; bytes: number; width: number; height: number } | null;

  @Prop({ type: String, trim: true, default: 'Collection Executive' })
  designation?: string;

  @Prop({ type: Date, default: null })
  dateOfBirth?: Date | null;

  @Prop({ type: String, default: null })
  gender?: string | null;

  @Prop({ type: String, required: true, enum: EmployeeStatus, default: EmployeeStatus.ONBOARDING, index: true })
  status: EmployeeStatus;

  /**
   * Duty switch, like a ride-hailing captain going online: only employees who are ON DUTY (and logged in)
   * are offered for new pickups on the admin assign screen. Employees start off duty and switch it themselves.
   */
  @Prop({ type: Boolean, default: false })
  onDuty: boolean;

  /** When the duty switch last changed (shows "shift ended at ..." after going off duty). */
  @Prop({ type: Date, default: null })
  dutyChangedAt?: Date | null;

  @Prop({ type: String, default: null })
  vehicleType?: string | null;

  @Prop({ type: String, default: null })
  vehicleNumber?: string | null;

  @Prop({ type: Date, default: null })
  approvedAt?: Date | null;

  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', default: null })
  approvedBy?: string | null;

  @Prop({ type: String, default: null })
  suspendedReason?: string | null;

  @Prop({ type: String, default: null })
  activeDeviceId?: string | null;

  /** Home address given in the freelancer request (set when created from a picker request). */
  @Prop({ type: Object, default: null })
  address?: Record<string, any> | null;

  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'PickerRequest', default: null })
  pickerRequestId?: string | null;
}

export const EmployeeProfileSchema = SchemaFactory.createForClass(EmployeeProfile);
EmployeeProfileSchema.index(
  { 'profilePhotoAsset.publicId': 1 },
  { unique: true, partialFilterExpression: { 'profilePhotoAsset.publicId': { $type: 'string' } } },
);
