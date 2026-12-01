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
export var SettlementType;
(function (SettlementType) {
    SettlementType["CASH"] = "CASH";
    SettlementType["UPI"] = "UPI";
    SettlementType["DONATE"] = "DONATE";
})(SettlementType || (SettlementType = {}));
export var SettlementStatus;
(function (SettlementStatus) {
    SettlementStatus["COMPLETED"] = "COMPLETED";
    SettlementStatus["PENDING"] = "PENDING";
    SettlementStatus["FAILED"] = "FAILED";
})(SettlementStatus || (SettlementStatus = {}));
let Settlement = class Settlement {
    pickupId;
    type;
    amount;
    status;
    upiReference;
    idempotencyKey;
    changedFromType;
    changeReason;
    donationRecipientId;
    receiptNumber;
    settledAt;
};
__decorate([
    Prop({ type: MongooseSchema.Types.ObjectId, ref: 'Pickup', required: true, unique: true, index: true }),
    __metadata("design:type", String)
], Settlement.prototype, "pickupId", void 0);
__decorate([
    Prop({ type: String, required: true, enum: SettlementType, index: true }),
    __metadata("design:type", String)
], Settlement.prototype, "type", void 0);
__decorate([
    Prop({ type: Number, required: true, min: 0 }),
    __metadata("design:type", Number)
], Settlement.prototype, "amount", void 0);
__decorate([
    Prop({ type: String, required: true, enum: SettlementStatus, default: SettlementStatus.COMPLETED, index: true }),
    __metadata("design:type", String)
], Settlement.prototype, "status", void 0);
__decorate([
    Prop({ type: String, default: null, trim: true }),
    __metadata("design:type", Object)
], Settlement.prototype, "upiReference", void 0);
__decorate([
    Prop({ type: String, required: true, unique: true, index: true }),
    __metadata("design:type", String)
], Settlement.prototype, "idempotencyKey", void 0);
__decorate([
    Prop({ type: String, default: null }),
    __metadata("design:type", Object)
], Settlement.prototype, "changedFromType", void 0);
__decorate([
    Prop({ type: String, default: null }),
    __metadata("design:type", Object)
], Settlement.prototype, "changeReason", void 0);
__decorate([
    Prop({ type: MongooseSchema.Types.ObjectId, ref: 'DonationRecipient', default: null }),
    __metadata("design:type", Object)
], Settlement.prototype, "donationRecipientId", void 0);
__decorate([
    Prop({ type: String, default: null }),
    __metadata("design:type", Object)
], Settlement.prototype, "receiptNumber", void 0);
__decorate([
    Prop({ type: Date, required: true, default: () => new Date(), index: true }),
    __metadata("design:type", Date)
], Settlement.prototype, "settledAt", void 0);
Settlement = __decorate([
    Schema({ collection: 'settlements', timestamps: true })
], Settlement);
export { Settlement };
export const SettlementSchema = SchemaFactory.createForClass(Settlement);
//# sourceMappingURL=settlement.schema.js.map