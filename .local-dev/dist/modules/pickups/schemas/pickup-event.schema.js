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
import { PickupStatus } from './pickup-status.enum.js';
let EventActor = class EventActor {
    userId;
    role;
    name;
};
__decorate([
    Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', default: null }),
    __metadata("design:type", Object)
], EventActor.prototype, "userId", void 0);
__decorate([
    Prop({ type: String, required: true }),
    __metadata("design:type", String)
], EventActor.prototype, "role", void 0);
__decorate([
    Prop({ type: String, default: null }),
    __metadata("design:type", Object)
], EventActor.prototype, "name", void 0);
EventActor = __decorate([
    Schema({ _id: false })
], EventActor);
export { EventActor };
export const EventActorSchema = SchemaFactory.createForClass(EventActor);
let PickupEvent = class PickupEvent {
    pickupId;
    eventType;
    fromStatus;
    toStatus;
    actor;
    payload;
    occurredAt;
};
__decorate([
    Prop({ type: MongooseSchema.Types.ObjectId, ref: 'Pickup', required: true, index: true }),
    __metadata("design:type", String)
], PickupEvent.prototype, "pickupId", void 0);
__decorate([
    Prop({ type: String, required: true }),
    __metadata("design:type", String)
], PickupEvent.prototype, "eventType", void 0);
__decorate([
    Prop({ type: String, required: true, enum: PickupStatus }),
    __metadata("design:type", String)
], PickupEvent.prototype, "fromStatus", void 0);
__decorate([
    Prop({ type: String, required: true, enum: PickupStatus }),
    __metadata("design:type", String)
], PickupEvent.prototype, "toStatus", void 0);
__decorate([
    Prop({ type: EventActorSchema, required: true }),
    __metadata("design:type", EventActor)
], PickupEvent.prototype, "actor", void 0);
__decorate([
    Prop({ type: MongooseSchema.Types.Mixed, default: {} }),
    __metadata("design:type", Object)
], PickupEvent.prototype, "payload", void 0);
PickupEvent = __decorate([
    Schema({
        collection: 'pickupevents',
        timestamps: { createdAt: 'occurredAt', updatedAt: false },
    })
], PickupEvent);
export { PickupEvent };
export const PickupEventSchema = SchemaFactory.createForClass(PickupEvent);
PickupEventSchema.index({ pickupId: 1, occurredAt: 1 });
//# sourceMappingURL=pickup-event.schema.js.map