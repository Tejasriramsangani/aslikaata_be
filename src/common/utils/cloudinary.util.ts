import { createHash, randomUUID, timingSafeEqual } from 'node:crypto';

/**
 * Photo uploads go straight from the app to Cloudinary. The backend only hands out short-lived SIGNED
 * upload permissions (so the API secret never leaves the server) and later checks that a photo link it
 * is given really belongs to our own Cloudinary account.
 *
 * Settings (backend .env): CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET.
 */

export const UPLOAD_FOLDER = 'aslikaata/pickup-photos';
export const UPLOAD_ALLOWED_FORMATS = 'jpg,jpeg,png,webp,heic';
export const MAX_PICKUP_PHOTOS = 3;
export const MAX_PHOTO_MB = 5;
export const CATALOG_UPLOAD_FOLDER = 'aslikaata/catalog';
export const CATALOG_ALLOWED_FORMATS = 'jpg,jpeg,png,webp';
export const MAX_CATALOG_IMAGE_MB = 5;
export const PURCHASE_EVIDENCE_UPLOAD_FOLDER = 'aslikaata/purchase-evidence';
export const PURCHASE_EVIDENCE_ALLOWED_FORMATS = 'jpg,jpeg,png,webp,heic';
export const MAX_PURCHASE_EVIDENCE_MB = 5;
export const PURCHASE_EVIDENCE_AUTHORIZATION_TTL_SECONDS = 300;
export const CUSTOMER_PICKUP_PHOTO_UPLOAD_FOLDER = 'aslikaata/customer-pickup-photos';
export const CUSTOMER_PICKUP_PHOTO_ALLOWED_FORMATS = 'jpg,jpeg,png,webp,heic,heif';
export const MAX_CUSTOMER_PICKUP_PHOTOS = Math.max(1, Number(process.env.MAX_CUSTOMER_PICKUP_PHOTOS || 5) || 5);
export const MAX_CUSTOMER_PICKUP_PHOTO_MB = Math.min(10, Math.max(1, Number(process.env.MAX_CUSTOMER_PICKUP_PHOTO_MB || 5) || 5));
const CLOUDINARY_SIGNATURE_WINDOW_SECONDS = 3600;

interface CloudinaryEnv {
  cloudName: string;
  apiKey: string;
  apiSecret: string;
}

function readEnv(): CloudinaryEnv | null {
  const cloudName = (process.env.CLOUDINARY_CLOUD_NAME || '').trim();
  const apiKey = (process.env.CLOUDINARY_API_KEY || '').trim();
  const apiSecret = (process.env.CLOUDINARY_API_SECRET || '').trim();
  return cloudName && apiKey && apiSecret ? { cloudName, apiKey, apiSecret } : null;
}

export function isCloudinaryConfigured(): boolean {
  return readEnv() !== null;
}

/** Everything the app needs to upload one image directly to Cloudinary (no secret included). */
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

/** Cloudinary signature: SHA-1 of the sorted "key=value" pairs joined by "&", followed by the API secret. */
export function signParams(params: Record<string, string | number>, apiSecret: string): string {
  const toSign = Object.keys(params)
    .sort()
    .map((key) => `${key}=${params[key]}`)
    .join('&');
  return createHash('sha1').update(toSign + apiSecret).digest('hex');
}

export interface SignedPurchaseEvidenceUpload extends SignedUpload {
  evidenceId: string;
  assetId: string;
  resourceType: 'image';
  deliveryType: 'authenticated';
  overwrite: false;
  maxBytes: number;
  authorizationExpiresAt: Date;
}

