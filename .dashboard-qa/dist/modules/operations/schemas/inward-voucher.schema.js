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
let InwardVoucher = class InwardVoucher {
    voucherNumber;
    channel;
    divisionId;
    divisionName;
    sellerName;
    sellerPhone;
    sellerType;
    vehicleReg;
    assignedCollectorName;
    truckGrossWeightKg;
    truckTareWeightKg;
    gstin;
    eWayBillNumber;
    items;
    totalGrossKg;
    totalDeductionKg;
    totalNetKg;
    grandTotalRupees;
    paymentMethod;
    paymentStatus;
    operatorName;
    status;
    reconciliationNotes;
    timestamp;
};
__decorate([
    Prop({ required: true, unique: true, uppercase: true, trim: true, index: true }),
    __metadata("design:type", String)
], InwardVoucher.prototype, "voucherNumber", void 0);
__decorate([
    Prop({
        required: true,
        enum: ['DOORSTEP_PICKUP', 'YARD_WALK_IN', 'B2B_COMMERCIAL'],
        default: 'YARD_WALK_IN',
        index: true,
    }),
    __metadata("design:type", String)
], InwardVoucher.prototype, "channel", void 0);
__decorate([
    Prop({ type: MongooseSchema.Types.Mixed, default: null, index: true }),
    __metadata("design:type", String)
], InwardVoucher.prototype, "divisionId", void 0);
__decorate([
    Prop({ default: 'Vijayawada Central Yard' }),
    __metadata("design:type", String)
], InwardVoucher.prototype, "divisionName", void 0);
__decorate([
    Prop({ required: true, trim: true }),
    __metadata("design:type", String)
], InwardVoucher.prototype, "sellerName", void 0);
__decorate([
    Prop({ default: '' }),
    __metadata("design:type", String)
], InwardVoucher.prototype, "sellerPhone", void 0);
__decorate([
    Prop({
        default: 'LOCAL_KABADIS',
        enum: ['HOUSEHOLD', 'LOCAL_KABADIS', 'TRADESMAN', 'CORPORATE_B2B', 'FIELD_PICKER'],
    }),
    __metadata("design:type", String)
], InwardVoucher.prototype, "sellerType", void 0);
__decorate([
    Prop({ default: '' }),
    __metadata("design:type", String)
], InwardVoucher.prototype, "vehicleReg", void 0);
__decorate([
    Prop({ default: '' }),
    __metadata("design:type", String)
], InwardVoucher.prototype, "assignedCollectorName", void 0);
__decorate([
    Prop({ default: 0 }),
    __metadata("design:type", Number)
], InwardVoucher.prototype, "truckGrossWeightKg", void 0);
__decorate([
    Prop({ default: 0 }),
    __metadata("design:type", Number)
], InwardVoucher.prototype, "truckTareWeightKg", void 0);
__decorate([
    Prop({ default: '' }),
    __metadata("design:type", String)
], InwardVoucher.prototype, "gstin", void 0);
__decorate([
    Prop({ default: '' }),
    __metadata("design:type", String)
], InwardVoucher.prototype, "eWayBillNumber", void 0);
__decorate([
    Prop({ type: Array, default: [] }),
    __metadata("design:type", Array)
], InwardVoucher.prototype, "items", void 0);
__decorate([
    Prop({ required: true, default: 0 }),
    __metadata("design:type", Number)
], InwardVoucher.prototype, "totalGrossKg", void 0);
__decorate([
    Prop({ default: 0 }),
    __metadata("design:type", Number)
], InwardVoucher.prototype, "totalDeductionKg", void 0);
__decorate([
    Prop({ required: true, default: 0 }),
    __metadata("design:type", Number)
], InwardVoucher.prototype, "totalNetKg", void 0);
__decorate([
    Prop({ required: true, default: 0 }),
    __metadata("design:type", Number)
], InwardVoucher.prototype, "grandTotalRupees", void 0);
__decorate([
    Prop({ default: 'CASH', enum: ['CASH', 'UPI_INSTANT', 'NEFT_RTGS'] }),
    __metadata("design:type", String)
], InwardVoucher.prototype, "paymentMethod", void 0);
__decorate([
    Prop({ default: 'PAID' }),
    __metadata("design:type", String)
], InwardVoucher.prototype, "paymentStatus", void 0);
__decorate([
    Prop({ default: 'System Operator' }),
    __metadata("design:type", String)
], InwardVoucher.prototype, "operatorName", void 0);
__decorate([
    Prop({
        default: 'RECEIVED_VERIFIED',
        enum: ['RECEIVED_VERIFIED', 'PENDING_WEIGHBRIDGE_TARE', 'SHORTAGE_FLAGGED'],
    }),
    __metadata("design:type", String)
], InwardVoucher.prototype, "status", void 0);
__decorate([
    Prop({ default: '' }),
    __metadata("design:type", String)
], InwardVoucher.prototype, "reconciliationNotes", void 0);
__decorate([
    Prop({ default: () => new Date().toLocaleTimeString() }),
    __metadata("design:type", String)
], InwardVoucher.prototype, "timestamp", void 0);
InwardVoucher = __decorate([
    Schema({ collection: 'operations_inward_vouchers', timestamps: true })
], InwardVoucher);
export { InwardVoucher };
export const InwardVoucherSchema = SchemaFactory.createForClass(InwardVoucher);
InwardVoucherSchema.index({ channel: 1, createdAt: -1 });
//# sourceMappingURL=inward-voucher.schema.js.map