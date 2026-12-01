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
let Counter = class Counter {
    _id;
    seq;
};
__decorate([
    Prop({ required: true }),
    __metadata("design:type", String)
], Counter.prototype, "_id", void 0);
__decorate([
    Prop({ required: true, default: 0 }),
    __metadata("design:type", Number)
], Counter.prototype, "seq", void 0);
Counter = __decorate([
    Schema({ collection: 'counters', timestamps: true })
], Counter);
export { Counter };
export const CounterSchema = SchemaFactory.createForClass(Counter);
//# sourceMappingURL=counter.schema.js.map