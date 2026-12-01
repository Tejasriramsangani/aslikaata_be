export declare const UPLOAD_FOLDER = "aslikaata/pickup-photos";
export declare const UPLOAD_ALLOWED_FORMATS = "jpg,jpeg,png,webp,heic";
export declare const MAX_PICKUP_PHOTOS = 3;
export declare const MAX_PHOTO_MB = 5;
export declare const CATALOG_UPLOAD_FOLDER = "aslikaata/catalog";
export declare const CATALOG_ALLOWED_FORMATS = "jpg,jpeg,png,webp";
export declare const MAX_CATALOG_IMAGE_MB = 5;
export declare function isCloudinaryConfigured(): boolean;
export interface SignedUpload {
    uploadUrl: string;
    apiKey: string;
    timestamp: number;
    folder: string;
    allowedFormats: string;
    signature: string;
    publicId?: string;
    maxMb?: number;
}
export declare function signParams(params: Record<string, string | number>, apiSecret: string): string;
export declare function signPhotoUpload(now?: number): SignedUpload | null;
export type CatalogImageTarget = 'CATEGORY' | 'MATERIAL';
export declare function signCatalogImageUpload(targetType: CatalogImageTarget, targetId: string, now?: number): SignedUpload | null;
export interface CatalogCloudinaryResponse {
    publicId: string;
    version: number;
    signature: string;
    secureUrl: string;
    resourceType: string;
    format: string;
    bytes: number;
    width: number;
    height: number;
}
export interface CatalogImageAsset {
    provider: 'CLOUDINARY';
    publicId: string;
    version: number;
    format: string;
    bytes: number;
    width: number;
    height: number;
}
export declare function verifyCatalogImageUpload(response: CatalogCloudinaryResponse, targetType: CatalogImageTarget, targetId: string): {
    valid: true;
    asset: CatalogImageAsset;
} | {
    valid: false;
    reason: string;
};
export declare function destroyCatalogImage(publicId: string): Promise<boolean>;
export declare function isTrustedPhotoUrl(url: unknown): url is string;
