import { GeoService } from './geo.service.js';
import { GoogleGeoService } from './google-geo.service.js';
export declare class ReverseGeocodeQuery {
    lat: number;
    lng: number;
}
export declare class SearchPlacesQuery {
    q: string;
    sessionToken?: string;
    lat?: number;
    lng?: number;
}
export declare class PlaceDetailsQuery {
    placeId: string;
    sessionToken?: string;
}
export declare class GeoController {
    private readonly geoService;
    private readonly googleGeoService;
    constructor(geoService: GeoService, googleGeoService: GoogleGeoService);
    reverse(query: ReverseGeocodeQuery): Promise<import("./geo.service.js").ResolvedPlace>;
    googleReverse(query: ReverseGeocodeQuery): Promise<import("./google-geo.service.js").ResolvedPlace>;
    mapConfig(): import("./geo.service.js").MapConfig;
    searchConfig(): {
        autocomplete: boolean;
        minimumCharacters: number;
        provider: string;
        configured: boolean;
    };
    googleConfig(): import("./google-geo.service.js").GoogleMapConfig;
    nearby(query: ReverseGeocodeQuery): Promise<import("./geo.service.js").NearbyLandmark[]>;
    search(query: SearchPlacesQuery): Promise<import("./geo.service.js").PlaceMatch[]> | Promise<import("./google-geo.service.js").GooglePlaceMatch[]>;
    details(query: PlaceDetailsQuery): Promise<import("./google-geo.service.js").ResolvedPlace>;
}
