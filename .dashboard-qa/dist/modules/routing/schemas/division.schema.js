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
let GeoPolygon = class GeoPolygon {
    type;
    coordinates;
};
__decorate([
    Prop({ type: String, enum: ['Polygon'], default: 'Polygon' }),
    __metadata("design:type", String)
], GeoPolygon.prototype, "type", void 0);
__decorate([
    Prop({ type: [[[Number]]], required: true }),
    __metadata("design:type", Array)
], GeoPolygon.prototype, "coordinates", void 0);
GeoPolygon = __decorate([
    Schema({ _id: false })
], GeoPolygon);
export { GeoPolygon };
export const GeoPolygonSchema = SchemaFactory.createForClass(GeoPolygon);
let Division = class Division {
    name;
    code;
    boundary;
    pincodes;
    isActive;
};
__decorate([
    Prop({ required: true, trim: true }),
    __metadata("design:type", String)
], Division.prototype, "name", void 0);
__decorate([
    Prop({ required: true, unique: true, uppercase: true, trim: true, index: true }),
    __metadata("design:type", String)
], Division.prototype, "code", void 0);
__decorate([
    Prop({ type: GeoPolygonSchema, required: false }),
    __metadata("design:type", GeoPolygon)
], Division.prototype, "boundary", void 0);
__decorate([
    Prop({ type: [String], default: [], index: true }),
    __metadata("design:type", Array)
], Division.prototype, "pincodes", void 0);
__decorate([
    Prop({ default: true, index: true }),
    __metadata("design:type", Boolean)
], Division.prototype, "isActive", void 0);
Division = __decorate([
    Schema({ collection: 'divisions', timestamps: true })
], Division);
export { Division };
export const DivisionSchema = SchemaFactory.createForClass(Division);
DivisionSchema.index({ boundary: '2dsphere' });
//# sourceMappingURL=division.schema.js.map