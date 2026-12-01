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
let MarketRate = class MarketRate {
    marketKey;
    code;
    name;
    categoryCode;
    categoryName;
    ratePerKgPaise;
    previousRatePerKgPaise;
    source;
    rateUpdatedAt;
};
__decorate([
    Prop({ required: true, uppercase: true, trim: true, index: true }),
    __metadata("design:type", String)
], MarketRate.prototype, "marketKey", void 0);
__decorate([
    Prop({ required: true, uppercase: true, trim: true }),
    __metadata("design:type", String)
], MarketRate.prototype, "code", void 0);
__decorate([
    Prop({ required: true, trim: true }),
    __metadata("design:type", String)
], MarketRate.prototype, "name", void 0);
__decorate([
    Prop({ required: true, uppercase: true, trim: true }),
    __metadata("design:type", String)
], MarketRate.prototype, "categoryCode", void 0);
__decorate([
    Prop({ required: true, trim: true }),
    __metadata("design:type", String)
], MarketRate.prototype, "categoryName", void 0);
__decorate([
    Prop({ type: Number, default: 0, min: 0 }),
    __metadata("design:type", Number)
], MarketRate.prototype, "ratePerKgPaise", void 0);
__decorate([
    Prop({ type: Number, default: 0, min: 0 }),
    __metadata("design:type", Number)
], MarketRate.prototype, "previousRatePerKgPaise", void 0);
__decorate([
    Prop({ type: String, default: 'SEED' }),
    __metadata("design:type", String)
], MarketRate.prototype, "source", void 0);
__decorate([
    Prop({ type: Date, default: null }),
    __metadata("design:type", Object)
], MarketRate.prototype, "rateUpdatedAt", void 0);
MarketRate = __decorate([
    Schema({ collection: 'marketrates', timestamps: true })
], MarketRate);
export { MarketRate };
export const MarketRateSchema = SchemaFactory.createForClass(MarketRate);
MarketRateSchema.index({ marketKey: 1, code: 1 }, { unique: true });
//# sourceMappingURL=market-rate.schema.js.map