/** Signs one non-overwritable authenticated asset for one server-owned evidence record. */
export function signPurchaseEvidenceUpload(input: {
  evidenceId: string; pickupId: string; lineItemId: string; assetId: string; now?: number; uploadTimestamp?: number;
}): SignedPurchaseEvidenceUpload | null {
  if (process.env.NODE_ENV === 'test' && process.env.ISOLATED_TEST_MEDIA_ADAPTER === 'true') {
    const now = input.now ?? Date.now();
    const folder = `${PURCHASE_EVIDENCE_UPLOAD_FOLDER}/${input.pickupId}/${input.lineItemId}`;
    const timestamp = input.uploadTimestamp ?? Math.floor(now / 1000);
    return {
      evidenceId: input.evidenceId,
      cloudName: 'isolated-test-cloud',
      apiKey: 'isolated-test-key',
      signature: 'isolated-test-signature',
      timestamp,
      folder,
      publicId: input.assetId.slice(folder.length + 1),
      assetId: input.assetId,
      uploadUrl: 'https://127.0.0.1.invalid/isolated-upload',
      resourceType: 'image',
      deliveryType: 'authenticated',
      allowedFormats: [...PURCHASE_EVIDENCE_ALLOWED_FORMATS],
      maxBytes: MAX_PURCHASE_EVIDENCE_MB * 1024 * 1024,
      authorizationExpiresAt: new Date(now + 300_000).toISOString(),
    } as unknown as SignedPurchaseEvidenceUpload;
  }
  const env = readEnv();
  if (!env) return null;
  const now = input.now ?? Date.now();
  const folder = `${PURCHASE_EVIDENCE_UPLOAD_FOLDER}/${input.pickupId}/${input.lineItemId}`;
  const publicId = input.assetId;
  if (!publicId.startsWith(`${folder}/`) || !/^[A-Za-z0-9-]+$/.test(input.evidenceId)) return null;
  // Cloudinary upload signatures remain valid for one hour from timestamp. Backdate by 55 minutes
  // to make the provider-side validity window approximately five minutes, rather than merely
  // advertising an application-side expiry while issuing a one-hour capability.
  const timestamp = input.uploadTimestamp ?? (Math.floor(now / 1000) - (CLOUDINARY_SIGNATURE_WINDOW_SECONDS - PURCHASE_EVIDENCE_AUTHORIZATION_TTL_SECONDS));
  const params = {
    allowed_formats: PURCHASE_EVIDENCE_ALLOWED_FORMATS,
    folder,
    overwrite: 'false',
    public_id: publicId.slice(folder.length + 1),
    timestamp,
    type: 'authenticated',
  };
  const expiresAt = new Date((timestamp + CLOUDINARY_SIGNATURE_WINDOW_SECONDS) * 1000);
  return {
    evidenceId: input.evidenceId,
    uploadUrl: `https://api.cloudinary.com/v1_1/${env.cloudName}/image/upload`,
    apiKey: env.apiKey,
    timestamp,
    folder,
    publicId: input.evidenceId,
    assetId: publicId,
    allowedFormats: PURCHASE_EVIDENCE_ALLOWED_FORMATS,
    maxMb: MAX_PURCHASE_EVIDENCE_MB,
    maxBytes: MAX_PURCHASE_EVIDENCE_MB * 1024 * 1024,
    signature: signParams(params, env.apiSecret),
    resourceType: 'image',
    deliveryType: 'authenticated',
    overwrite: false,
    authorizationExpiresAt: expiresAt,
  };
}

/** Builds the exact signed authenticated delivery URL; callers should proxy it behind app auth. */
let isolatedTestJpegBuffer: Buffer | null = null;
async function getIsolatedTestJpegBuffer(): Promise<Buffer> {
  if (isolatedTestJpegBuffer) return isolatedTestJpegBuffer;
  const sharp = (await import('sharp')).default;
  isolatedTestJpegBuffer = await sharp({
    create: { width: 800, height: 600, channels: 3, background: { r: 100, g: 150, b: 100 } },
  }).jpeg().toBuffer();
  return isolatedTestJpegBuffer;
}

export function authenticatedPurchaseEvidenceUrl(input: { assetId: string; version: number; format: string }): string | null {
  if (process.env.NODE_ENV === 'test' && process.env.ISOLATED_TEST_MEDIA_ADAPTER === 'true' && isolatedTestJpegBuffer) {
    return `data:image/jpeg;base64,${isolatedTestJpegBuffer.toString('base64')}`;
  }
  const env = readEnv();
  if (!env || !input.assetId.startsWith(`${PURCHASE_EVIDENCE_UPLOAD_FOLDER}/`) || !Number.isInteger(input.version) || input.version < 1 ||
    !PURCHASE_EVIDENCE_ALLOWED_FORMATS.split(',').includes(input.format.toLowerCase())) return null;
  const path = `v${input.version}/${input.assetId}.${input.format.toLowerCase()}`;
  const signature = createHash('sha1').update(`${path}${env.apiSecret}`).digest('base64url').slice(0, 8);
  return `https://res.cloudinary.com/${env.cloudName}/image/authenticated/s--${signature}--/${path}`;
}

