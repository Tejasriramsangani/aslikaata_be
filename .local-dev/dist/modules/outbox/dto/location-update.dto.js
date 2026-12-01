var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __metadata = (this && this.__metadata) || function (k, v) {
    if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
};
import { IsLatitude, IsLongitude, IsNumber, IsOptional } from 'class-validator';
export class LocationUpdateDto {
    latitude;
    longitude;
    speed;
    heading;
}
__decorate([
    IsLatitude({ message: 'latitude must be a valid latitude coordinate' }),
    __metadata("design:type", Number)
], LocationUpdateDto.prototype, "latitude", void 0);
__decorate([
    IsLongitude({ message: 'longitude must be a valid longitude coordinate' }),
    __metadata("design:type", Number)
], LocationUpdateDto.prototype, "longitude", void 0);
__decorate([
    IsOptional(),
    IsNumber(),
    __metadata("design:type", Number)
], LocationUpdateDto.prototype, "speed", void 0);
__decorate([
    IsOptional(),
    IsNumber(),
    __metadata("design:type", Number)
], LocationUpdateDto.prototype, "heading", void 0);
//# sourceMappingURL=location-update.dto.js.map