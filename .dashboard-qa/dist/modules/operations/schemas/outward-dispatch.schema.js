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
let OutwardDispatch = class OutwardDispatch {
    divisionId;
    gatePassNumber;
    destinationMillName;
    destinationCity;
    categoryName;
    productName;
    dispatchedWeightKg;
    agreedMillRatePerKgRupees;
    inwardCostPerKgRupees;
    grossRealizedMarginRupees;
    totalInvoiceValueRupees;
    vehicleReg;
    driverName;
    driverPhone;
    eWayBillNumber;
    paymentStatus;
    dispatchTimestamp;
    authorizedBy;
};
__decorate([
    Prop({ type: MongooseSchema.Types.ObjectId, ref: 'Division', default: null, index: true }),
    __metadata("design:type", Object)
], OutwardDispatch.prototype, "divisionId", void 0);
__decorate([
    Prop({ required: true, unique: true, uppercase: true, trim: true }),
    __metadata("design:type", String)
], OutwardDispatch.prototype, "gatePassNumber", void 0);
__decorate([
    Prop({ required: true, trim: true }),
    __metadata("design:type", String)
], OutwardDispatch.prototype, "destinationMillName", void 0);
__decorate([
    Prop({ required: true, trim: true }),
    __metadata("design:type", String)
], OutwardDispatch.prototype, "destinationCity", void 0);
__decorate([
    Prop({ default: 'Metal' }),
    __metadata("design:type", String)
], OutwardDispatch.prototype, "categoryName", void 0);
__decorate([
    Prop({ required: true, trim: true }),
    __metadata("design:type", String)
], OutwardDispatch.prototype, "productName", void 0);
__decorate([
    Prop({ required: true, min: 0 }),
    __metadata("design:type", Number)
], OutwardDispatch.prototype, "dispatchedWeightKg", void 0);
__decorate([
    Prop({ required: true, min: 0 }),
    __metadata("design:type", Number)
], OutwardDispatch.prototype, "agreedMillRatePerKgRupees", void 0);
__decorate([
    Prop({ required: true, min: 0 }),
    __metadata("design:type", Number)
], OutwardDispatch.prototype, "inwardCostPerKgRupees", void 0);
__decorate([
    Prop({ required: true, default: 0 }),
    __metadata("design:type", Number)
], OutwardDispatch.prototype, "grossRealizedMarginRupees", void 0);
__decorate([
    Prop({ required: true, default: 0 }),
    __metadata("design:type", Number)
], OutwardDispatch.prototype, "totalInvoiceValueRupees", void 0);
__decorate([
    Prop({ required: true, uppercase: true, trim: true }),
    __metadata("design:type", String)
], OutwardDispatch.prototype, "vehicleReg", void 0);
__decorate([
    Prop({ default: '' }),
    __metadata("design:type", String)
], OutwardDispatch.prototype, "driverName", void 0);
__decorate([
    Prop({ default: '' }),
    __metadata("design:type", String)
], OutwardDispatch.prototype, "driverPhone", void 0);
__decorate([
    Prop({ default: '' }),
    __metadata("design:type", String)
], OutwardDispatch.prototype, "eWayBillNumber", void 0);
__decorate([
    Prop({
        default: 'PENDING_REMITTANCE',
        enum: ['PAID_FULL', 'PENDING_REMITTANCE', 'PARTIAL_30_DAYS'],
    }),
    __metadata("design:type", String)
], OutwardDispatch.prototype, "paymentStatus", void 0);
__decorate([
    Prop({ default: () => new Date().toISOString() }),
    __metadata("design:type", String)
], OutwardDispatch.prototype, "dispatchTimestamp", void 0);
__decorate([
    Prop({ default: 'Yard Manager' }),
    __metadata("design:type", String)
], OutwardDispatch.prototype, "authorizedBy", void 0);
OutwardDispatch = __decorate([
    Schema({ collection: 'operations_outward_dispatches', timestamps: true })
], OutwardDispatch);
export { OutwardDispatch };
export const OutwardDispatchSchema = SchemaFactory.createForClass(OutwardDispatch);
//# sourceMappingURL=outward-dispatch.schema.js.map