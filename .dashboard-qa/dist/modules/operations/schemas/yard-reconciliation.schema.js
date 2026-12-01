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
let YardReconciliation = class YardReconciliation {
    divisionId;
    date;
    vehicleReg;
    collectorCode;
    collectorName;
    routeDivision;
    expectedFieldPickupsCount;
    reportedFieldTotalKg;
    physicalYardScaleKg;
    weightVarianceKg;
    variancePercentage;
    status;
    verifiedAt;
    supervisorName;
    auditNotes;
};
__decorate([
    Prop({ type: MongooseSchema.Types.ObjectId, ref: 'Division', default: null, index: true }),
    __metadata("design:type", Object)
], YardReconciliation.prototype, "divisionId", void 0);
__decorate([
    Prop({ default: () => new Date().toISOString().split('T')[0] }),
    __metadata("design:type", String)
], YardReconciliation.prototype, "date", void 0);
__decorate([
    Prop({ required: true, uppercase: true, trim: true }),
    __metadata("design:type", String)
], YardReconciliation.prototype, "vehicleReg", void 0);
__decorate([
    Prop({ default: '' }),
    __metadata("design:type", String)
], YardReconciliation.prototype, "collectorCode", void 0);
__decorate([
    Prop({ required: true, trim: true }),
    __metadata("design:type", String)
], YardReconciliation.prototype, "collectorName", void 0);
__decorate([
    Prop({ default: 'Vijayawada Central' }),
    __metadata("design:type", String)
], YardReconciliation.prototype, "routeDivision", void 0);
__decorate([
    Prop({ default: 0 }),
    __metadata("design:type", Number)
], YardReconciliation.prototype, "expectedFieldPickupsCount", void 0);
__decorate([
    Prop({ required: true, default: 0 }),
    __metadata("design:type", Number)
], YardReconciliation.prototype, "reportedFieldTotalKg", void 0);
__decorate([
    Prop({ required: true, default: 0 }),
    __metadata("design:type", Number)
], YardReconciliation.prototype, "physicalYardScaleKg", void 0);
__decorate([
    Prop({ default: 0 }),
    __metadata("design:type", Number)
], YardReconciliation.prototype, "weightVarianceKg", void 0);
__decorate([
    Prop({ default: 0 }),
    __metadata("design:type", Number)
], YardReconciliation.prototype, "variancePercentage", void 0);
__decorate([
    Prop({
        default: 'PERFECT_MATCH',
        enum: ['PERFECT_MATCH', 'ACCEPTABLE_TOLERANCE', 'WEIGHT_SHORTAGE_FLAGGED'],
    }),
    __metadata("design:type", String)
], YardReconciliation.prototype, "status", void 0);
__decorate([
    Prop({ default: () => new Date().toLocaleTimeString() }),
    __metadata("design:type", String)
], YardReconciliation.prototype, "verifiedAt", void 0);
__decorate([
    Prop({ default: 'K. Venkat Rao' }),
    __metadata("design:type", String)
], YardReconciliation.prototype, "supervisorName", void 0);
__decorate([
    Prop({ default: '' }),
    __metadata("design:type", String)
], YardReconciliation.prototype, "auditNotes", void 0);
YardReconciliation = __decorate([
    Schema({ collection: 'operations_yard_reconciliations', timestamps: true })
], YardReconciliation);
export { YardReconciliation };
export const YardReconciliationSchema = SchemaFactory.createForClass(YardReconciliation);
//# sourceMappingURL=yard-reconciliation.schema.js.map