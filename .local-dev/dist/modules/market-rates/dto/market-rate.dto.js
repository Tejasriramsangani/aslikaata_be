var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __metadata = (this && this.__metadata) || function (k, v) {
    if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
};
import { IsNumber, IsOptional, Max, Min } from 'class-validator';
export class UpdateMarketRateDto {
    ratePerKg;
}
__decorate([
    IsNumber({ maxDecimalPlaces: 2 }),
    Min(0),
    Max(100000),
    __metadata("design:type", Number)
], UpdateMarketRateDto.prototype, "ratePerKg", void 0);
export class EnableMarketRateDto {
    discountPercent;
}
__decorate([
    IsOptional(),
    IsNumber(),
    Min(0),
    Max(90),
    __metadata("design:type", Number)
], EnableMarketRateDto.prototype, "discountPercent", void 0);
//# sourceMappingURL=market-rate.dto.js.map