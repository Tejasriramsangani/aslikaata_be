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
export var NotificationType;
(function (NotificationType) {
    NotificationType["PICKUP_ASSIGNED"] = "PICKUP_ASSIGNED";
    NotificationType["PICKUP_ON_THE_WAY"] = "PICKUP_ON_THE_WAY";
    NotificationType["PICKUP_ARRIVED"] = "PICKUP_ARRIVED";
    NotificationType["PICKUP_RESCHEDULED"] = "PICKUP_RESCHEDULED";
    NotificationType["PICKUP_POSTPONED"] = "PICKUP_POSTPONED";
    NotificationType["PICKUP_CANCELLED"] = "PICKUP_CANCELLED";
    NotificationType["PICKUP_FAILED"] = "PICKUP_FAILED";
    NotificationType["PICKUP_COMPLETED"] = "PICKUP_COMPLETED";
    NotificationType["SUMMARY_READY"] = "SUMMARY_READY";
    NotificationType["PAYMENT_RECORDED"] = "PAYMENT_RECORDED";
    NotificationType["ACCOUNT_APPROVED"] = "ACCOUNT_APPROVED";
    NotificationType["GENERAL"] = "GENERAL";
})(NotificationType || (NotificationType = {}));
let AppNotification = class AppNotification {
    userId;
    type;
    title;
    body;
    data;
    readAt;
};
__decorate([
    Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', required: true, index: true }),
    __metadata("design:type", String)
], AppNotification.prototype, "userId", void 0);
__decorate([
    Prop({ type: String, enum: NotificationType, default: NotificationType.GENERAL }),
    __metadata("design:type", String)
], AppNotification.prototype, "type", void 0);
__decorate([
    Prop({ required: true, trim: true }),
    __metadata("design:type", String)
], AppNotification.prototype, "title", void 0);
__decorate([
    Prop({ required: true, trim: true }),
    __metadata("design:type", String)
], AppNotification.prototype, "body", void 0);
__decorate([
    Prop({ type: Object, default: {} }),
    __metadata("design:type", Object)
], AppNotification.prototype, "data", void 0);
__decorate([
    Prop({ type: Date, default: null }),
    __metadata("design:type", Object)
], AppNotification.prototype, "readAt", void 0);
AppNotification = __decorate([
    Schema({ collection: 'notifications', timestamps: true })
], AppNotification);
export { AppNotification };
export const AppNotificationSchema = SchemaFactory.createForClass(AppNotification);
AppNotificationSchema.index({ userId: 1, createdAt: -1 });
AppNotificationSchema.index({ userId: 1, readAt: 1 });
//# sourceMappingURL=notification.schema.js.map