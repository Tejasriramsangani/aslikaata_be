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
let AdminCredential = class AdminCredential {
    divisionId;
    userId;
    email;
    passwordHash;
    name;
    role;
    assignedDivision;
    totpSecretEnc;
    isTotpEnabled;
    failedLoginAttempts;
    lockedUntil;
};
__decorate([
    Prop({ type: MongooseSchema.Types.ObjectId, ref: 'Division', default: null, index: true }),
    __metadata("design:type", Object)
], AdminCredential.prototype, "divisionId", void 0);
__decorate([
    Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', required: true }),
    __metadata("design:type", String)
], AdminCredential.prototype, "userId", void 0);
__decorate([
    Prop({ required: true, unique: true, index: true, lowercase: true, trim: true }),
    __metadata("design:type", String)
], AdminCredential.prototype, "email", void 0);
__decorate([
    Prop({ required: true }),
    __metadata("design:type", String)
], AdminCredential.prototype, "passwordHash", void 0);
__decorate([
    Prop({ type: String, default: 'Admin User' }),
    __metadata("design:type", String)
], AdminCredential.prototype, "name", void 0);
__decorate([
    Prop({ type: String, default: 'SUPER_ADMIN' }),
    __metadata("design:type", String)
], AdminCredential.prototype, "role", void 0);
__decorate([
    Prop({ type: String, default: 'All Andhra Divisions' }),
    __metadata("design:type", String)
], AdminCredential.prototype, "assignedDivision", void 0);
__decorate([
    Prop({ type: String, default: null }),
    __metadata("design:type", Object)
], AdminCredential.prototype, "totpSecretEnc", void 0);
__decorate([
    Prop({ default: false }),
    __metadata("design:type", Boolean)
], AdminCredential.prototype, "isTotpEnabled", void 0);
__decorate([
    Prop({ default: 0 }),
    __metadata("design:type", Number)
], AdminCredential.prototype, "failedLoginAttempts", void 0);
__decorate([
    Prop({ type: Date, default: null }),
    __metadata("design:type", Object)
], AdminCredential.prototype, "lockedUntil", void 0);
AdminCredential = __decorate([
    Schema({ collection: 'admincredentials', timestamps: true })
], AdminCredential);
export { AdminCredential };
export const AdminCredentialSchema = SchemaFactory.createForClass(AdminCredential);
//# sourceMappingURL=admin-credential.schema.js.map