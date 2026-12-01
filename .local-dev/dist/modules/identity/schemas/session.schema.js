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
let Session = class Session {
    userId;
    refreshTokenHash;
    familyId;
    deviceInfo;
    expiresAt;
    revokedAt;
};
__decorate([
    Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', required: true, index: true }),
    __metadata("design:type", String)
], Session.prototype, "userId", void 0);
__decorate([
    Prop({ required: true }),
    __metadata("design:type", String)
], Session.prototype, "refreshTokenHash", void 0);
__decorate([
    Prop({ required: true, index: true }),
    __metadata("design:type", String)
], Session.prototype, "familyId", void 0);
__decorate([
    Prop({ type: MongooseSchema.Types.Mixed, default: {} }),
    __metadata("design:type", Object)
], Session.prototype, "deviceInfo", void 0);
__decorate([
    Prop({ required: true }),
    __metadata("design:type", Date)
], Session.prototype, "expiresAt", void 0);
__decorate([
    Prop({ type: Date, default: null }),
    __metadata("design:type", Object)
], Session.prototype, "revokedAt", void 0);
Session = __decorate([
    Schema({ collection: 'sessions', timestamps: true })
], Session);
export { Session };
export const SessionSchema = SchemaFactory.createForClass(Session);
SessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
//# sourceMappingURL=session.schema.js.map