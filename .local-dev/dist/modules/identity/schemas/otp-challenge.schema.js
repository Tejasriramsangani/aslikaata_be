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
export var OtpPurpose;
(function (OtpPurpose) {
    OtpPurpose["LOGIN"] = "LOGIN";
    OtpPurpose["PICKUP_COMPLETION"] = "PICKUP_COMPLETION";
})(OtpPurpose || (OtpPurpose = {}));
let OtpChallenge = class OtpChallenge {
    mobile;
    purpose;
    pickupId;
    summaryHash;
    codeHash;
    channel;
    codeEnc;
    attempts;
    maxAttempts;
    expiresAt;
    resendCooldownUntil;
    consumedAt;
};
__decorate([
    Prop({ required: true, index: true }),
    __metadata("design:type", String)
], OtpChallenge.prototype, "mobile", void 0);
__decorate([
    Prop({ type: String, required: true, enum: OtpPurpose }),
    __metadata("design:type", String)
], OtpChallenge.prototype, "purpose", void 0);
__decorate([
    Prop({ type: MongooseSchema.Types.ObjectId, ref: 'Pickup', default: null }),
    __metadata("design:type", Object)
], OtpChallenge.prototype, "pickupId", void 0);
__decorate([
    Prop({ type: String, default: null }),
    __metadata("design:type", Object)
], OtpChallenge.prototype, "summaryHash", void 0);
__decorate([
    Prop({ required: true }),
    __metadata("design:type", String)
], OtpChallenge.prototype, "codeHash", void 0);
__decorate([
    Prop({ default: 'SMS' }),
    __metadata("design:type", String)
], OtpChallenge.prototype, "channel", void 0);
__decorate([
    Prop({ type: String, default: null }),
    __metadata("design:type", Object)
], OtpChallenge.prototype, "codeEnc", void 0);
__decorate([
    Prop({ default: 0 }),
    __metadata("design:type", Number)
], OtpChallenge.prototype, "attempts", void 0);
__decorate([
    Prop({ default: 3 }),
    __metadata("design:type", Number)
], OtpChallenge.prototype, "maxAttempts", void 0);
__decorate([
    Prop({ required: true }),
    __metadata("design:type", Date)
], OtpChallenge.prototype, "expiresAt", void 0);
__decorate([
    Prop({ required: true }),
    __metadata("design:type", Date)
], OtpChallenge.prototype, "resendCooldownUntil", void 0);
__decorate([
    Prop({ type: Date, default: null }),
    __metadata("design:type", Object)
], OtpChallenge.prototype, "consumedAt", void 0);
OtpChallenge = __decorate([
    Schema({ collection: 'otpchallenges', timestamps: true })
], OtpChallenge);
export { OtpChallenge };
export const OtpChallengeSchema = SchemaFactory.createForClass(OtpChallenge);
OtpChallengeSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
OtpChallengeSchema.index({ mobile: 1, purpose: 1, consumedAt: 1 });
//# sourceMappingURL=otp-challenge.schema.js.map