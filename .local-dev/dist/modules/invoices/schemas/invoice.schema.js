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
export var InvoiceType;
(function (InvoiceType) {
    InvoiceType["CUSTOMER_TAX_INVOICE"] = "CUSTOMER_TAX_INVOICE";
    InvoiceType["DONATION_RECEIPT"] = "DONATION_RECEIPT";
})(InvoiceType || (InvoiceType = {}));
let InvoiceLineItem = class InvoiceLineItem {
    productId;
    productName;
    grossWeightGrams;
    wastageGrams;
    netWeightGrams;
    ratePerKgSnapshot;
    amount;
};
__decorate([
    Prop({ type: String, required: true }),
    __metadata("design:type", String)
], InvoiceLineItem.prototype, "productId", void 0);
__decorate([
    Prop({ type: String, required: true }),
    __metadata("design:type", String)
], InvoiceLineItem.prototype, "productName", void 0);
__decorate([
    Prop({ type: Number, required: true }),
    __metadata("design:type", Number)
], InvoiceLineItem.prototype, "grossWeightGrams", void 0);
__decorate([
    Prop({ type: Number, required: true, default: 0 }),
    __metadata("design:type", Number)
], InvoiceLineItem.prototype, "wastageGrams", void 0);
__decorate([
    Prop({ type: Number, required: true }),
    __metadata("design:type", Number)
], InvoiceLineItem.prototype, "netWeightGrams", void 0);
__decorate([
    Prop({ type: Number, required: true }),
    __metadata("design:type", Number)
], InvoiceLineItem.prototype, "ratePerKgSnapshot", void 0);
__decorate([
    Prop({ type: Number, required: true }),
    __metadata("design:type", Number)
], InvoiceLineItem.prototype, "amount", void 0);
InvoiceLineItem = __decorate([
    Schema({ _id: false })
], InvoiceLineItem);
export { InvoiceLineItem };
export const InvoiceLineItemSchema = SchemaFactory.createForClass(InvoiceLineItem);
let Invoice = class Invoice {
    pickupId;
    invoiceNumber;
    type;
    pdfUrl;
    lineItems;
    grossWeightGrams;
    wastageGrams;
    netWeightGrams;
    totalAmount;
    settlementDetails;
    issuedAt;
};
__decorate([
    Prop({ type: MongooseSchema.Types.ObjectId, ref: 'Pickup', required: true, unique: true, index: true }),
    __metadata("design:type", String)
], Invoice.prototype, "pickupId", void 0);
__decorate([
    Prop({ type: String, required: true, unique: true, index: true }),
    __metadata("design:type", String)
], Invoice.prototype, "invoiceNumber", void 0);
__decorate([
    Prop({ type: String, required: true, enum: InvoiceType, default: InvoiceType.CUSTOMER_TAX_INVOICE }),
    __metadata("design:type", String)
], Invoice.prototype, "type", void 0);
__decorate([
    Prop({ type: String, default: null }),
    __metadata("design:type", Object)
], Invoice.prototype, "pdfUrl", void 0);
__decorate([
    Prop({ type: [InvoiceLineItemSchema], required: true }),
    __metadata("design:type", Array)
], Invoice.prototype, "lineItems", void 0);
__decorate([
    Prop({ type: Number, required: true, min: 0 }),
    __metadata("design:type", Number)
], Invoice.prototype, "grossWeightGrams", void 0);
__decorate([
    Prop({ type: Number, required: true, min: 0 }),
    __metadata("design:type", Number)
], Invoice.prototype, "wastageGrams", void 0);
__decorate([
    Prop({ type: Number, required: true, min: 0 }),
    __metadata("design:type", Number)
], Invoice.prototype, "netWeightGrams", void 0);
__decorate([
    Prop({ type: Number, required: true, min: 0 }),
    __metadata("design:type", Number)
], Invoice.prototype, "totalAmount", void 0);
__decorate([
    Prop({ type: Object, default: {} }),
    __metadata("design:type", Object)
], Invoice.prototype, "settlementDetails", void 0);
__decorate([
    Prop({ type: Date, required: true, default: () => new Date() }),
    __metadata("design:type", Date)
], Invoice.prototype, "issuedAt", void 0);
Invoice = __decorate([
    Schema({ collection: 'invoices', timestamps: { createdAt: 'issuedAt', updatedAt: false } })
], Invoice);
export { Invoice };
export const InvoiceSchema = SchemaFactory.createForClass(Invoice);
//# sourceMappingURL=invoice.schema.js.map