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
export interface PlaceMatch extends ResolvedPlace {
    label: string;
}
export interface MapConfig {
    tileUrl: string;
    attribution: string;
    maxZoom: number;
}
export interface NearbyLandmark {
    name: string;
    kind: string;
    distanceMeters: number;
    latitude: number;
    longitude: number;
}
type FetchLike = (url: string, init?: any) => Promise<{
    ok: boolean;
    status: number;
    json: () => Promise<any>;
}>;
export declare class GeoService {
    private readonly fetchImpl;
    private readonly logger;
    private readonly cache;
    private readonly searchCache;
    private readonly landmarkCache;
    private lastCallAt;
    private queue;
    constructor(fetchImpl?: FetchLike);
    getMapConfig(): MapConfig;
    reverse(latitude: number, longitude: number): Promise<ResolvedPlace>;
    search(query: string): Promise<PlaceMatch[]>;
    private searchLookup;
    nearby(latitude: number, longitude: number): Promise<NearbyLandmark[]>;
    private nearbyLookup;
    toLandmarks(body: any, latitude: number, longitude: number): NearbyLandmark[];
    private metersBetween;
    private getJson;
    private lookup;
    toPlace(body: any, latitude: number, longitude: number): ResolvedPlace | null;
}
export {};
