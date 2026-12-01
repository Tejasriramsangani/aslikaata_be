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
let GeoLocation = class GeoLocation {
    type;
    coordinates;
};
__decorate([
    Prop({ type: String, enum: ['Point'], default: 'Point' }),
    __metadata("design:type", String)
], GeoLocation.prototype, "type", void 0);
__decorate([
    Prop({ type: [Number], required: true }),
    __metadata("design:type", Array)
], GeoLocation.prototype, "coordinates", void 0);
GeoLocation = __decorate([
    Schema({ _id: false })
], GeoLocation);
export { GeoLocation };
export const GeoLocationSchema = SchemaFactory.createForClass(GeoLocation);
let Address = class Address {
    userId;
    line1;
    line2;
    label;
    labelName;
    houseNumber;
    city;
    state;
    pincode;
    location;
    isDefault;
    landmark;
};
__decorate([
    Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', required: true, index: true }),
    __metadata("design:type", String)
], Address.prototype, "userId", void 0);
__decorate([
    Prop({ required: true, trim: true }),
    __metadata("design:type", String)
], Address.prototype, "line1", void 0);
__decorate([
    Prop({ type: String, default: '', trim: true }),
    __metadata("design:type", Object)
], Address.prototype, "line2", void 0);
__decorate([
    Prop({ type: String, enum: ['HOME', 'WORK', 'OTHER'], default: 'OTHER' }),
    __metadata("design:type", String)
], Address.prototype, "label", void 0);
__decorate([
    Prop({ type: String, default: '', trim: true }),
    __metadata("design:type", String)
], Address.prototype, "labelName", void 0);
__decorate([
    Prop({ type: String, default: '', trim: true }),
    __metadata("design:type", String)
], Address.prototype, "houseNumber", void 0);
__decorate([
    Prop({ required: true, trim: true }),
    __metadata("design:type", String)
], Address.prototype, "city", void 0);
__decorate([
    Prop({ required: true, trim: true }),
    __metadata("design:type", String)
], Address.prototype, "state", void 0);
__decorate([
    Prop({ required: true, trim: true, index: true }),
    __metadata("design:type", String)
], Address.prototype, "pincode", void 0);
__decorate([
    Prop({ type: GeoLocationSchema, required: true }),
    __metadata("design:type", GeoLocation)
], Address.prototype, "location", void 0);
__decorate([
    Prop({ default: false }),
    __metadata("design:type", Boolean)
], Address.prototype, "isDefault", void 0);
__decorate([
    Prop({ type: String, default: null }),
    __metadata("design:type", Object)
], Address.prototype, "landmark", void 0);
Address = __decorate([
    Schema({ collection: 'addresses', timestamps: true })
], Address);
export { Address };
export const AddressSchema = SchemaFactory.createForClass(Address);
AddressSchema.index({ location: '2dsphere' });
AddressSchema.index({ userId: 1, isDefault: 1 });
//# sourceMappingURL=address.schema.js.map