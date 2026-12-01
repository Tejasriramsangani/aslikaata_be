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
export var DailyStatScope;
(function (DailyStatScope) {
    DailyStatScope["OVERALL"] = "OVERALL";
    DailyStatScope["CATEGORY"] = "CATEGORY";
    DailyStatScope["PRODUCT"] = "PRODUCT";
    DailyStatScope["EMPLOYEE"] = "EMPLOYEE";
    DailyStatScope["PINCODE"] = "PINCODE";
})(DailyStatScope || (DailyStatScope = {}));
let DailyStat = class DailyStat {
    date;
    scope;
    refId;
    refKey;
    pickupsCompleted;
    pickupsCancelled;
    pickupsFailed;
    grossWeightGrams;
    wastageGrams;
    netWeightGrams;
    totalAmount;
    cashAmount;
    upiAmount;
    donationAmount;
    durationSecondsTotal;
    estimateVarianceGrams;
};
__decorate([
    Prop({ type: String, required: true, index: true }),
    __metadata("design:type", String)
], DailyStat.prototype, "date", void 0);
__decorate([
    Prop({ type: String, required: true, enum: DailyStatScope, index: true }),
    __metadata("design:type", String)
], DailyStat.prototype, "scope", void 0);
__decorate([
    Prop({ type: String, default: null, index: true }),
    __metadata("design:type", Object)
], DailyStat.prototype, "refId", void 0);
__decorate([
    Prop({ type: String, default: null, index: true }),
    __metadata("design:type", Object)
], DailyStat.prototype, "refKey", void 0);
__decorate([
    Prop({ type: Number, default: 0 }),
    __metadata("design:type", Number)
], DailyStat.prototype, "pickupsCompleted", void 0);
__decorate([
    Prop({ type: Number, default: 0 }),
    __metadata("design:type", Number)
], DailyStat.prototype, "pickupsCancelled", void 0);
__decorate([
    Prop({ type: Number, default: 0 }),
    __metadata("design:type", Number)
], DailyStat.prototype, "pickupsFailed", void 0);
__decorate([
    Prop({ type: Number, default: 0 }),
    __metadata("design:type", Number)
], DailyStat.prototype, "grossWeightGrams", void 0);
__decorate([
    Prop({ type: Number, default: 0 }),
    __metadata("design:type", Number)
], DailyStat.prototype, "wastageGrams", void 0);
__decorate([
    Prop({ type: Number, default: 0 }),
    __metadata("design:type", Number)
], DailyStat.prototype, "netWeightGrams", void 0);
__decorate([
    Prop({ type: Number, default: 0 }),
    __metadata("design:type", Number)
], DailyStat.prototype, "totalAmount", void 0);
__decorate([
    Prop({ type: Number, default: 0 }),
    __metadata("design:type", Number)
], DailyStat.prototype, "cashAmount", void 0);
__decorate([
    Prop({ type: Number, default: 0 }),
    __metadata("design:type", Number)
], DailyStat.prototype, "upiAmount", void 0);
__decorate([
    Prop({ type: Number, default: 0 }),
    __metadata("design:type", Number)
], DailyStat.prototype, "donationAmount", void 0);
__decorate([
    Prop({ type: Number, default: 0 }),
    __metadata("design:type", Number)
], DailyStat.prototype, "durationSecondsTotal", void 0);
__decorate([
    Prop({ type: Number, default: 0 }),
    __metadata("design:type", Number)
], DailyStat.prototype, "estimateVarianceGrams", void 0);
DailyStat = __decorate([
    Schema({ collection: 'dailystats', timestamps: true })
], DailyStat);
export { DailyStat };
export const DailyStatSchema = SchemaFactory.createForClass(DailyStat);
DailyStatSchema.index({ date: 1, scope: 1, refId: 1, refKey: 1 }, { unique: true });
//# sourceMappingURL=daily-stat.schema.js.map