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
let YardStock = class YardStock {
    divisionId;
    categoryName;
    productName;
    stage;
    yardLocation;
    currentTonnageKg;
    averageInwardCostPerKgRupees;
    marketWholesaleRatePerKgRupees;
    unrealizedGrossMarginRupees;
    lastUpdated;
};
__decorate([
    Prop({ type: MongooseSchema.Types.ObjectId, ref: 'Division', default: null, index: true }),
    __metadata("design:type", Object)
], YardStock.prototype, "divisionId", void 0);
__decorate([
    Prop({ required: true, trim: true }),
    __metadata("design:type", String)
], YardStock.prototype, "categoryName", void 0);
__decorate([
    Prop({ required: true, trim: true }),
    __metadata("design:type", String)
], YardStock.prototype, "productName", void 0);
__decorate([
    Prop({
        default: 'BALED_READY_FOR_SALE',
        enum: ['RAW_UNSORTED', 'SORTING_IN_PROGRESS', 'BALED_READY_FOR_SALE'],
    }),
    __metadata("design:type", String)
], YardStock.prototype, "stage", void 0);
__decorate([
    Prop({ default: 'Vijayawada Central - Bay A1' }),
    __metadata("design:type", String)
], YardStock.prototype, "yardLocation", void 0);
__decorate([
    Prop({ required: true, default: 0 }),
    __metadata("design:type", Number)
], YardStock.prototype, "currentTonnageKg", void 0);
__decorate([
    Prop({ required: true, default: 0 }),
    __metadata("design:type", Number)
], YardStock.prototype, "averageInwardCostPerKgRupees", void 0);
__decorate([
    Prop({ required: true, default: 0 }),
    __metadata("design:type", Number)
], YardStock.prototype, "marketWholesaleRatePerKgRupees", void 0);
__decorate([
    Prop({ required: true, default: 0 }),
    __metadata("design:type", Number)
], YardStock.prototype, "unrealizedGrossMarginRupees", void 0);
__decorate([
    Prop({ default: () => new Date().toISOString() }),
    __metadata("design:type", String)
], YardStock.prototype, "lastUpdated", void 0);
YardStock = __decorate([
    Schema({ collection: 'operations_yard_stock', timestamps: true })
], YardStock);
export { YardStock };
export const YardStockSchema = SchemaFactory.createForClass(YardStock);
YardStockSchema.index({ divisionId: 1, categoryName: 1, productName: 1, stage: 1, yardLocation: 1 }, { unique: true, partialFilterExpression: { divisionId: { $type: 'objectId' } }, name: 'location_stock_balance' });
//# sourceMappingURL=yard-stock.schema.js.map