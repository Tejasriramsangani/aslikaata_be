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
let CashFloat = class CashFloat {
    date;
    employeeCode;
    employeeName;
    vehicleReg;
    openingFloatRupees;
    issuedTime;
    issuedByAdmin;
    verifiedCustomerCashPayoutsRupees;
    approvedRouteExpensesRupees;
    expectedCashReturnRupees;
    actualPhysicalCashReturnedRupees;
    varianceRupees;
    reconciledTime;
    reconciledByAdmin;
    status;
    auditNotes;
};
__decorate([
    Prop({ default: () => new Date().toISOString().split('T')[0], index: true }),
    __metadata("design:type", String)
], CashFloat.prototype, "date", void 0);
__decorate([
    Prop({ required: true, trim: true, uppercase: true }),
    __metadata("design:type", String)
], CashFloat.prototype, "employeeCode", void 0);
__decorate([
    Prop({ required: true, trim: true }),
    __metadata("design:type", String)
], CashFloat.prototype, "employeeName", void 0);
__decorate([
    Prop({ default: 'AP 16 TX 4021' }),
    __metadata("design:type", String)
], CashFloat.prototype, "vehicleReg", void 0);
__decorate([
    Prop({ required: true, min: 0 }),
    __metadata("design:type", Number)
], CashFloat.prototype, "openingFloatRupees", void 0);
__decorate([
    Prop({ default: () => new Date().toLocaleTimeString() }),
    __metadata("design:type", String)
], CashFloat.prototype, "issuedTime", void 0);
__decorate([
    Prop({ default: 'Admin' }),
    __metadata("design:type", String)
], CashFloat.prototype, "issuedByAdmin", void 0);
__decorate([
    Prop({ default: 0 }),
    __metadata("design:type", Number)
], CashFloat.prototype, "verifiedCustomerCashPayoutsRupees", void 0);
__decorate([
    Prop({ default: 0 }),
    __metadata("design:type", Number)
], CashFloat.prototype, "approvedRouteExpensesRupees", void 0);
__decorate([
    Prop({ default: 0 }),
    __metadata("design:type", Number)
], CashFloat.prototype, "expectedCashReturnRupees", void 0);
__decorate([
    Prop({ default: null }),
    __metadata("design:type", Number)
], CashFloat.prototype, "actualPhysicalCashReturnedRupees", void 0);
__decorate([
    Prop({ default: 0 }),
    __metadata("design:type", Number)
], CashFloat.prototype, "varianceRupees", void 0);
__decorate([
    Prop({ default: '' }),
    __metadata("design:type", String)
], CashFloat.prototype, "reconciledTime", void 0);
__decorate([
    Prop({ default: '' }),
    __metadata("design:type", String)
], CashFloat.prototype, "reconciledByAdmin", void 0);
__decorate([
    Prop({
        default: 'ISSUED',
        enum: ['ISSUED', 'BALANCED', 'SHORTAGE_FLAGGED', 'SURPLUS_FLAGGED'],
        index: true,
    }),
    __metadata("design:type", String)
], CashFloat.prototype, "status", void 0);
__decorate([
    Prop({ default: '' }),
    __metadata("design:type", String)
], CashFloat.prototype, "auditNotes", void 0);
CashFloat = __decorate([
    Schema({ collection: 'operations_cash_floats', timestamps: true })
], CashFloat);
export { CashFloat };
export const CashFloatSchema = SchemaFactory.createForClass(CashFloat);
//# sourceMappingURL=cash-float.schema.js.map