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
let AppSetting = class AppSetting {
    key;
    value;
    description;
};
__decorate([
    Prop({ required: true, unique: true, index: true, trim: true }),
    __metadata("design:type", String)
], AppSetting.prototype, "key", void 0);
__decorate([
    Prop({ type: MongooseSchema.Types.Mixed, required: true }),
    __metadata("design:type", Object)
], AppSetting.prototype, "value", void 0);
__decorate([
    Prop({ type: String, default: '' }),
    __metadata("design:type", String)
], AppSetting.prototype, "description", void 0);
AppSetting = __decorate([
    Schema({ collection: 'appsettings', timestamps: true })
], AppSetting);
export { AppSetting };
export const AppSettingSchema = SchemaFactory.createForClass(AppSetting);
//# sourceMappingURL=app-setting.schema.js.map