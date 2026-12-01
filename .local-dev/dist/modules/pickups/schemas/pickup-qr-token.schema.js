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
let PickupQrToken = class PickupQrToken {
    pickupId;
    tokenHash;
    expiresAt;
    usedAt;
};
__decorate([
    Prop({ type: MongooseSchema.Types.ObjectId, ref: 'Pickup', required: true, index: true }),
    __metadata("design:type", String)
], PickupQrToken.prototype, "pickupId", void 0);
__decorate([
    Prop({ required: true, index: true }),
    __metadata("design:type", String)
], PickupQrToken.prototype, "tokenHash", void 0);
__decorate([
    Prop({ required: true }),
    __metadata("design:type", Date)
], PickupQrToken.prototype, "expiresAt", void 0);
__decorate([
    Prop({ type: Date, default: null }),
    __metadata("design:type", Object)
], PickupQrToken.prototype, "usedAt", void 0);
PickupQrToken = __decorate([
    Schema({ collection: 'pickupqrtokens', timestamps: true })
], PickupQrToken);
export { PickupQrToken };
export const PickupQrTokenSchema = SchemaFactory.createForClass(PickupQrToken);
PickupQrTokenSchema.index({ pickupId: 1, usedAt: 1, expiresAt: 1 });
//# sourceMappingURL=pickup-qr-token.schema.js.map