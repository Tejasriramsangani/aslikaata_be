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
import { UserRole } from '../../../common/decorators/roles.decorator.js';
export { UserRole };
export var UserStatus;
(function (UserStatus) {
    UserStatus["ACTIVE"] = "ACTIVE";
    UserStatus["SUSPENDED"] = "SUSPENDED";
    UserStatus["DELETED"] = "DELETED";
})(UserStatus || (UserStatus = {}));
let User = class User {
    mobile;
    roles;
    status;
    termsVersion;
    termsAcceptedAt;
    lastLoginAt;
    deletedAt;
    anonymizedAt;
};
__decorate([
    Prop({ required: true, unique: true, index: true, trim: true }),
    __metadata("design:type", String)
], User.prototype, "mobile", void 0);
__decorate([
    Prop({
        type: [String],
        enum: UserRole,
        default: [UserRole.CUSTOMER],
    }),
    __metadata("design:type", Array)
], User.prototype, "roles", void 0);
__decorate([
    Prop({ type: String, required: true, enum: UserStatus, default: UserStatus.ACTIVE }),
    __metadata("design:type", String)
], User.prototype, "status", void 0);
__decorate([
    Prop({ default: '1.0' }),
    __metadata("design:type", String)
], User.prototype, "termsVersion", void 0);
__decorate([
    Prop({ default: () => new Date() }),
    __metadata("design:type", Date)
], User.prototype, "termsAcceptedAt", void 0);
__decorate([
    Prop({ type: Date, default: null }),
    __metadata("design:type", Object)
], User.prototype, "lastLoginAt", void 0);
__decorate([
    Prop({ type: Date, default: null }),
    __metadata("design:type", Object)
], User.prototype, "deletedAt", void 0);
__decorate([
    Prop({ type: Date, default: null }),
    __metadata("design:type", Object)
], User.prototype, "anonymizedAt", void 0);
User = __decorate([
    Schema({ collection: 'users', timestamps: true })
], User);
export { User };
export const UserSchema = SchemaFactory.createForClass(User);
//# sourceMappingURL=user.schema.js.map