import { describe, expect, it } from 'vitest';
import { VehicleStatus } from '../src/modules/routing/schemas/vehicle.schema.js';
import { isVehicleOperationalForDispatch } from '../src/modules/routing/services/route-runs.service.js';

describe('manual dispatch vehicle eligibility', () => {
  it('offers only active registry vehicles for assignment', () => {
    expect(isVehicleOperationalForDispatch(VehicleStatus.ACTIVE)).toBe(true);
    expect(isVehicleOperationalForDispatch(VehicleStatus.MAINTENANCE)).toBe(false);
    expect(isVehicleOperationalForDispatch(VehicleStatus.RETIRED)).toBe(false);
    expect(isVehicleOperationalForDispatch(undefined)).toBe(false);
  });
});
