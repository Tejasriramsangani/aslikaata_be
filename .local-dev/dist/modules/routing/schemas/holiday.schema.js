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
export var HolidayScope;
(function (HolidayScope) {
    HolidayScope["ALL"] = "ALL";
    HolidayScope["VEHICLES"] = "VEHICLES";
    HolidayScope["DIVISIONS"] = "DIVISIONS";
})(HolidayScope || (HolidayScope = {}));
export var HolidayHandling;
(function (HolidayHandling) {
    HolidayHandling["NEXT_WORKING_DAY"] = "NEXT_WORKING_DAY";
    HolidayHandling["NEXT_WEEK_SAME_DAY"] = "NEXT_WEEK_SAME_DAY";
})(HolidayHandling || (HolidayHandling = {}));
let Holiday = class Holiday {
    date;
    name;
    scope;
    vehicleIds;
    divisionIds;
    handling;
    createdBy;
};
__decorate([
    Prop({ required: true, trim: true, index: true }),
    __metadata("design:type", String)
], Holiday.prototype, "date", void 0);
__decorate([
    Prop({ required: true, trim: true }),
    __metadata("design:type", String)
], Holiday.prototype, "name", void 0);
__decorate([
    Prop({ type: String, enum: HolidayScope, default: HolidayScope.ALL }),
    __metadata("design:type", String)
], Holiday.prototype, "scope", void 0);
__decorate([
    Prop({ type: [{ type: MongooseSchema.Types.ObjectId, ref: 'Vehicle' }], default: [] }),
    __metadata("design:type", Array)
], Holiday.prototype, "vehicleIds", void 0);
__decorate([
    Prop({ type: [{ type: MongooseSchema.Types.ObjectId, ref: 'Division' }], default: [] }),
    __metadata("design:type", Array)
], Holiday.prototype, "divisionIds", void 0);
__decorate([
    Prop({ type: String, enum: HolidayHandling, default: HolidayHandling.NEXT_WORKING_DAY }),
    __metadata("design:type", String)
], Holiday.prototype, "handling", void 0);
__decorate([
    Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', default: null }),
    __metadata("design:type", Object)
], Holiday.prototype, "createdBy", void 0);
Holiday = __decorate([
    Schema({ collection: 'holidays', timestamps: true })
], Holiday);
export { Holiday };
export const HolidaySchema = SchemaFactory.createForClass(Holiday);
//# sourceMappingURL=holiday.schema.js.map