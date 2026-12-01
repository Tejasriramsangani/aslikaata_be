var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __metadata = (this && this.__metadata) || function (k, v) {
    if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
};
var __param = (this && this.__param) || function (paramIndex, decorator) {
    return function (target, key) { decorator(target, key, paramIndex); }
};
import { BadRequestException, Controller, Get, Query } from '@nestjs/common';
import { Type } from 'class-transformer';
import { IsNumber, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength, } from 'class-validator';
import { Public } from '../../common/guards/jwt-auth.guard.js';
import { GeoService } from './geo.service.js';
import { GoogleGeoService } from './google-geo.service.js';
export class ReverseGeocodeQuery {
    lat;
    lng;
}
__decorate([
    Type(() => Number),
    IsNumber(),
    Min(-90),
    Max(90),
    __metadata("design:type", Number)
], ReverseGeocodeQuery.prototype, "lat", void 0);
__decorate([
    Type(() => Number),
    IsNumber(),
    Min(-180),
    Max(180),
    __metadata("design:type", Number)
], ReverseGeocodeQuery.prototype, "lng", void 0);
export class SearchPlacesQuery {
    q;
    sessionToken;
    lat;
    lng;
}
__decorate([
    IsString(),
    MinLength(2),
    MaxLength(120),
    __metadata("design:type", String)
], SearchPlacesQuery.prototype, "q", void 0);
__decorate([
    IsOptional(),
    IsUUID('4'),
    __metadata("design:type", String)
], SearchPlacesQuery.prototype, "sessionToken", void 0);
__decorate([
    IsOptional(),
    Type(() => Number),
    IsNumber(),
    Min(-90),
    Max(90),
    __metadata("design:type", Number)
], SearchPlacesQuery.prototype, "lat", void 0);
__decorate([
    IsOptional(),
    Type(() => Number),
    IsNumber(),
    Min(-180),
    Max(180),
    __metadata("design:type", Number)
], SearchPlacesQuery.prototype, "lng", void 0);
export class PlaceDetailsQuery {
    placeId;
    sessionToken;
}
__decorate([
    IsString(),
    Matches(/^[A-Za-z0-9_-]{1,255}$/),
    __metadata("design:type", String)
], PlaceDetailsQuery.prototype, "placeId", void 0);
__decorate([
    IsOptional(),
    IsUUID('4'),
    __metadata("design:type", String)
], PlaceDetailsQuery.prototype, "sessionToken", void 0);
let GeoController = class GeoController {
    geoService;
    googleGeoService;
    constructor(geoService, googleGeoService) {
        this.geoService = geoService;
        this.googleGeoService = googleGeoService;
    }
    reverse(query) {
        return this.geoService.reverse(query.lat, query.lng);
    }
    googleReverse(query) {
        return this.googleGeoService.reverse(query.lat, query.lng);
    }
    mapConfig() {
        return this.geoService.getMapConfig();
    }
    searchConfig() {
        return this.googleGeoService.getSearchConfig();
    }
    googleConfig() {
        return this.googleGeoService.getMapConfig();
    }
    nearby(query) {
        return this.geoService.nearby(query.lat, query.lng);
    }
    search(query) {
        if (!query.sessionToken) {
            if (query.q.length < 3)
                throw new BadRequestException('q must be longer than or equal to 3 characters');
            if (query.lat != null || query.lng != null)
                throw new BadRequestException('A Google session token is required for location bias');
            return this.geoService.search(query.q);
        }
        if ((query.lat == null) !== (query.lng == null))
            throw new BadRequestException('lat and lng must be supplied together');
        return this.googleGeoService.search(query.q, query.sessionToken, query.lat, query.lng);
    }
    details(query) {
        return this.googleGeoService.details(query.placeId, query.sessionToken);
    }
};
__decorate([
    Public(),
    Get('reverse'),
    __param(0, Query()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [ReverseGeocodeQuery]),
    __metadata("design:returntype", void 0)
], GeoController.prototype, "reverse", null);
__decorate([
    Public(),
    Get('google-reverse'),
    __param(0, Query()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [ReverseGeocodeQuery]),
    __metadata("design:returntype", void 0)
], GeoController.prototype, "googleReverse", null);
__decorate([
    Public(),
    Get('map-config'),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", void 0)
], GeoController.prototype, "mapConfig", null);
__decorate([
    Public(),
    Get('search-config'),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", void 0)
], GeoController.prototype, "searchConfig", null);
__decorate([
    Public(),
    Get('google-config'),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", void 0)
], GeoController.prototype, "googleConfig", null);
__decorate([
    Public(),
    Get('nearby'),
    __param(0, Query()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [ReverseGeocodeQuery]),
    __metadata("design:returntype", void 0)
], GeoController.prototype, "nearby", null);
__decorate([
    Public(),
    Get('search'),
    __param(0, Query()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [SearchPlacesQuery]),
    __metadata("design:returntype", void 0)
], GeoController.prototype, "search", null);
__decorate([
    Public(),
    Get('place-details'),
    __param(0, Query()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [PlaceDetailsQuery]),
    __metadata("design:returntype", void 0)
], GeoController.prototype, "details", null);
GeoController = __decorate([
    Controller('api/v1/geo'),
    __metadata("design:paramtypes", [GeoService,
        GoogleGeoService])
], GeoController);
export { GeoController };
//# sourceMappingURL=geo.controller.js.map