export interface CloudinaryPurchaseEvidenceAsset {
  assetId: string;
  publicId: string;
  resourceType: string;
  deliveryType: string;
  bytes: number;
  format: string;
  width: number;
  height: number;
  version: number;
  createdAt: string;
}

export class CloudinaryEvidenceProviderError extends Error {
  constructor(message: string, readonly retryable: boolean) { super(message); this.name = 'CloudinaryEvidenceProviderError'; }
}

/** Queries Cloudinary's authenticated Admin API; client upload callbacks are never used as evidence. */
export async function getPurchaseEvidenceAsset(assetId: string): Promise<CloudinaryPurchaseEvidenceAsset | null> {
  if (process.env.NODE_ENV === 'test' && process.env.ISOLATED_TEST_MEDIA_ADAPTER === 'true') {
    const buf = await getIsolatedTestJpegBuffer();
    return {
      assetId: `isolated-${assetId}`,
      publicId: assetId,
      version: 1,
      format: 'jpg',
      bytes: buf.length,
      width: 800,
      height: 600,
      resourceType: 'image',
      deliveryType: 'authenticated',
      createdAt: new Date().toISOString(),
    };
  }
  const env = readEnv();
  if (!env) throw new CloudinaryEvidenceProviderError('Cloudinary evidence verification is not configured.', true);
  if (!assetId.startsWith(`${PURCHASE_EVIDENCE_UPLOAD_FOLDER}/`) || assetId.split('/').some((part) => !part || part === '.' || part === '..')) {
    throw new CloudinaryEvidenceProviderError('Evidence asset identity is outside the restricted evidence namespace.', false);
  }
  const publicId = assetId.split('/').map(encodeURIComponent).join('/');
  const url = `https://api.cloudinary.com/v1_1/${encodeURIComponent(env.cloudName)}/resources/image/authenticated/${publicId}`;
  let response: Response;
  try {
    response = await fetch(url, { headers: { Authorization: `Basic ${Buffer.from(`${env.apiKey}:${env.apiSecret}`).toString('base64')}`, Accept: 'application/json' }, signal: AbortSignal.timeout(10000) });
  } catch {
    throw new CloudinaryEvidenceProviderError('Cloudinary asset verification is temporarily unavailable.', true);
  }
  if (response.status === 404) return null;
  if (!response.ok) throw new CloudinaryEvidenceProviderError(`Cloudinary asset verification failed with HTTP ${response.status}.`, response.status === 429 || response.status >= 500);
  let value: unknown;
  try { value = await response.json(); } catch { throw new CloudinaryEvidenceProviderError('Cloudinary returned an invalid asset response.', true); }
  if (!value || typeof value !== 'object') throw new CloudinaryEvidenceProviderError('Cloudinary returned incomplete asset metadata.', true);
  const asset = value as Record<string, unknown>;
  return {
    assetId: String(asset.asset_id ?? ''), publicId: String(asset.public_id ?? ''), resourceType: String(asset.resource_type ?? ''),
    deliveryType: String(asset.type ?? ''), bytes: Number(asset.bytes), format: String(asset.format ?? '').toLowerCase(),
    width: Number(asset.width), height: Number(asset.height), version: Number(asset.version), createdAt: String(asset.created_at ?? ''),
  };
}

