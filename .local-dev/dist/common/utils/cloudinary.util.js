import { createHash, randomUUID, timingSafeEqual } from 'node:crypto';
export const UPLOAD_FOLDER = 'aslikaata/pickup-photos';
export const UPLOAD_ALLOWED_FORMATS = 'jpg,jpeg,png,webp,heic';
export const MAX_PICKUP_PHOTOS = 3;
export const MAX_PHOTO_MB = 5;
export const CATALOG_UPLOAD_FOLDER = 'aslikaata/catalog';
export const CATALOG_ALLOWED_FORMATS = 'jpg,jpeg,png,webp';
export const MAX_CATALOG_IMAGE_MB = 5;
function readEnv() {
    const cloudName = (process.env.CLOUDINARY_CLOUD_NAME || '').trim();
    const apiKey = (process.env.CLOUDINARY_API_KEY || '').trim();
    const apiSecret = (process.env.CLOUDINARY_API_SECRET || '').trim();
    return cloudName && apiKey && apiSecret ? { cloudName, apiKey, apiSecret } : null;
}
export function isCloudinaryConfigured() {
    return readEnv() !== null;
}
export function signParams(params, apiSecret) {
    const toSign = Object.keys(params)
        .sort()
        .map((key) => `${key}=${params[key]}`)
        .join('&');
    return createHash('sha1').update(toSign + apiSecret).digest('hex');
}
export function signPhotoUpload(now = Date.now()) {
    const env = readEnv();
    if (!env)
        return null;
    const timestamp = Math.floor(now / 1000);
    const params = { allowed_formats: UPLOAD_ALLOWED_FORMATS, folder: UPLOAD_FOLDER, timestamp };
    return {
        uploadUrl: `https://api.cloudinary.com/v1_1/${env.cloudName}/image/upload`,
        apiKey: env.apiKey,
        timestamp,
        folder: UPLOAD_FOLDER,
        allowedFormats: UPLOAD_ALLOWED_FORMATS,
        signature: signParams(params, env.apiSecret),
    };
}
export function signCatalogImageUpload(targetType, targetId, now = Date.now()) {
    const env = readEnv();
    if (!env)
        return null;
    const timestamp = Math.floor(now / 1000);
    const folder = `${CATALOG_UPLOAD_FOLDER}/${targetType.toLowerCase()}/${targetId}`;
    const publicId = randomUUID();
    const params = {
        allowed_formats: CATALOG_ALLOWED_FORMATS,
        folder,
        public_id: publicId,
        timestamp,
    };
    return {
        uploadUrl: `https://api.cloudinary.com/v1_1/${env.cloudName}/image/upload`,
        apiKey: env.apiKey,
        timestamp,
        folder,
        publicId,
        allowedFormats: CATALOG_ALLOWED_FORMATS,
        maxMb: MAX_CATALOG_IMAGE_MB,
        signature: signParams(params, env.apiSecret),
    };
}
export function verifyCatalogImageUpload(response, targetType, targetId) {
    const env = readEnv();
    if (!env)
        return { valid: false, reason: 'Image storage is not configured.' };
    const expectedPrefix = `${CATALOG_UPLOAD_FOLDER}/${targetType.toLowerCase()}/${targetId}/`;
    if (!response.publicId.startsWith(expectedPrefix))
        return { valid: false, reason: 'The uploaded asset does not belong to this catalog record.' };
    if (response.resourceType !== 'image')
        return { valid: false, reason: 'Only decoded image assets are accepted.' };
    const format = response.format.toLowerCase();
    if (!CATALOG_ALLOWED_FORMATS.split(',').includes(format))
        return { valid: false, reason: 'Only PNG, JPEG and WebP images are accepted.' };
    if (!Number.isInteger(response.bytes) || response.bytes < 1 || response.bytes > MAX_CATALOG_IMAGE_MB * 1024 * 1024) {
        return { valid: false, reason: `Images must be ${MAX_CATALOG_IMAGE_MB} MB or smaller.` };
    }
    if (!Number.isInteger(response.version) || response.version < 1 || !Number.isInteger(response.width) || response.width < 1 || !Number.isInteger(response.height) || response.height < 1) {
        return { valid: false, reason: 'The image could not be decoded safely.' };
    }
    if (!isTrustedPhotoUrl(response.secureUrl))
        return { valid: false, reason: 'The image URL is not from the configured storage account.' };
    try {
        const path = decodeURIComponent(new URL(response.secureUrl).pathname);
        if (!path.endsWith(`/v${response.version}/${response.publicId}.${format}`)) {
            return { valid: false, reason: 'The image URL does not match the signed asset version.' };
        }
    }
    catch {
        return { valid: false, reason: 'The image URL is invalid.' };
    }
    const expected = signParams({ public_id: response.publicId, version: response.version }, env.apiSecret);
    const actualBuffer = Buffer.from(response.signature || '', 'utf8');
    const expectedBuffer = Buffer.from(expected, 'utf8');
    if (actualBuffer.length !== expectedBuffer.length || !timingSafeEqual(actualBuffer, expectedBuffer)) {
        return { valid: false, reason: 'The storage provider signature is invalid.' };
    }
    return {
        valid: true,
        asset: {
            provider: 'CLOUDINARY', publicId: response.publicId, version: response.version, format,
            bytes: response.bytes, width: response.width, height: response.height,
        },
    };
}
export async function destroyCatalogImage(publicId) {
    const env = readEnv();
    if (!env || !publicId.startsWith(`${CATALOG_UPLOAD_FOLDER}/`))
        return false;
    const timestamp = Math.floor(Date.now() / 1000);
    const params = { invalidate: 'true', public_id: publicId, timestamp };
    const body = new URLSearchParams({
        invalidate: params.invalidate,
        public_id: params.public_id,
        timestamp: String(params.timestamp),
        api_key: env.apiKey,
        signature: signParams(params, env.apiSecret),
    });
    const response = await fetch(`https://api.cloudinary.com/v1_1/${env.cloudName}/image/destroy`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body,
    });
    if (!response.ok)
        return false;
    const payload = await response.json();
    return payload.result === 'ok' || payload.result === 'not found';
}
export function isTrustedPhotoUrl(url) {
    const env = readEnv();
    if (!env || typeof url !== 'string' || url.length > 500)
        return false;
    try {
        const parsed = new URL(url);
        return (parsed.protocol === 'https:' &&
            parsed.hostname === 'res.cloudinary.com' &&
            parsed.pathname.startsWith(`/${env.cloudName}/image/upload/`));
    }
    catch {
        return false;
    }
}
//# sourceMappingURL=cloudinary.util.js.map