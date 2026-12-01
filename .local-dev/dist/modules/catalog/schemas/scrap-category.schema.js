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
let ScrapCategory = class ScrapCategory {
    name;
    code;
    iconUrl;
    iconAsset;
    emoji;
    displayOrder;
    isActive;
};
__decorate([
    Prop({ required: true, trim: true }),
    __metadata("design:type", String)
], ScrapCategory.prototype, "name", void 0);
__decorate([
    Prop({ required: true, unique: true, uppercase: true, trim: true }),
    __metadata("design:type", String)
], ScrapCategory.prototype, "code", void 0);
__decorate([
    Prop({ type: String, default: null }),
    __metadata("design:type", Object)
], ScrapCategory.prototype, "iconUrl", void 0);
__decorate([
    Prop({ type: Object, default: null }),
    __metadata("design:type", Object)
], ScrapCategory.prototype, "iconAsset", void 0);
__decorate([
    Prop({ type: String, default: '' }),
    __metadata("design:type", String)
], ScrapCategory.prototype, "emoji", void 0);
__decorate([
    Prop({ default: 0 }),
    __metadata("design:type", Number)
], ScrapCategory.prototype, "displayOrder", void 0);
__decorate([
    Prop({ default: true }),
    __metadata("design:type", Boolean)
], ScrapCategory.prototype, "isActive", void 0);
ScrapCategory = __decorate([
    Schema({ collection: 'scrapcategories', timestamps: true })
], ScrapCategory);
export { ScrapCategory };
export const ScrapCategorySchema = SchemaFactory.createForClass(ScrapCategory);
ScrapCategorySchema.index({ displayOrder: 1 });
//# sourceMappingURL=scrap-category.schema.js.map