/** Deletes only a server-created evidence asset, never a client-selected Cloudinary identifier. */
export async function deletePurchaseEvidenceAsset(assetId: string): Promise<boolean> {
  const env = readEnv();
  if (!env) throw new CloudinaryEvidenceProviderError('Cloudinary evidence cleanup is not configured.', true);
  if (!assetId.startsWith(`${PURCHASE_EVIDENCE_UPLOAD_FOLDER}/`) || assetId.split('/').some((part) => !part || part === '.' || part === '..')) {
    throw new CloudinaryEvidenceProviderError('Evidence cleanup identity is outside the restricted evidence namespace.', false);
  }
  const timestamp = Math.floor(Date.now() / 1000);
  const params = { public_id: assetId, timestamp, type: 'authenticated' };
  const body = new URLSearchParams({ public_id: params.public_id, timestamp: String(params.timestamp), type: params.type,
    api_key: env.apiKey, signature: signParams(params, env.apiSecret) });
  let response: Response;
  try {
    response = await fetch(`https://api.cloudinary.com/v1_1/${encodeURIComponent(env.cloudName)}/image/destroy`, {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' }, body, signal: AbortSignal.timeout(10000),
    });
  } catch {
    throw new CloudinaryEvidenceProviderError('Cloudinary evidence cleanup is temporarily unavailable.', true);
  }
  if (!response.ok) throw new CloudinaryEvidenceProviderError(`Cloudinary evidence cleanup failed with HTTP ${response.status}.`, response.status === 429 || response.status >= 500);
  let result: unknown;
  try { result = await response.json(); } catch { throw new CloudinaryEvidenceProviderError('Cloudinary returned an invalid cleanup response.', true); }
  const outcome = result && typeof result === 'object' ? String((result as Record<string, unknown>).result ?? '') : '';
  if (outcome === 'ok' || outcome === 'not found') return outcome === 'ok';
  throw new CloudinaryEvidenceProviderError('Cloudinary did not confirm evidence asset cleanup.', true);
}

export interface SignedCustomerPickupPhotoUpload extends SignedUpload {
  photoId: string;
  assetId: string;
  resourceType: 'image';
  deliveryType: 'authenticated';
  overwrite: false;
  maxBytes: number;
  authorizationExpiresAt: Date;
}

/** Signs one non-overwritable authenticated asset for one customer pickup photo record. */
export function signCustomerPickupPhotoUpload(input: {
  photoId: string; pickupId: string; assetId: string; now?: number; uploadTimestamp?: number;
}): SignedCustomerPickupPhotoUpload | null {
  const env = readEnv();
  if (!env) return null;
  const now = input.now ?? Date.now();
  const folder = `${CUSTOMER_PICKUP_PHOTO_UPLOAD_FOLDER}/${input.pickupId}`;
  const publicId = input.assetId;
  if (!publicId.startsWith(`${folder}/`) || !/^[A-Za-z0-9-]+$/.test(input.photoId)) return null;
  const timestamp = input.uploadTimestamp ?? (Math.floor(now / 1000) - (CLOUDINARY_SIGNATURE_WINDOW_SECONDS - PURCHASE_EVIDENCE_AUTHORIZATION_TTL_SECONDS));
  const params = {
    allowed_formats: CUSTOMER_PICKUP_PHOTO_ALLOWED_FORMATS,
    folder,
    overwrite: 'false',
    public_id: publicId.slice(folder.length + 1),
    timestamp,
    type: 'authenticated',
  };
  const expiresAt = new Date((timestamp + CLOUDINARY_SIGNATURE_WINDOW_SECONDS) * 1000);
  return {
    photoId: input.photoId,
    uploadUrl: `https://api.cloudinary.com/v1_1/${env.cloudName}/image/upload`,
    apiKey: env.apiKey,
    timestamp,
    folder,
    publicId: input.photoId,
    assetId: publicId,
    allowedFormats: CUSTOMER_PICKUP_PHOTO_ALLOWED_FORMATS,
    maxMb: MAX_CUSTOMER_PICKUP_PHOTO_MB,
    maxBytes: MAX_CUSTOMER_PICKUP_PHOTO_MB * 1024 * 1024,
    signature: signParams(params, env.apiSecret),
    resourceType: 'image',
    deliveryType: 'authenticated',
    overwrite: false,
    authorizationExpiresAt: expiresAt,
  };
}

/** Builds a signed authenticated delivery URL for a customer pickup photo; callers proxy bytes behind auth. */
export function authenticatedCustomerPickupPhotoUrl(input: { assetId: string; version: number; format: string }): string | null {
  const env = readEnv();
  if (!env || !input.assetId.startsWith(`${CUSTOMER_PICKUP_PHOTO_UPLOAD_FOLDER}/`) || !Number.isInteger(input.version) || input.version < 1 ||
    !CUSTOMER_PICKUP_PHOTO_ALLOWED_FORMATS.split(',').includes(input.format.toLowerCase())) return null;
  const path = `v${input.version}/${input.assetId}.${input.format.toLowerCase()}`;
  const signature = createHash('sha1').update(`${path}${env.apiSecret}`).digest('base64url').slice(0, 8);
  return `https://res.cloudinary.com/${env.cloudName}/image/authenticated/s--${signature}--/${path}`;
}

