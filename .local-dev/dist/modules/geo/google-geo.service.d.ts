export interface ResolvedPlace {
    resolved: boolean;
    latitude: number;
    longitude: number;
    areaName: string;
    city: string;
    state: string;
    pincode: string;
    formattedAddress: string;
}
export interface GooglePlaceMatch {
    placeId: string;
    areaName: string;
    label: string;
}
export interface GoogleMapConfig {
    provider: 'google';
    configured: boolean;
    mapId?: string;
}
type FetchLike = (url: string, init?: RequestInit) => Promise<{
    ok: boolean;
    status: number;
    json: () => Promise<any>;
}>;
export declare class GoogleGeoService {
    private readonly fetchImpl;
    constructor(fetchImpl?: FetchLike);
    private key;
    getMapConfig(): GoogleMapConfig;
    getSearchConfig(): {
        autocomplete: boolean;
        minimumCharacters: number;
        provider: string;
        configured: boolean;
    };
    private coordinates;
    private json;
    search(query: string, sessionToken?: string, latitude?: number, longitude?: number): Promise<GooglePlaceMatch[]>;
    details(placeId: string, sessionToken?: string): Promise<ResolvedPlace>;
    reverse(latitude: number, longitude: number): Promise<ResolvedPlace>;
    toPlace(components: any[] | undefined, formattedAddress: string | undefined, latitude: number, longitude: number, preferPrecise?: boolean): ResolvedPlace;
}
export {};
