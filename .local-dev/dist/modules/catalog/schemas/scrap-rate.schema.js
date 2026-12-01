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
let ScrapRate = class ScrapRate {
    productId;
    ratePerKg;
    effectiveFrom;
    effectiveTo;
    marketBenchmarkRate;
    marginDelta;
    marginType;
    createdById;
};
__decorate([
    Prop({ type: MongooseSchema.Types.ObjectId, ref: 'ScrapProduct', required: true, index: true }),
    __metadata("design:type", String)
], ScrapRate.prototype, "productId", void 0);
__decorate([
    Prop({ required: true, min: 0 }),
    __metadata("design:type", Number)
], ScrapRate.prototype, "ratePerKg", void 0);
__decorate([
    Prop({ required: true, default: () => new Date() }),
    __metadata("design:type", Date)
], ScrapRate.prototype, "effectiveFrom", void 0);
__decorate([
    Prop({ type: Date, default: null }),
    __metadata("design:type", Object)
], ScrapRate.prototype, "effectiveTo", void 0);
__decorate([
    Prop({ type: Number, default: 0 }),
    __metadata("design:type", Number)
], ScrapRate.prototype, "marketBenchmarkRate", void 0);
__decorate([
    Prop({ type: Number, default: 0 }),
    __metadata("design:type", Number)
], ScrapRate.prototype, "marginDelta", void 0);
__decorate([
    Prop({ type: String, default: 'FLAT' }),
    __metadata("design:type", String)
], ScrapRate.prototype, "marginType", void 0);
__decorate([
    Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', required: true }),
    __metadata("design:type", String)
], ScrapRate.prototype, "createdById", void 0);
ScrapRate = __decorate([
    Schema({ collection: 'scraprates', timestamps: { createdAt: true, updatedAt: false } })
], ScrapRate);
export { ScrapRate };
export const ScrapRateSchema = SchemaFactory.createForClass(ScrapRate);
ScrapRateSchema.index({ productId: 1, effectiveFrom: -1 });
ScrapRateSchema.index({ productId: 1, effectiveTo: 1 });
ScrapRateSchema.index({ productId: 1 }, { unique: true, partialFilterExpression: { effectiveTo: null }, name: 'one_active_rate_per_product' });
//# sourceMappingURL=scrap-rate.schema.js.map