/** Queries Cloudinary's authenticated Admin API for a customer pickup photo asset. */
export async function getCustomerPickupPhotoAsset(assetId: string): Promise<CloudinaryPurchaseEvidenceAsset | null> {
  const env = readEnv();
  if (!env) throw new CloudinaryEvidenceProviderError('Cloudinary photo verification is not configured.', true);
  if (!assetId.startsWith(`${CUSTOMER_PICKUP_PHOTO_UPLOAD_FOLDER}/`) || assetId.split('/').some((part) => !part || part === '.' || part === '..')) {
    throw new CloudinaryEvidenceProviderError('Photo asset identity is outside the restricted customer photo namespace.', false);
  }
  const publicId = assetId.split('/').map(encodeURIComponent).join('/');
  const url = `https://api.cloudinary.com/v1_1/${encodeURIComponent(env.cloudName)}/resources/image/authenticated/${publicId}`;
  let response: Response;
  try {
    response = await fetch(url, { headers: { Authorization: `Basic ${Buffer.from(`${env.apiKey}:${env.apiSecret}`).toString('base64')}`, Accept: 'application/json' }, signal: AbortSignal.timeout(10000) });
  } catch {
    throw new CloudinaryEvidenceProviderError('Cloudinary photo verification is temporarily unavailable.', true);
  }
  if (response.status === 404) return null;
  if (!response.ok) throw new CloudinaryEvidenceProviderError(`Cloudinary photo verification failed with HTTP ${response.status}.`, response.status === 429 || response.status >= 500);
  let value: unknown;
  try { value = await response.json(); } catch { throw new CloudinaryEvidenceProviderError('Cloudinary returned an invalid photo asset response.', true); }
  if (!value || typeof value !== 'object') throw new CloudinaryEvidenceProviderError('Cloudinary returned incomplete photo asset metadata.', true);
  const asset = value as Record<string, unknown>;
  return {
    assetId: String(asset.asset_id ?? ''), publicId: String(asset.public_id ?? ''), resourceType: String(asset.resource_type ?? ''),
    deliveryType: String(asset.type ?? ''), bytes: Number(asset.bytes), format: String(asset.format ?? '').toLowerCase(),
    width: Number(asset.width), height: Number(asset.height), version: Number(asset.version), createdAt: String(asset.created_at ?? ''),
  };
}

/** Deletes only a server-owned customer pickup photo asset inside the restricted customer namespace. */
export async function deleteCustomerPickupPhotoAsset(assetId: string): Promise<boolean> {
  const env = readEnv();
  if (!env) throw new CloudinaryEvidenceProviderError('Cloudinary photo cleanup is not configured.', true);
  if (!assetId.startsWith(`${CUSTOMER_PICKUP_PHOTO_UPLOAD_FOLDER}/`) || assetId.split('/').some((part) => !part || part === '.' || part === '..')) {
    throw new CloudinaryEvidenceProviderError('Photo cleanup identity is outside the restricted customer photo namespace.', false);
  }
  const timestamp = Math.floor(Date.now() / 1000);
  const params = { public_id: assetId, timestamp, type: 'authenticated' };
  const body = new URLSearchParams({
    public_id: params.public_id,
    timestamp: String(params.timestamp),
    type: params.type,
    api_key: env.apiKey,
    signature: signParams(params, env.apiSecret),
  });
  let response: Response;
  try {
    response = await fetch(`https://api.cloudinary.com/v1_1/${encodeURIComponent(env.cloudName)}/image/destroy`, {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' }, body, signal: AbortSignal.timeout(10000),
    });
  } catch {
    throw new CloudinaryEvidenceProviderError('Cloudinary photo cleanup is temporarily unavailable.', true);
  }
  if (!response.ok) throw new CloudinaryEvidenceProviderError(`Cloudinary photo cleanup failed with HTTP ${response.status}.`, response.status === 429 || response.status >= 500);
  let result: unknown;
  try { result = await response.json(); } catch { throw new CloudinaryEvidenceProviderError('Cloudinary returned an invalid cleanup response.', true); }
  const outcome = result && typeof result === 'object' ? String((result as Record<string, unknown>).result ?? '') : '';
  if (outcome === 'ok' || outcome === 'not found') return outcome === 'ok';
  throw new CloudinaryEvidenceProviderError('Cloudinary did not confirm photo cleanup.', true);
}

