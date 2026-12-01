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
export var OutboxStatus;
(function (OutboxStatus) {
    OutboxStatus["PENDING"] = "PENDING";
    OutboxStatus["PROCESSING"] = "PROCESSING";
    OutboxStatus["PUBLISHED"] = "PUBLISHED";
    OutboxStatus["FAILED"] = "FAILED";
})(OutboxStatus || (OutboxStatus = {}));
let OutboxEvent = class OutboxEvent {
    eventType;
    payload;
    status;
    retryCount;
    error;
};
__decorate([
    Prop({ required: true }),
    __metadata("design:type", String)
], OutboxEvent.prototype, "eventType", void 0);
__decorate([
    Prop({ type: MongooseSchema.Types.Mixed, required: true }),
    __metadata("design:type", Object)
], OutboxEvent.prototype, "payload", void 0);
__decorate([
    Prop({ type: String, required: true, enum: OutboxStatus, default: OutboxStatus.PENDING }),
    __metadata("design:type", String)
], OutboxEvent.prototype, "status", void 0);
__decorate([
    Prop({ type: Number, default: 0 }),
    __metadata("design:type", Number)
], OutboxEvent.prototype, "retryCount", void 0);
__decorate([
    Prop({ type: String, default: null }),
    __metadata("design:type", String)
], OutboxEvent.prototype, "error", void 0);
OutboxEvent = __decorate([
    Schema({ collection: 'outboxevents', timestamps: { createdAt: 'occurredAt', updatedAt: 'processedAt' } })
], OutboxEvent);
export { OutboxEvent };
export const OutboxEventSchema = SchemaFactory.createForClass(OutboxEvent);
OutboxEventSchema.index({ status: 1, occurredAt: 1 });
//# sourceMappingURL=outbox-event.schema.js.map