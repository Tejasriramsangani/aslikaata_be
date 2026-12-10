import { BadRequestException } from '@nestjs/common';

export interface DeviceLocationEvidence {
  lat: number;
  lng: number;
  accuracyMeters?: number;
  capturedAt?: string | Date;
}

export interface ResolvedCity {
  resolved: boolean;
  city: string;
  state: string;
  country: string;
}

export interface PickupServiceabilityInput {
  addressPlace?: ResolvedCity | null;
}

export const MAX_LOCATION_AGE_MS = 60_000;
export const MAX_ACCURACY_METERS = 100;
export const MAX_FUTURE_SKEW_MS = 5_000;

export function isValidCoordinate(lat: unknown, lng: unknown): boolean {
  return typeof lat === 'number' && typeof lng === 'number' &&
    Number.isFinite(lat) && Number.isFinite(lng) &&
    lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180;
}

/** Exact component comparison after Unicode, case and whitespace normalization. */
export function normalizePlacePart(value: unknown): string {
  return typeof value === 'string'
    ? value.normalize('NFKC').trim().replace(/\s+/g, ' ').toLocaleLowerCase('en')
    : '';
}

export function isVijayawada(place: ResolvedCity | null | undefined): boolean {
  return Boolean(place?.resolved &&
    normalizePlacePart(place.city) === 'vijayawada' &&
    normalizePlacePart(place.state) === 'andhra pradesh' &&
    normalizePlacePart(place.country) === 'india');
}

export function validateDeviceLocationEvidence(deviceLocation: DeviceLocationEvidence | null | undefined, now = new Date()): void {
  if (!deviceLocation || !isValidCoordinate(deviceLocation.lat, deviceLocation.lng)) {
    throw new BadRequestException({ code: 'LOCATION_VERIFICATION_REQUIRED', message: 'Check your current location again.' });
  }
  if (typeof deviceLocation.accuracyMeters !== 'number' || !Number.isFinite(deviceLocation.accuracyMeters) ||
    deviceLocation.accuracyMeters <= 0 || deviceLocation.accuracyMeters > MAX_ACCURACY_METERS) {
    throw new BadRequestException({ code: 'LOCATION_ACCURACY_INSUFFICIENT', message: 'Current location accuracy is insufficient. Please check your location again.' });
  }
  const capturedMs = deviceLocation.capturedAt ? new Date(deviceLocation.capturedAt).getTime() : NaN;
  const nowMs = now.getTime();
  if (!Number.isFinite(capturedMs) || capturedMs - nowMs > MAX_FUTURE_SKEW_MS || nowMs - capturedMs > MAX_LOCATION_AGE_MS) {
    throw new BadRequestException({ code: 'LOCATION_VERIFICATION_EXPIRED', message: 'Your location verification has expired. Please check your location again.' });
  }
}

export function validateCustomerPickupServiceability(input: PickupServiceabilityInput): void {
  if (!input.addressPlace?.resolved || !input.addressPlace.city || !input.addressPlace.state || !input.addressPlace.country) {
    throw new BadRequestException({ code: 'PICKUP_ADDRESS_VERIFICATION_REQUIRED', message: 'Verify the selected pickup address again.' });
  }
  if (!isVijayawada(input.addressPlace)) {
    throw new BadRequestException({ code: 'PICKUP_ADDRESS_OUTSIDE_SERVICE_AREA',
      message: 'Our doorstep scrap collection service is currently available only in Vijayawada, Andhra Pradesh.' });
  }
}
