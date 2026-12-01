var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __metadata = (this && this.__metadata) || function (k, v) {
    if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
};
import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Schema as MongooseSchema } from 'mongoose';
import { PickupStatus, SettlementPreference } from './pickup-status.enum.js';
let AddressSnapshot = class AddressSnapshot {
    line1;
    line2;
    houseNumber;
    city;
    state;
    pincode;
    location;
    landmark;
};
__decorate([
    Prop({ type: String, required: true }),
    __metadata("design:type", String)
], AddressSnapshot.prototype, "line1", void 0);
__decorate([
    Prop({ type: String, default: '' }),
    __metadata("design:type", String)
], AddressSnapshot.prototype, "line2", void 0);
__decorate([
    Prop({ type: String, default: '' }),
    __metadata("design:type", String)
], AddressSnapshot.prototype, "houseNumber", void 0);
__decorate([
    Prop({ type: String, required: true }),
    __metadata("design:type", String)
], AddressSnapshot.prototype, "city", void 0);
__decorate([
    Prop({ type: String, required: true }),
    __metadata("design:type", String)
], AddressSnapshot.prototype, "state", void 0);
__decorate([
    Prop({ type: String, required: true }),
    __metadata("design:type", String)
], AddressSnapshot.prototype, "pincode", void 0);
__decorate([
    Prop({
        type: {
            type: String,
            enum: ['Point'],
            default: 'Point',
        },
        coordinates: {
            type: [Number],
            required: true,
        },
    }),
    __metadata("design:type", Object)
], AddressSnapshot.prototype, "location", void 0);
__decorate([
    Prop({ type: String, default: null }),
    __metadata("design:type", Object)
], AddressSnapshot.prototype, "landmark", void 0);
AddressSnapshot = __decorate([
    Schema({ _id: false })
], AddressSnapshot);
export { AddressSnapshot };
export const AddressSnapshotSchema = SchemaFactory.createForClass(AddressSnapshot);
let TimeSlotSnapshot = class TimeSlotSnapshot {
    startTime;
    endTime;
    displayLabel;
};
__decorate([
    Prop({ type: String, required: true }),
    __metadata("design:type", String)
], TimeSlotSnapshot.prototype, "startTime", void 0);
__decorate([
    Prop({ type: String, required: true }),
    __metadata("design:type", String)
], TimeSlotSnapshot.prototype, "endTime", void 0);
__decorate([
    Prop({ type: String, required: true }),
    __metadata("design:type", String)
], TimeSlotSnapshot.prototype, "displayLabel", void 0);
TimeSlotSnapshot = __decorate([
    Schema({ _id: false })
], TimeSlotSnapshot);
export { TimeSlotSnapshot };
export const TimeSlotSnapshotSchema = SchemaFactory.createForClass(TimeSlotSnapshot);
let WeightRangeSnapshot = class WeightRangeSnapshot {
    name;
    displayLabel;
    minGrams;
    maxGrams;
};
__decorate([
    Prop({ type: String, required: true }),
    __metadata("design:type", String)
], WeightRangeSnapshot.prototype, "name", void 0);
__decorate([
    Prop({ type: String, required: true }),
    __metadata("design:type", String)
], WeightRangeSnapshot.prototype, "displayLabel", void 0);
__decorate([
    Prop({ type: Number, required: true }),
    __metadata("design:type", Number)
], WeightRangeSnapshot.prototype, "minGrams", void 0);
__decorate([
    Prop({ type: Number, required: true }),
    __metadata("design:type", Number)
], WeightRangeSnapshot.prototype, "maxGrams", void 0);
WeightRangeSnapshot = __decorate([
    Schema({ _id: false })
], WeightRangeSnapshot);
export { WeightRangeSnapshot };
export const WeightRangeSnapshotSchema = SchemaFactory.createForClass(WeightRangeSnapshot);
let PickupAssignment = class PickupAssignment {
    employeeProfileId;
    employeeCode;
    employeeName;
    employeePhone;
    vehicleType;
    vehicleNumber;
    assignedAt;
    assignedBy;
    method;
};
__decorate([
    Prop({ type: MongooseSchema.Types.ObjectId, ref: 'EmployeeProfile', required: true }),
    __metadata("design:type", String)
], PickupAssignment.prototype, "employeeProfileId", void 0);
__decorate([
    Prop({ type: String, required: true }),
    __metadata("design:type", String)
], PickupAssignment.prototype, "employeeCode", void 0);
__decorate([
    Prop({ type: String, required: true }),
    __metadata("design:type", String)
], PickupAssignment.prototype, "employeeName", void 0);
__decorate([
    Prop({ type: String, default: null }),
    __metadata("design:type", Object)
], PickupAssignment.prototype, "employeePhone", void 0);
__decorate([
    Prop({ type: String, required: true }),
    __metadata("design:type", String)
], PickupAssignment.prototype, "vehicleType", void 0);
__decorate([
    Prop({ type: String, required: true }),
    __metadata("design:type", String)
], PickupAssignment.prototype, "vehicleNumber", void 0);
__decorate([
    Prop({ type: Date, required: true, default: () => new Date() }),
    __metadata("design:type", Date)
], PickupAssignment.prototype, "assignedAt", void 0);
__decorate([
    Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', required: true }),
    __metadata("design:type", String)
], PickupAssignment.prototype, "assignedBy", void 0);
__decorate([
    Prop({ type: String, enum: ['AUTO', 'ADMIN', 'ROUTE'], default: 'ADMIN' }),
    __metadata("design:type", String)
], PickupAssignment.prototype, "method", void 0);
PickupAssignment = __decorate([
    Schema({ _id: false })
], PickupAssignment);
export { PickupAssignment };
export const PickupAssignmentSchema = SchemaFactory.createForClass(PickupAssignment);
let OrderMeta = class OrderMeta {
    orderType;
    limitKgApplied;
    rangeMinKg;
    rangeMaxKg;
    decidedAt;
};
__decorate([
    Prop({ type: String, enum: ['BULK', 'WEEKLY'], required: true, default: 'BULK' }),
    __metadata("design:type", String)
], OrderMeta.prototype, "orderType", void 0);
__decorate([
    Prop({ type: Number, required: true, default: 10 }),
    __metadata("design:type", Number)
], OrderMeta.prototype, "limitKgApplied", void 0);
__decorate([
    Prop({ type: Number, required: true, default: 0 }),
    __metadata("design:type", Number)
], OrderMeta.prototype, "rangeMinKg", void 0);
__decorate([
    Prop({ type: Number, required: true, default: 0 }),
    __metadata("design:type", Number)
], OrderMeta.prototype, "rangeMaxKg", void 0);
__decorate([
    Prop({ type: Date, required: true, default: () => new Date() }),
    __metadata("design:type", Date)
], OrderMeta.prototype, "decidedAt", void 0);
OrderMeta = __decorate([
    Schema({ _id: false })
], OrderMeta);
export { OrderMeta };
export const OrderMetaSchema = SchemaFactory.createForClass(OrderMeta);
let PickupTimestamps = class PickupTimestamps {
    requestedAt;
    scheduledAt;
    assignedAt;
    onTheWayAt;
    arrivedAt;
    verifiedAt;
    startedAt;
    measuredAt;
    confirmedAt;
    settledAt;
    otpVerifiedAt;
    invoicedAt;
    completedAt;
    cancelledAt;
    failedAt;
};
__decorate([
    Prop({ type: Date, default: () => new Date() }),
    __metadata("design:type", Date)
], PickupTimestamps.prototype, "requestedAt", void 0);
__decorate([
    Prop({ type: Date, default: null }),
    __metadata("design:type", Object)
], PickupTimestamps.prototype, "scheduledAt", void 0);
__decorate([
    Prop({ type: Date, default: null }),
    __metadata("design:type", Object)
], PickupTimestamps.prototype, "assignedAt", void 0);
__decorate([
    Prop({ type: Date, default: null }),
    __metadata("design:type", Object)
], PickupTimestamps.prototype, "onTheWayAt", void 0);
__decorate([
    Prop({ type: Date, default: null }),
    __metadata("design:type", Object)
], PickupTimestamps.prototype, "arrivedAt", void 0);
__decorate([
    Prop({ type: Date, default: null }),
    __metadata("design:type", Object)
], PickupTimestamps.prototype, "verifiedAt", void 0);
__decorate([
    Prop({ type: Date, default: null }),
    __metadata("design:type", Object)
], PickupTimestamps.prototype, "startedAt", void 0);
__decorate([
    Prop({ type: Date, default: null }),
    __metadata("design:type", Object)
], PickupTimestamps.prototype, "measuredAt", void 0);
__decorate([
    Prop({ type: Date, default: null }),
    __metadata("design:type", Object)
], PickupTimestamps.prototype, "confirmedAt", void 0);
__decorate([
    Prop({ type: Date, default: null }),
    __metadata("design:type", Object)
], PickupTimestamps.prototype, "settledAt", void 0);
__decorate([
    Prop({ type: Date, default: null }),
    __metadata("design:type", Object)
], PickupTimestamps.prototype, "otpVerifiedAt", void 0);
__decorate([
    Prop({ type: Date, default: null }),
    __metadata("design:type", Object)
], PickupTimestamps.prototype, "invoicedAt", void 0);
__decorate([
    Prop({ type: Date, default: null }),
    __metadata("design:type", Object)
], PickupTimestamps.prototype, "completedAt", void 0);
__decorate([
    Prop({ type: Date, default: null }),
    __metadata("design:type", Object)
], PickupTimestamps.prototype, "cancelledAt", void 0);
__decorate([
    Prop({ type: Date, default: null }),
    __metadata("design:type", Object)
], PickupTimestamps.prototype, "failedAt", void 0);
PickupTimestamps = __decorate([
    Schema({ _id: false })
], PickupTimestamps);
export { PickupTimestamps };
export const PickupTimestampsSchema = SchemaFactory.createForClass(PickupTimestamps);
let PickupItem = class PickupItem {
    productId;
    productName;
    categoryId;
    grossWeightGrams;
    wastageGrams;
    netWeightGrams;
    wastageReason;
    rateId;
    ratePerKgSnapshot;
    amount;
};
__decorate([
    Prop({ type: MongooseSchema.Types.ObjectId, ref: 'ScrapProduct', required: true }),
    __metadata("design:type", String)
], PickupItem.prototype, "productId", void 0);
__decorate([
    Prop({ type: String, required: true }),
    __metadata("design:type", String)
], PickupItem.prototype, "productName", void 0);
__decorate([
    Prop({ type: MongooseSchema.Types.ObjectId, ref: 'ScrapCategory', required: true }),
    __metadata("design:type", String)
], PickupItem.prototype, "categoryId", void 0);
__decorate([
    Prop({ type: Number, required: true, min: 1 }),
    __metadata("design:type", Number)
], PickupItem.prototype, "grossWeightGrams", void 0);
__decorate([
    Prop({ type: Number, required: true, default: 0, min: 0 }),
    __metadata("design:type", Number)
], PickupItem.prototype, "wastageGrams", void 0);
__decorate([
    Prop({ type: Number, required: true, min: 1 }),
    __metadata("design:type", Number)
], PickupItem.prototype, "netWeightGrams", void 0);
__decorate([
    Prop({ type: String, default: null }),
    __metadata("design:type", Object)
], PickupItem.prototype, "wastageReason", void 0);
__decorate([
    Prop({ type: MongooseSchema.Types.ObjectId, ref: 'ScrapRate', required: true }),
    __metadata("design:type", String)
], PickupItem.prototype, "rateId", void 0);
__decorate([
    Prop({ type: Number, required: true }),
    __metadata("design:type", Number)
], PickupItem.prototype, "ratePerKgSnapshot", void 0);
__decorate([
    Prop({ type: Number, required: true }),
    __metadata("design:type", Number)
], PickupItem.prototype, "amount", void 0);
PickupItem = __decorate([
    Schema({ _id: false })
], PickupItem);
export { PickupItem };
export const PickupItemSchema = SchemaFactory.createForClass(PickupItem);
let PickupTotals = class PickupTotals {
    grossWeightGrams;
    wastageGrams;
    netWeightGrams;
    totalAmount;
};
__decorate([
    Prop({ type: Number, required: true, default: 0 }),
    __metadata("design:type", Number)
], PickupTotals.prototype, "grossWeightGrams", void 0);
__decorate([
    Prop({ type: Number, required: true, default: 0 }),
    __metadata("design:type", Number)
], PickupTotals.prototype, "wastageGrams", void 0);
__decorate([
    Prop({ type: Number, required: true, default: 0 }),
    __metadata("design:type", Number)
], PickupTotals.prototype, "netWeightGrams", void 0);
__decorate([
    Prop({ type: Number, required: true, default: 0 }),
    __metadata("design:type", Number)
], PickupTotals.prototype, "totalAmount", void 0);
PickupTotals = __decorate([
    Schema({ _id: false })
], PickupTotals);
export { PickupTotals };
export const PickupTotalsSchema = SchemaFactory.createForClass(PickupTotals);
let PickupConfirmation = class PickupConfirmation {
    confirmedBy;
    method;
    summaryHash;
    confirmedAt;
};
__decorate([
    Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', default: null }),
    __metadata("design:type", Object)
], PickupConfirmation.prototype, "confirmedBy", void 0);
__decorate([
    Prop({ type: String, default: 'IN_APP' }),
    __metadata("design:type", String)
], PickupConfirmation.prototype, "method", void 0);
__decorate([
    Prop({ type: String, default: null }),
    __metadata("design:type", Object)
], PickupConfirmation.prototype, "summaryHash", void 0);
__decorate([
    Prop({ type: Date, default: null }),
    __metadata("design:type", Object)
], PickupConfirmation.prototype, "confirmedAt", void 0);
PickupConfirmation = __decorate([
    Schema({ _id: false })
], PickupConfirmation);
export { PickupConfirmation };
export const PickupConfirmationSchema = SchemaFactory.createForClass(PickupConfirmation);
let PickupClosure = class PickupClosure {
    reason;
    notes;
    closedBy;
};
__decorate([
    Prop({ type: String, default: null }),
    __metadata("design:type", Object)
], PickupClosure.prototype, "reason", void 0);
__decorate([
    Prop({ type: String, default: null }),
    __metadata("design:type", Object)
], PickupClosure.prototype, "notes", void 0);
__decorate([
    Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', default: null }),
    __metadata("design:type", Object)
], PickupClosure.prototype, "closedBy", void 0);
PickupClosure = __decorate([
    Schema({ _id: false })
], PickupClosure);
export { PickupClosure };
export const PickupClosureSchema = SchemaFactory.createForClass(PickupClosure);
let PickupPreparation = class PickupPreparation {
    tools;
    remarks;
};
__decorate([
    Prop({ type: [String], default: [] }),
    __metadata("design:type", Array)
], PickupPreparation.prototype, "tools", void 0);
__decorate([
    Prop({ type: String, default: '' }),
    __metadata("design:type", String)
], PickupPreparation.prototype, "remarks", void 0);
PickupPreparation = __decorate([
    Schema({ _id: false })
], PickupPreparation);
export { PickupPreparation };
export const PickupPreparationSchema = SchemaFactory.createForClass(PickupPreparation);
let PickupPhoto = class PickupPhoto {
    fileUrl;
    uploadedAt;
};
__decorate([
    Prop({ type: String, required: true }),
    __metadata("design:type", String)
], PickupPhoto.prototype, "fileUrl", void 0);
__decorate([
    Prop({ type: Date, default: () => new Date() }),
    __metadata("design:type", Date)
], PickupPhoto.prototype, "uploadedAt", void 0);
PickupPhoto = __decorate([
    Schema({ _id: false })
], PickupPhoto);
export { PickupPhoto };
export const PickupPhotoSchema = SchemaFactory.createForClass(PickupPhoto);
let Pickup = class Pickup {
    pickupSize;
    pickupCode;
    customerId;
    addressSnapshot;
    scheduledDate;
    timeSlotId;
    timeSlotSnapshot;
    estimatedWeightRangeId;
    estimatedWeightSnapshot;
    categories;
    requestedProducts;
    settlementPreference;
    status;
    assignment;
    timestamps;
    preparation;
    photos;
    items;
    totals;
    confirmation;
    closure;
    orderMeta;
    divisionId;
    routeRunId;
    stopSequence;
    unassigned;
    needsAdminReview;
    createdAt;
    updatedAt;
};
__decorate([
    Prop({ type: String, enum: ['SMALL', 'LARGE'], default: null }),
    __metadata("design:type", Object)
], Pickup.prototype, "pickupSize", void 0);
__decorate([
    Prop({ type: String, required: true, unique: true, index: true }),
    __metadata("design:type", String)
], Pickup.prototype, "pickupCode", void 0);
__decorate([
    Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', required: true, index: true }),
    __metadata("design:type", String)
], Pickup.prototype, "customerId", void 0);
__decorate([
    Prop({ type: AddressSnapshotSchema, required: true }),
    __metadata("design:type", AddressSnapshot)
], Pickup.prototype, "addressSnapshot", void 0);
__decorate([
    Prop({ type: String, required: true, index: true }),
    __metadata("design:type", String)
], Pickup.prototype, "scheduledDate", void 0);
__decorate([
    Prop({ type: MongooseSchema.Types.ObjectId, ref: 'TimeSlot', required: true }),
    __metadata("design:type", String)
], Pickup.prototype, "timeSlotId", void 0);
__decorate([
    Prop({ type: TimeSlotSnapshotSchema, required: true }),
    __metadata("design:type", TimeSlotSnapshot)
], Pickup.prototype, "timeSlotSnapshot", void 0);
__decorate([
    Prop({ type: MongooseSchema.Types.ObjectId, ref: 'WeightRange', required: true }),
    __metadata("design:type", String)
], Pickup.prototype, "estimatedWeightRangeId", void 0);
__decorate([
    Prop({ type: WeightRangeSnapshotSchema, required: true }),
    __metadata("design:type", WeightRangeSnapshot)
], Pickup.prototype, "estimatedWeightSnapshot", void 0);
__decorate([
    Prop({ type: [{ type: MongooseSchema.Types.ObjectId, ref: 'ScrapCategory' }], default: [] }),
    __metadata("design:type", Array)
], Pickup.prototype, "categories", void 0);
__decorate([
    Prop({ type: [{ type: MongooseSchema.Types.ObjectId, ref: 'ScrapProduct' }], default: [] }),
    __metadata("design:type", Array)
], Pickup.prototype, "requestedProducts", void 0);
__decorate([
    Prop({ type: String, required: true, enum: SettlementPreference, default: SettlementPreference.CASH }),
    __metadata("design:type", String)
], Pickup.prototype, "settlementPreference", void 0);
__decorate([
    Prop({ type: String, required: true, enum: PickupStatus, default: PickupStatus.REQUESTED, index: true }),
    __metadata("design:type", String)
], Pickup.prototype, "status", void 0);
__decorate([
    Prop({ type: PickupAssignmentSchema, default: null }),
    __metadata("design:type", Object)
], Pickup.prototype, "assignment", void 0);
__decorate([
    Prop({ type: PickupTimestampsSchema, default: () => ({ requestedAt: new Date() }) }),
    __metadata("design:type", PickupTimestamps)
], Pickup.prototype, "timestamps", void 0);
__decorate([
    Prop({ type: PickupPreparationSchema, default: () => ({ tools: [], remarks: '' }) }),
    __metadata("design:type", PickupPreparation)
], Pickup.prototype, "preparation", void 0);
__decorate([
    Prop({ type: [PickupPhotoSchema], default: [] }),
    __metadata("design:type", Array)
], Pickup.prototype, "photos", void 0);
__decorate([
    Prop({ type: [PickupItemSchema], default: [] }),
    __metadata("design:type", Array)
], Pickup.prototype, "items", void 0);
__decorate([
    Prop({ type: PickupTotalsSchema, default: () => ({ grossWeightGrams: 0, wastageGrams: 0, netWeightGrams: 0, totalAmount: 0 }) }),
    __metadata("design:type", PickupTotals)
], Pickup.prototype, "totals", void 0);
__decorate([
    Prop({ type: PickupConfirmationSchema, default: () => ({}) }),
    __metadata("design:type", PickupConfirmation)
], Pickup.prototype, "confirmation", void 0);
__decorate([
    Prop({ type: PickupClosureSchema, default: () => ({}) }),
    __metadata("design:type", PickupClosure)
], Pickup.prototype, "closure", void 0);
__decorate([
    Prop({ type: OrderMetaSchema, default: () => ({ orderType: 'BULK', limitKgApplied: 10, rangeMinKg: 0, rangeMaxKg: 10, decidedAt: new Date() }) }),
    __metadata("design:type", OrderMeta)
], Pickup.prototype, "orderMeta", void 0);
__decorate([
    Prop({ type: MongooseSchema.Types.ObjectId, ref: 'Division', default: null }),
    __metadata("design:type", Object)
], Pickup.prototype, "divisionId", void 0);
__decorate([
    Prop({ type: MongooseSchema.Types.ObjectId, ref: 'RouteRun', default: null }),
    __metadata("design:type", Object)
], Pickup.prototype, "routeRunId", void 0);
__decorate([
    Prop({ type: Number, default: null }),
    __metadata("design:type", Object)
], Pickup.prototype, "stopSequence", void 0);
__decorate([
    Prop({ type: Boolean, default: false, index: true }),
    __metadata("design:type", Boolean)
], Pickup.prototype, "unassigned", void 0);
__decorate([
    Prop({ type: Boolean, default: false }),
    __metadata("design:type", Boolean)
], Pickup.prototype, "needsAdminReview", void 0);
Pickup = __decorate([
    Schema({ collection: 'pickups', timestamps: true, optimisticConcurrency: true })
], Pickup);
export { Pickup };
export const PickupSchema = SchemaFactory.createForClass(Pickup);
PickupSchema.index({ status: 1, scheduledDate: 1 });
PickupSchema.index({ 'assignment.employeeProfileId': 1, status: 1 });
PickupSchema.index({ customerId: 1, createdAt: -1 });
PickupSchema.index({ 'addressSnapshot.pincode': 1 });
PickupSchema.index({ 'timestamps.completedAt': 1 });
PickupSchema.index({ 'orderMeta.orderType': 1, status: 1 });
PickupSchema.index({ divisionId: 1, status: 1 });
PickupSchema.index({ unassigned: 1, createdAt: -1 });
//# sourceMappingURL=pickup.schema.js.map