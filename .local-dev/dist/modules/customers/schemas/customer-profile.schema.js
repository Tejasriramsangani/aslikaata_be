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
let SavedLocation = class SavedLocation {
    latitude;
    longitude;
    areaName;
    city;
    state;
    pincode;
    formattedAddress;
    houseNumber;
    landmark;
    updatedAt;
};
__decorate([
    Prop({ type: Number, required: true }),
    __metadata("design:type", Number)
], SavedLocation.prototype, "latitude", void 0);
__decorate([
    Prop({ type: Number, required: true }),
    __metadata("design:type", Number)
], SavedLocation.prototype, "longitude", void 0);
__decorate([
    Prop({ type: String, default: '' }),
    __metadata("design:type", String)
], SavedLocation.prototype, "areaName", void 0);
__decorate([
    Prop({ type: String, default: '' }),
    __metadata("design:type", String)
], SavedLocation.prototype, "city", void 0);
__decorate([
    Prop({ type: String, default: '' }),
    __metadata("design:type", String)
], SavedLocation.prototype, "state", void 0);
__decorate([
    Prop({ type: String, default: '' }),
    __metadata("design:type", String)
], SavedLocation.prototype, "pincode", void 0);
__decorate([
    Prop({ type: String, default: '' }),
    __metadata("design:type", String)
], SavedLocation.prototype, "formattedAddress", void 0);
__decorate([
    Prop({ type: String, default: '' }),
    __metadata("design:type", String)
], SavedLocation.prototype, "houseNumber", void 0);
__decorate([
    Prop({ type: String, default: '' }),
    __metadata("design:type", String)
], SavedLocation.prototype, "landmark", void 0);
__decorate([
    Prop({ type: Date, required: true }),
    __metadata("design:type", Date)
], SavedLocation.prototype, "updatedAt", void 0);
SavedLocation = __decorate([
    Schema({ _id: false })
], SavedLocation);
export { SavedLocation };
export const SavedLocationSchema = SchemaFactory.createForClass(SavedLocation);
let CustomerProfile = class CustomerProfile {
    userId;
    fullName;
    email;
    dateOfBirth;
    lastLocation;
};
__decorate([
    Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', required: true, unique: true, index: true }),
    __metadata("design:type", String)
], CustomerProfile.prototype, "userId", void 0);
__decorate([
    Prop({ required: true, trim: true }),
    __metadata("design:type", String)
], CustomerProfile.prototype, "fullName", void 0);
__decorate([
    Prop({ type: String, default: null, trim: true, lowercase: true }),
    __metadata("design:type", Object)
], CustomerProfile.prototype, "email", void 0);
__decorate([
    Prop({ type: Date, default: null }),
    __metadata("design:type", Object)
], CustomerProfile.prototype, "dateOfBirth", void 0);
__decorate([
    Prop({ type: SavedLocationSchema, default: null }),
    __metadata("design:type", Object)
], CustomerProfile.prototype, "lastLocation", void 0);
CustomerProfile = __decorate([
    Schema({ collection: 'customerprofiles', timestamps: true })
], CustomerProfile);
export { CustomerProfile };
export const CustomerProfileSchema = SchemaFactory.createForClass(CustomerProfile);
//# sourceMappingURL=customer-profile.schema.js.map