export function signPhotoUpload(now: number = Date.now()): SignedUpload | null {
  const env = readEnv();
  if (!env) return null;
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

export type CatalogImageTarget = 'CATEGORY' | 'MATERIAL' | 'EMPLOYEE' | 'CUSTOMER';

/** A signed, single-target upload. The random public id prevents replacements from overwriting a live asset. */
export function signCatalogImageUpload(
  targetType: CatalogImageTarget,
  targetId: string,
  now: number = Date.now(),
): SignedUpload | null {
  const env = readEnv();
  if (!env) return null;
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

/**
 * Cloudinary signs successful upload metadata only after it has decoded the image. Verifying that
 * response lets the API reject renamed/non-image payloads without downloading untrusted content.
 */
export function verifyCatalogImageUpload(
  response: CatalogCloudinaryResponse,
  targetType: CatalogImageTarget,
  targetId: string,
): { valid: true; asset: CatalogImageAsset } | { valid: false; reason: string } {
  const env = readEnv();
  if (!env) return { valid: false, reason: 'Image storage is not configured.' };
  const expectedPrefix = `${CATALOG_UPLOAD_FOLDER}/${targetType.toLowerCase()}/${targetId}/`;
  if (!response.publicId.startsWith(expectedPrefix)) return { valid: false, reason: 'The uploaded asset does not belong to this catalog record.' };
  if (response.resourceType !== 'image') return { valid: false, reason: 'Only decoded image assets are accepted.' };
  const format = response.format.toLowerCase();
  if (!CATALOG_ALLOWED_FORMATS.split(',').includes(format)) return { valid: false, reason: 'Only PNG, JPEG and WebP images are accepted.' };
  if (!Number.isInteger(response.bytes) || response.bytes < 1 || response.bytes > MAX_CATALOG_IMAGE_MB * 1024 * 1024) {
    return { valid: false, reason: `Images must be ${MAX_CATALOG_IMAGE_MB} MB or smaller.` };
  }
  if (!Number.isInteger(response.version) || response.version < 1 || !Number.isInteger(response.width) || response.width < 1 || !Number.isInteger(response.height) || response.height < 1) {
    return { valid: false, reason: 'The image could not be decoded safely.' };
  }
  if (!isTrustedPhotoUrl(response.secureUrl)) return { valid: false, reason: 'The image URL is not from the configured storage account.' };
  try {
    const path = decodeURIComponent(new URL(response.secureUrl).pathname);
    if (!path.endsWith(`/v${response.version}/${response.publicId}.${format}`)) {
      return { valid: false, reason: 'The image URL does not match the signed asset version.' };
    }
  } catch {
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

/** Delete only catalog-scoped assets; callers must first prove no catalog record still references it. */
export async function destroyCatalogImage(publicId: string): Promise<boolean> {
  const env = readEnv();
  if (!env || !publicId.startsWith(`${CATALOG_UPLOAD_FOLDER}/`)) return false;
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
  if (!response.ok) return false;
  const payload = await response.json() as { result?: string };
  return payload.result === 'ok' || payload.result === 'not found';
}

/**
 * True only for an https image link on OUR Cloudinary account. Without this check a customer could attach
 * any web address to a pickup and have the picker's phone open it.
 */
export function isTrustedPhotoUrl(url: unknown): url is string {
  const env = readEnv();
  if (!env || typeof url !== 'string' || url.length > 500) return false;
  try {
    const parsed = new URL(url);
    return (
      parsed.protocol === 'https:' &&
      parsed.hostname === 'res.cloudinary.com' &&
      parsed.pathname.startsWith(`/${env.cloudName}/image/upload/`)
    );
  } catch {
    return false;
  }
}
