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
let SupportTicket = class SupportTicket {
    customerId;
    ticketCode;
    subject;
    category;
    priority;
    description;
    status;
    createdBy;
    assignedTo;
};
__decorate([
    Prop({ required: true, index: true }),
    __metadata("design:type", String)
], SupportTicket.prototype, "customerId", void 0);
__decorate([
    Prop({ required: true, unique: true, index: true }),
    __metadata("design:type", String)
], SupportTicket.prototype, "ticketCode", void 0);
__decorate([
    Prop({ required: true, trim: true, maxlength: 160 }),
    __metadata("design:type", String)
], SupportTicket.prototype, "subject", void 0);
__decorate([
    Prop({ required: true, trim: true, maxlength: 80 }),
    __metadata("design:type", String)
], SupportTicket.prototype, "category", void 0);
__decorate([
    Prop({ required: true, enum: ['LOW', 'NORMAL', 'HIGH', 'URGENT'], default: 'NORMAL' }),
    __metadata("design:type", String)
], SupportTicket.prototype, "priority", void 0);
__decorate([
    Prop({ required: true, trim: true, maxlength: 4000 }),
    __metadata("design:type", String)
], SupportTicket.prototype, "description", void 0);
__decorate([
    Prop({ required: true, enum: ['OPEN', 'IN_PROGRESS', 'ESCALATED', 'RESOLVED'], default: 'OPEN', index: true }),
    __metadata("design:type", String)
], SupportTicket.prototype, "status", void 0);
__decorate([
    Prop({ required: true }),
    __metadata("design:type", String)
], SupportTicket.prototype, "createdBy", void 0);
__decorate([
    Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', default: null }),
    __metadata("design:type", Object)
], SupportTicket.prototype, "assignedTo", void 0);
SupportTicket = __decorate([
    Schema({ collection: 'supporttickets', timestamps: true })
], SupportTicket);
export { SupportTicket };
export const SupportTicketSchema = SchemaFactory.createForClass(SupportTicket);
let SupportTicketEvent = class SupportTicketEvent {
    customerId;
    ticketId;
    eventType;
    actor;
    changes;
};
__decorate([
    Prop({ required: true, index: true }),
    __metadata("design:type", String)
], SupportTicketEvent.prototype, "customerId", void 0);
__decorate([
    Prop({ required: true, index: true }),
    __metadata("design:type", String)
], SupportTicketEvent.prototype, "ticketId", void 0);
__decorate([
    Prop({ required: true }),
    __metadata("design:type", String)
], SupportTicketEvent.prototype, "eventType", void 0);
__decorate([
    Prop({ type: Object, required: true }),
    __metadata("design:type", Object)
], SupportTicketEvent.prototype, "actor", void 0);
__decorate([
    Prop({ type: Object, default: {} }),
    __metadata("design:type", Object)
], SupportTicketEvent.prototype, "changes", void 0);
SupportTicketEvent = __decorate([
    Schema({ collection: 'supportticketevents', timestamps: { createdAt: 'occurredAt', updatedAt: false } })
], SupportTicketEvent);
export { SupportTicketEvent };
export const SupportTicketEventSchema = SchemaFactory.createForClass(SupportTicketEvent);
SupportTicketEventSchema.index({ customerId: 1, occurredAt: -1 });
//# sourceMappingURL=support-ticket.schema.js.map