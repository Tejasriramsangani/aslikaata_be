var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __metadata = (this && this.__metadata) || function (k, v) {
    if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
};
var GeoService_1;
import { BadRequestException, Injectable, Logger } from '@nestjs/common';
const DEFAULT_TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const DEFAULT_TILE_ATTRIBUTION = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>';
const LANDMARK_RADIUS_M = 250;
const OVERPASS_TIMEOUT_MS = 8000;
const LANDMARK_KINDS = {
    place_of_worship: 'temple / place of worship',
    school: 'school',
    college: 'college',
    university: 'university',
    hospital: 'hospital',
    clinic: 'clinic',
    pharmacy: 'pharmacy',
    bank: 'bank',
    fuel: 'petrol pump',
    bus_station: 'bus stand',
    marketplace: 'market',
    cinema: 'cinema',
    police: 'police station',
    townhall: 'town hall',
    community_centre: 'community hall',
    library: 'library',
    restaurant: 'restaurant',
    cafe: 'cafe',
    fast_food: 'eatery',
    supermarket: 'supermarket',
    mall: 'mall',
    hotel: 'hotel',
    post_office: 'post office',
};
const IGNORED_KINDS = new Set(['parking', 'bench', 'waste_basket', 'toilets', 'shelter', 'bicycle_parking', 'atm', 'drinking_water']);
const CACHE_LIMIT = 500;
const REQUEST_TIMEOUT_MS = 6000;
const MIN_GAP_MS = 1100;
let GeoService = GeoService_1 = class GeoService {
    fetchImpl;
    logger = new Logger(GeoService_1.name);
    cache = new Map();
    searchCache = new Map();
    landmarkCache = new Map();
    lastCallAt = 0;
    queue = Promise.resolve();
    constructor(fetchImpl = (url, init) => fetch(url, init)) {
        this.fetchImpl = fetchImpl;
    }
    getMapConfig() {
        let tileUrl = (process.env.MAP_TILE_URL || '').trim();
        const apiKey = (process.env.MAP_TILE_API_KEY || '').trim();
        if (tileUrl.includes('{apiKey}')) {
            if (apiKey) {
                tileUrl = tileUrl.split('{apiKey}').join(encodeURIComponent(apiKey));
            }
            else {
                this.logger.warn('MAP_TILE_URL needs {apiKey} but MAP_TILE_API_KEY is empty: using OpenStreetMap tiles');
                tileUrl = '';
            }
        }
        if (tileUrl && !(/^https?:\/\//.test(tileUrl) && ['{z}', '{x}', '{y}'].every((token) => tileUrl.includes(token)))) {
            this.logger.warn('MAP_TILE_URL must be an http(s) URL containing {z}, {x} and {y}: using OpenStreetMap tiles');
            tileUrl = '';
        }
        const zoom = Number(process.env.MAP_MAX_ZOOM);
        return {
            tileUrl: tileUrl || DEFAULT_TILE_URL,
            attribution: tileUrl
                ? (process.env.MAP_TILE_ATTRIBUTION || '').trim() || DEFAULT_TILE_ATTRIBUTION
                : DEFAULT_TILE_ATTRIBUTION,
            maxZoom: Number.isInteger(zoom) && zoom >= 1 && zoom <= 22 ? zoom : 19,
        };
    }
    async reverse(latitude, longitude) {
        if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || Math.abs(latitude) > 90 || Math.abs(longitude) > 180) {
            throw new BadRequestException('Invalid coordinates');
        }
        const key = `${latitude.toFixed(4)},${longitude.toFixed(4)}`;
        const cached = this.cache.get(key);
        if (cached)
            return { ...cached, latitude, longitude };
        const run = this.queue.then(() => this.lookup(latitude, longitude));
        this.queue = run.catch(() => undefined);
        const place = await run;
        if (place.resolved) {
            if (this.cache.size >= CACHE_LIMIT)
                this.cache.delete(this.cache.keys().next().value);
            this.cache.set(key, place);
        }
        return place;
    }
    async search(query) {
        const q = (query || '').trim().replace(/\s+/g, ' ').slice(0, 120);
        if (q.length < 3)
            return [];
        const key = q.toLowerCase();
        const cached = this.searchCache.get(key);
        if (cached)
            return cached;
        const run = this.queue.then(() => this.searchLookup(q));
        this.queue = run.catch(() => undefined);
        const matches = await run;
        if (matches.length > 0) {
            if (this.searchCache.size >= CACHE_LIMIT)
                this.searchCache.delete(this.searchCache.keys().next().value);
            this.searchCache.set(key, matches);
        }
        return matches;
    }
    async searchLookup(q) {
        const base = (process.env.GEOCODER_URL || 'https://nominatim.openstreetmap.org').replace(/\/+$/, '');
        const viewbox = process.env.GEOCODER_VIEWBOX || '79.9,17.2,81.3,15.8';
        const url = `${base}/search?format=jsonv2&addressdetails=1&limit=6&countrycodes=in&accept-language=en` +
            `&viewbox=${viewbox}&bounded=0&q=${encodeURIComponent(q)}`;
        const body = await this.getJson(url);
        if (!Array.isArray(body))
            return [];
        const matches = [];
        for (const item of body) {
            const latitude = Number(item?.lat);
            const longitude = Number(item?.lon);
            if (!Number.isFinite(latitude) || !Number.isFinite(longitude))
                continue;
            const place = this.toPlace(item, latitude, longitude);
            if (!place)
                continue;
            const name = String(item.name || '').trim();
            const areaName = name || place.areaName;
            const formattedAddress = [areaName, areaName !== place.city ? place.city : '', place.state].filter(Boolean).join(', ') +
                (place.pincode ? ` - ${place.pincode}` : '');
            matches.push({
                ...place,
                areaName,
                formattedAddress,
                label: String(item.display_name || formattedAddress),
            });
        }
        return matches;
    }
    async nearby(latitude, longitude) {
        if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || Math.abs(latitude) > 90 || Math.abs(longitude) > 180) {
            throw new BadRequestException('Invalid coordinates');
        }
        const key = `${latitude.toFixed(4)},${longitude.toFixed(4)}`;
        const cached = this.landmarkCache.get(key);
        if (cached)
            return cached;
        const run = this.queue.then(() => this.nearbyLookup(latitude, longitude));
        this.queue = run.catch(() => undefined);
        const landmarks = await run;
        if (landmarks.length > 0) {
            if (this.landmarkCache.size >= CACHE_LIMIT)
                this.landmarkCache.delete(this.landmarkCache.keys().next().value);
            this.landmarkCache.set(key, landmarks);
        }
        return landmarks;
    }
    async nearbyLookup(latitude, longitude) {
        const around = `(around:${LANDMARK_RADIUS_M},${latitude},${longitude})`;
        const query = `[out:json][timeout:8];(` +
            ['amenity', 'shop', 'tourism', 'public_transport'].map((tag) => `node${around}["name"]["${tag}"];`).join('') +
            `way${around}["name"]["amenity"];way${around}["name"]["shop"];` +
            `);out center 80;`;
        const url = process.env.OVERPASS_URL || 'https://overpass-api.de/api/interpreter';
        const body = await this.getJson(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({ data: query }).toString(),
        }, OVERPASS_TIMEOUT_MS);
        const found = this.toLandmarks(body, latitude, longitude);
        if (found.length > 0)
            return found;
        const reverse = await this.getJson(`${(process.env.GEOCODER_URL || 'https://nominatim.openstreetmap.org').replace(/\/+$/, '')}/reverse?format=jsonv2&zoom=18&accept-language=en&lat=${latitude}&lon=${longitude}`);
        const name = String(reverse?.name || '').trim();
        return name
            ? [{ name, kind: String(reverse?.type || 'place').replace(/_/g, ' '), distanceMeters: 0, latitude, longitude }]
            : [];
    }
    toLandmarks(body, latitude, longitude) {
        const elements = Array.isArray(body?.elements) ? body.elements : [];
        const seen = new Set();
        const scored = [];
        for (const el of elements) {
            const name = String(el?.tags?.name || '').trim();
            if (!name || seen.has(name.toLowerCase()))
                continue;
            const lat = Number(el.lat ?? el.center?.lat);
            const lon = Number(el.lon ?? el.center?.lon);
            if (!Number.isFinite(lat) || !Number.isFinite(lon))
                continue;
            const rawKind = String(el.tags.amenity || el.tags.shop || el.tags.tourism || el.tags.public_transport || '');
            if (IGNORED_KINDS.has(rawKind))
                continue;
            const distanceMeters = Math.round(this.metersBetween(latitude, longitude, lat, lon));
            const known = LANDMARK_KINDS[rawKind];
            seen.add(name.toLowerCase());
            scored.push({
                name,
                kind: known || (rawKind === 'yes' ? 'shop' : rawKind.replace(/_/g, ' ')) || 'place',
                distanceMeters,
                latitude: lat,
                longitude: lon,
                score: distanceMeters - (known ? 60 : 0),
            });
        }
        return scored
            .sort((a, b) => a.score - b.score)
            .slice(0, 5)
            .map(({ score, ...landmark }) => landmark);
    }
    metersBetween(lat1, lng1, lat2, lng2) {
        const rad = (deg) => (deg * Math.PI) / 180;
        const dLat = rad(lat2 - lat1);
        const dLng = rad(lng2 - lng1);
        const a = Math.sin(dLat / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLng / 2) ** 2;
        return 2 * 6371000 * Math.asin(Math.sqrt(a));
    }
    async getJson(url, init = {}, timeoutMs = REQUEST_TIMEOUT_MS) {
        const wait = this.lastCallAt + MIN_GAP_MS - Date.now();
        if (wait > 0)
            await new Promise((resolve) => setTimeout(resolve, wait));
        this.lastCallAt = Date.now();
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeoutMs);
        try {
            const res = await this.fetchImpl(url, {
                ...init,
                signal: controller.signal,
                headers: {
                    'User-Agent': process.env.GEOCODER_USER_AGENT || 'ASLI-KAATA-backend/1.0',
                    Accept: 'application/json',
                    ...(init.headers || {}),
                },
            });
            if (!res.ok) {
                this.logger.warn(`Geocoding failed: HTTP ${res.status}`);
                return null;
            }
            return await res.json();
        }
        catch (error) {
            this.logger.warn(`Geocoding unavailable: ${error?.message || error}`);
            return null;
        }
        finally {
            clearTimeout(timer);
        }
    }
    async lookup(latitude, longitude) {
        const empty = {
            resolved: false,
            latitude,
            longitude,
            areaName: '',
            city: '',
            state: '',
            pincode: '',
            formattedAddress: '',
        };
        const base = (process.env.GEOCODER_URL || 'https://nominatim.openstreetmap.org').replace(/\/+$/, '');
        const url = `${base}/reverse?format=jsonv2&addressdetails=1&zoom=18&accept-language=en&lat=${latitude}&lon=${longitude}`;
        const body = await this.getJson(url);
        return (body && this.toPlace(body, latitude, longitude)) || empty;
    }
    toPlace(body, latitude, longitude) {
        const a = body?.address;
        if (!a || typeof a !== 'object')
            return null;
        const pincode = String(a.postcode || '').replace(/\D/g, '').slice(0, 6);
        const areaName = String(a.suburb || a.neighbourhood || a.quarter || a.city_district || a.residential || a.hamlet || a.village || a.road || '').trim();
        const city = String(a.city || a.town || a.village || a.municipality || a.county || a.state_district || '').trim();
        const state = String(a.state || a.region || '').trim();
        if (!city && !areaName)
            return null;
        const head = areaName || city;
        const formattedAddress = [head, head !== city ? city : '', state].filter(Boolean).join(', ') + (pincode ? ` - ${pincode}` : '');
        return {
            resolved: true,
            latitude,
            longitude,
            areaName: head,
            city: city || areaName,
            state,
            pincode: pincode.length === 6 ? pincode : '',
            formattedAddress,
        };
    }
};
GeoService = GeoService_1 = __decorate([
    Injectable(),
    __metadata("design:paramtypes", [Function])
], GeoService);
export { GeoService };
//# sourceMappingURL=geo.service.js.map