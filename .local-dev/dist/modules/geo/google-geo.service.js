var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __metadata = (this && this.__metadata) || function (k, v) {
    if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
};
import { BadRequestException, Injectable, ServiceUnavailableException, } from '@nestjs/common';
let GoogleGeoService = class GoogleGeoService {
    fetchImpl;
    constructor(fetchImpl = (url, init) => fetch(url, init)) {
        this.fetchImpl = fetchImpl;
    }
    key() {
        const key = process.env.GOOGLE_MAPS_API_KEY?.trim();
        if (!key)
            throw new ServiceUnavailableException('Google location service is not configured');
        return key;
    }
    getMapConfig() {
        return {
            provider: 'google',
            configured: !!process.env.GOOGLE_MAPS_API_KEY?.trim(),
            mapId: process.env.GOOGLE_MAPS_MAP_ID || undefined,
        };
    }
    getSearchConfig() {
        return {
            autocomplete: true,
            minimumCharacters: 2,
            provider: 'google',
            configured: !!process.env.GOOGLE_MAPS_API_KEY?.trim(),
        };
    }
    coordinates(latitude, longitude) {
        if (!Number.isFinite(latitude) ||
            !Number.isFinite(longitude) ||
            Math.abs(latitude) > 90 ||
            Math.abs(longitude) > 180)
            throw new BadRequestException('Invalid coordinates');
    }
    async json(url, init = {}) {
        const abort = new AbortController();
        const timer = setTimeout(() => abort.abort(), 8000);
        try {
            const response = await this.fetchImpl(url, {
                ...init,
                signal: abort.signal,
            });
            if (!response.ok)
                throw new Error('Provider rejected request');
            const body = await response.json();
            if (!body ||
                typeof body !== 'object' ||
                Array.isArray(body) ||
                body.error)
                throw new Error('Invalid provider response');
            return body;
        }
        catch {
            throw new ServiceUnavailableException('Google location service is unavailable. Check enabled APIs, billing and credential restrictions.');
        }
        finally {
            clearTimeout(timer);
        }
    }
    async search(query, sessionToken, latitude, longitude) {
        const input = query.trim().replace(/\s+/g, ' ').slice(0, 120);
        if (input.length < 2)
            return [];
        const key = this.key();
        const center = latitude != null && longitude != null
            ? { latitude, longitude }
            : {
                latitude: Number(process.env.GOOGLE_MAPS_BIAS_LAT || 16.5062),
                longitude: Number(process.env.GOOGLE_MAPS_BIAS_LNG || 80.648),
            };
        this.coordinates(center.latitude, center.longitude);
        const body = await this.json('https://places.googleapis.com/v1/places:autocomplete', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'X-Goog-Api-Key': key,
                'X-Goog-FieldMask': 'suggestions.placePrediction.placeId,suggestions.placePrediction.text,suggestions.placePrediction.structuredFormat',
            },
            body: JSON.stringify({
                input,
                sessionToken,
                languageCode: 'en',
                regionCode: 'in',
                locationBias: { circle: { center, radius: 50000 } },
            }),
        });
        if (body.suggestions != null && !Array.isArray(body.suggestions))
            throw new ServiceUnavailableException('Google location service returned an invalid response');
        return (body.suggestions || []).flatMap((item) => {
            const p = item?.placePrediction;
            return typeof p?.placeId === 'string' &&
                /^[A-Za-z0-9_-]{1,255}$/.test(p.placeId)
                ? [
                    {
                        placeId: p.placeId,
                        areaName: String(p.structuredFormat?.mainText?.text || p.text?.text || ''),
                        label: String(p.text?.text || ''),
                    },
                ]
                : [];
        });
    }
    async details(placeId, sessionToken) {
        if (!/^[A-Za-z0-9_-]{1,255}$/.test(placeId))
            throw new BadRequestException('Invalid place identifier');
        const url = new URL(`https://places.googleapis.com/v1/places/${encodeURIComponent(placeId)}`);
        if (sessionToken)
            url.searchParams.set('sessionToken', sessionToken);
        url.searchParams.set('languageCode', 'en');
        const body = await this.json(url.toString(), {
            headers: {
                'X-Goog-Api-Key': this.key(),
                'X-Goog-FieldMask': 'id,location,formattedAddress,addressComponents',
            },
        });
        const latitude = body.location?.latitude, longitude = body.location?.longitude;
        if (!Number.isFinite(latitude) ||
            !Number.isFinite(longitude) ||
            Math.abs(latitude) > 90 ||
            Math.abs(longitude) > 180)
            throw new ServiceUnavailableException('Google Place Details returned invalid coordinates');
        return this.toPlace(Array.isArray(body.addressComponents) ? body.addressComponents : [], typeof body.formattedAddress === 'string' ? body.formattedAddress : '', latitude, longitude);
    }
    async reverse(latitude, longitude) {
        this.coordinates(latitude, longitude);
        const url = new URL('https://maps.googleapis.com/maps/api/geocode/json');
        url.searchParams.set('latlng', `${latitude},${longitude}`);
        url.searchParams.set('language', 'en');
        url.searchParams.set('key', this.key());
        const body = await this.json(url.toString());
        if (body.status === 'ZERO_RESULTS')
            return this.toPlace([], '', latitude, longitude, true);
        if (body.status !== 'OK' || !Array.isArray(body.results))
            throw new ServiceUnavailableException('Google address lookup is unavailable. Check Geocoding API configuration.');
        const result = body.results[0];
        return this.toPlace(Array.isArray(result?.address_components)
            ? result.address_components
            : [], typeof result?.formatted_address === 'string'
            ? result.formatted_address
            : '', latitude, longitude, true);
    }
    toPlace(components = [], formattedAddress = '', latitude, longitude, preferPrecise = false) {
        const field = (...types) => {
            for (const type of types) {
                const c = components.find((item) => Array.isArray(item?.types) && item.types.includes(type));
                if (c)
                    return String(c.longText || c.long_name || '');
            }
            return '';
        };
        const city = field('locality', 'postal_town', 'administrative_area_level_3', 'administrative_area_level_2');
        const areaName = (preferPrecise
            ? field('route', 'neighborhood', 'sublocality_level_3', 'sublocality_level_2', 'sublocality_level_1', 'sublocality')
            : field('sublocality_level_1', 'sublocality', 'neighborhood', 'route')) || city;
        const postal = field('postal_code');
        return {
            resolved: !!formattedAddress,
            latitude,
            longitude,
            areaName,
            city,
            state: field('administrative_area_level_1'),
            pincode: /^\d{6}$/.test(postal) ? postal : '',
            formattedAddress,
        };
    }
};
GoogleGeoService = __decorate([
    Injectable(),
    __metadata("design:paramtypes", [Function])
], GoogleGeoService);
export { GoogleGeoService };
//# sourceMappingURL=google-geo.service.js.map