import { describe, expect, it } from 'vitest';
import { GoogleGeoService } from '../src/modules/geo/google-geo.service.js';
import { isVijayawada, validateCustomerPickupServiceability } from '../src/modules/routing/services/serviceability.service.js';

const vja = { resolved: true, city: ' Vijayawada ', state: 'ANDHRA   PRADESH', country: 'India' };
const outside = { resolved: true, city: 'Guntur', state: 'Andhra Pradesh', country: 'India' };
const device = () => ({ lat: 16.5062, lng: 80.648, accuracyMeters: 25, capturedAt: new Date() });

describe('Vijayawada city serviceability', () => {
  it('uses exact normalized city, state and country components', () => {
    expect(isVijayawada(vja)).toBe(true);
    expect(isVijayawada({ ...vja, city: 'Vijayawada Rural' })).toBe(false);
    expect(isVijayawada({ ...vja, state: 'Telangana' })).toBe(false);
    expect(isVijayawada({ ...vja, country: '' })).toBe(false);
  });
  it('extracts structured Google components without trusting formatted address substrings', () => {
    const place = new GoogleGeoService().toPlace([
      { types: ['locality'], long_name: 'Vijayawada' },
      { types: ['administrative_area_level_1'], long_name: 'Andhra Pradesh' },
      { types: ['country'], long_name: 'India' },
    ], 'Vijayawada, India', 16.5, 80.6);
    expect(isVijayawada(place)).toBe(true);
    expect(isVijayawada({ ...place, city: 'Guntur' })).toBe(false);
  });
  it('uses only the verified pickup address for booking eligibility', () => {
    expect(() => validateCustomerPickupServiceability({ addressPlace: vja })).not.toThrow();
    expect(() => validateCustomerPickupServiceability({ addressPlace: outside })).toThrow();
  });
  it('requests verification when selected address components are incomplete', () => {
    expect(() => validateCustomerPickupServiceability({ addressPlace: null })).toThrow();
    expect(() => validateCustomerPickupServiceability({ addressPlace: { ...vja, country: '' } })).toThrow();
  });
  it('does not need an approved polygon', () => {
    expect(() => validateCustomerPickupServiceability({ addressPlace: vja })).not.toThrow();
  });
});
