import { ConflictException, InternalServerErrorException, NotFoundException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { CanonicalLocationService } from '../src/modules/routing/services/canonical-location.service.js';
import { validateCustomerPickupServiceability } from '../src/modules/routing/services/serviceability.service.js';

const vja = { resolved: true, city: 'Vijayawada', state: 'Andhra Pradesh', country: 'India' };
const guntur = { ...vja, city: 'Guntur' };
const fix = () => ({ lat: 16.5062, lng: 80.648, accuracyMeters: 25, capturedAt: new Date() });

describe('LOC-01 CanonicalLocationService', () => {
  const makeSvc = (rows: any[]) => new CanonicalLocationService({
    find: vi.fn(() => ({ lean: () => ({ exec: async () => rows }) })),
  } as any);
  it('resolves exactly one active VJA_C without boundary metadata', async () => {
    await expect(makeSvc([{ _id: 'vja-id', code: 'VJA_C', name: 'Vijayawada', state: 'Andhra Pradesh', isActive: true }]).getCanonicalDivisionId()).resolves.toBe('vja-id');
  });
  it('rejects a missing, duplicated or inactive canonical division', async () => {
    await expect(makeSvc([]).getCanonicalDivisionId()).rejects.toThrow(NotFoundException);
    await expect(makeSvc([{ _id: '1' }, { _id: '2' }]).getCanonicalDivisionId()).rejects.toThrow(ConflictException);
    await expect(makeSvc([{ _id: '1', isActive: false }]).getCanonicalDivisionId()).rejects.toThrow(InternalServerErrorException);
  });
});

describe('LOC-02 booking city rule', () => {
  it('accepts Vijayawada current and address; rejects current, address or both outside', () => {
    expect(() => validateCustomerPickupServiceability({ deviceLocation: fix(), currentPlace: vja, addressPlace: vja })).not.toThrow();
    for (const [currentPlace, addressPlace] of [[guntur, vja], [vja, guntur], [guntur, guntur]]) {
      expect(() => validateCustomerPickupServiceability({ deviceLocation: fix(), currentPlace, addressPlace })).toThrow();
    }
  });
  it('requires a fresh accurate GPS fix and resolved city components', () => {
    for (const deviceLocation of [null, { ...fix(), capturedAt: new Date(Date.now() - 65000) },
      { ...fix(), capturedAt: new Date(Date.now() + 30000) }, { ...fix(), accuracyMeters: 150 }]) {
      expect(() => validateCustomerPickupServiceability({ deviceLocation, currentPlace: vja, addressPlace: vja })).toThrow();
    }
    expect(() => validateCustomerPickupServiceability({ deviceLocation: fix(), currentPlace: null, addressPlace: vja })).toThrow();
  });
});
