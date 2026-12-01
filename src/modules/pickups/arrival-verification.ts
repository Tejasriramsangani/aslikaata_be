import { BadRequestException, ServiceUnavailableException } from '@nestjs/common';
import type { ArrivalEvidenceDto } from './dto/field-ops.dto.js';

function distanceMeters(a: [number, number], b: [number, number]): number {
  const radians = Math.PI / 180;
  const latitudeDelta = (b[1] - a[1]) * radians;
  const longitudeDelta = (b[0] - a[0]) * radians;
  const value = Math.sin(latitudeDelta / 2) ** 2 + Math.cos(a[1] * radians) * Math.cos(b[1] * radians) * Math.sin(longitudeDelta / 2) ** 2;
  return 6371000 * 2 * Math.atan2(Math.sqrt(value), Math.sqrt(1 - value));
}

/** GPS is supporting evidence. Without an approved radius it is recorded, never presented as verified. */
export function assessArrival(target: number[] | undefined, evidence: ArrivalEvidenceDto, radiusSetting: string | undefined, now = new Date()) {
  const radius = radiusSetting === undefined || radiusSetting === '' ? null : Number(radiusSetting);
  if (radius !== null && (!Number.isFinite(radius) || radius <= 0)) throw new ServiceUnavailableException('Arrival radius configuration is invalid.');
  const hasEvidence = evidence.latitude !== undefined && evidence.longitude !== undefined && evidence.accuracyMeters !== undefined && evidence.capturedAt !== undefined;
  if (!hasEvidence) {
    if (radius !== null) throw new BadRequestException('A fresh GPS reading is required for arrival. Contact an administrator if location is unavailable.');
    return { verificationResult: 'NOT_CONFIGURED', distanceMeters: null, accuracyMeters: null, capturedAt: null, reportedCoordinates: null, pickupCoordinates: target || null };
  }
  const captured = new Date(evidence.capturedAt!);
  if (!Number.isFinite(captured.getTime()) || captured.getTime() > now.getTime() + 5000 || now.getTime() - captured.getTime() > 60000) {
    throw new BadRequestException('Location reading is stale. Refresh GPS and try again.');
  }
  const reportedCoordinates: [number, number] = [evidence.longitude!, evidence.latitude!];
  const validTarget = target?.length === 2 && Number.isFinite(target[0]) && Number.isFinite(target[1]);
  if (!validTarget && radius !== null) throw new BadRequestException('Pickup coordinates are unavailable for GPS arrival verification. Contact an administrator.');
  const distance = validTarget ? distanceMeters([target![0], target![1]], reportedCoordinates) : null;
  if (radius !== null && evidence.accuracyMeters! > radius) throw new BadRequestException('GPS accuracy is too low for arrival verification. Refresh GPS and try again.');
  if (radius !== null && distance !== null && distance > radius) throw new BadRequestException('Employee is outside the configured arrival area. Contact an administrator if the pickup pin is inaccurate.');
  return { verificationResult: radius === null ? 'NOT_CONFIGURED' : 'GPS_WITHIN_RADIUS', distanceMeters: distance, accuracyMeters: evidence.accuracyMeters!, capturedAt: captured, reportedCoordinates, pickupCoordinates: validTarget ? target : null };
}
