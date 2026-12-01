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
let ScrapProduct = class ScrapProduct {
    categoryId;
    name;
    code;
    description;
    imageUrl;
    imageAsset;
    emoji;
    isActive;
};
__decorate([
    Prop({ type: MongooseSchema.Types.ObjectId, ref: 'ScrapCategory', required: true, index: true }),
    __metadata("design:type", String)
], ScrapProduct.prototype, "categoryId", void 0);
__decorate([
    Prop({ required: true, trim: true }),
    __metadata("design:type", String)
], ScrapProduct.prototype, "name", void 0);
__decorate([
    Prop({ required: true, unique: true, uppercase: true, trim: true }),
    __metadata("design:type", String)
], ScrapProduct.prototype, "code", void 0);
__decorate([
    Prop({ type: String, default: '' }),
    __metadata("design:type", Object)
], ScrapProduct.prototype, "description", void 0);
__decorate([
    Prop({ type: String, default: null }),
    __metadata("design:type", Object)
], ScrapProduct.prototype, "imageUrl", void 0);
__decorate([
    Prop({ type: Object, default: null }),
    __metadata("design:type", Object)
], ScrapProduct.prototype, "imageAsset", void 0);
__decorate([
    Prop({ type: String, default: '' }),
    __metadata("design:type", String)
], ScrapProduct.prototype, "emoji", void 0);
__decorate([
    Prop({ default: true }),
    __metadata("design:type", Boolean)
], ScrapProduct.prototype, "isActive", void 0);
ScrapProduct = __decorate([
    Schema({ collection: 'scrapproducts', timestamps: true })
], ScrapProduct);
export { ScrapProduct };
export const ScrapProductSchema = SchemaFactory.createForClass(ScrapProduct);
ScrapProductSchema.index({ categoryId: 1, isActive: 1 });
//# sourceMappingURL=scrap-product.schema.js.map