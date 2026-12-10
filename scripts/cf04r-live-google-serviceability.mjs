import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import dotenv from 'dotenv';
import { fileURLToPath } from 'node:url';
import { GoogleGeoService } from '../dist/modules/geo/google-geo.service.js';
import { validateCustomerPickupServiceability } from '../dist/modules/routing/services/serviceability.service.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
dotenv.config({ path: path.join(root, '.env'), quiet: true });
const outputPath = path.join(root, '.design-qa', 'cf04r-live-google-serviceability.json');

const cases = [
  { name: 'Benz Circle, Vijayawada', expected: 'SERVICEABLE' },
  { name: 'Madhura Nagar, Vijayawada', expected: 'SERVICEABLE' },
  { name: 'Patamata, Vijayawada', expected: 'SERVICEABLE' },
  { name: 'Gunadala, Vijayawada', expected: 'SERVICEABLE' },
  { name: 'One Town, Vijayawada', expected: 'SERVICEABLE' },
  { name: 'Bhavanipuram, Vijayawada', expected: 'SERVICEABLE' },
  { name: 'Guntur, Andhra Pradesh, India', expected: 'NOT_SERVICEABLE' },
  { name: 'Tenali, Andhra Pradesh, India', expected: 'NOT_SERVICEABLE' },
  { name: 'Hyderabad, Telangana, India', expected: 'NOT_SERVICEABLE' },
  { name: 'Mangalagiri, Andhra Pradesh, India', expected: 'NOT_SERVICEABLE' },
];

if (!process.env.GOOGLE_MAPS_API_KEY?.trim()) {
  console.error('BLOCKED: GOOGLE_MAPS_API_KEY is not configured in the existing Backend environment.');
  process.exit(2);
}

const captures = [];
const google = new GoogleGeoService(async (url, init) => {
  const response = await fetch(url, init);
  const body = await response.json();
  captures.push(body);
  return { ok: response.ok, status: response.status, json: async () => body };
});

const allowedComponentTypes = new Set([
  'locality', 'postal_town', 'administrative_area_level_1', 'administrative_area_level_2',
  'administrative_area_level_3', 'neighborhood', 'sublocality', 'sublocality_level_1',
  'sublocality_level_2', 'sublocality_level_3', 'country',
]);
const normalize = value => String(value || '').normalize('NFKC').trim().replace(/\s+/g, ' ').toLocaleLowerCase('en');
const results = [];

for (const item of cases) {
  const before = captures.length;
  try {
    const suggestions = await google.search(item.name, randomUUID(), 16.5062, 80.648);
    if (!suggestions.length) {
      results.push({ location: item.name, expected: item.expected, actual: 'VERIFICATION_FAILED', outcome: 'FAIL', blocker: 'Google Places Autocomplete returned no candidates.' });
      continue;
    }
    const needle = normalize(item.name.split(',')[0]);
    const selected = suggestions.find(suggestion => normalize(suggestion.label).includes(needle)) || suggestions[0];
    const rawBeforeDetails = captures.length;
    const place = await google.details(selected.placeId, randomUUID());
    const rawDetails = captures.slice(rawBeforeDetails).find(body => Array.isArray(body?.addressComponents));
    const components = (rawDetails?.addressComponents || []).flatMap(component => {
      const types = Array.isArray(component?.types) ? component.types.filter(type => allowedComponentTypes.has(type)) : [];
      return types.length ? [{ value: String(component.longText || component.long_name || ''), types }] : [];
    });
    let actual = 'SERVICEABLE';
    let serviceabilityCode;
    try { validateCustomerPickupServiceability({ addressPlace: place }); }
    catch (error) {
      const response = typeof error?.getResponse === 'function' ? error.getResponse() : null;
      serviceabilityCode = response && typeof response === 'object' ? response.code : undefined;
      actual = serviceabilityCode === 'PICKUP_ADDRESS_OUTSIDE_SERVICE_AREA' ? 'NOT_SERVICEABLE' : 'VERIFICATION_FAILED';
    }
    const outcome = actual === item.expected ? 'PASS' : 'FAIL';
    results.push({
      location: item.name,
      googlePrediction: selected.label,
      placeId: selected.placeId,
      structuredComponents: components,
      resolved: { city: place.city, state: place.state, country: place.country, latitude: place.latitude, longitude: place.longitude },
      expected: item.expected,
      actual,
      serviceabilityCode,
      outcome,
      googleRequests: captures.length - before,
    });
  } catch (error) {
    results.push({ location: item.name, expected: item.expected, actual: 'VERIFICATION_FAILED', outcome: 'FAIL', error: String(error?.message || error), googleRequests: captures.length - before });
  }
}

const report = {
  source: 'Live Google Places Autocomplete and Place Details; existing compiled GoogleGeoService.toPlace and validateCustomerPickupServiceability',
  databaseConnected: false,
  pickupWritesAttempted: false,
  locationsQueried: results.length,
  totalGoogleRequests: results.reduce((sum, result) => sum + (result.googleRequests || 0), 0),
  supported: { pass: results.filter(result => result.expected === 'SERVICEABLE' && result.outcome === 'PASS').length, total: cases.filter(item => item.expected === 'SERVICEABLE').length },
  unsupported: { pass: results.filter(result => result.expected === 'NOT_SERVICEABLE' && result.outcome === 'PASS').length, total: cases.filter(item => item.expected === 'NOT_SERVICEABLE').length },
  results,
};
fs.mkdirSync(path.dirname(outputPath), { recursive: true });
fs.writeFileSync(outputPath, JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
if (results.some(result => result.outcome !== 'PASS')) process.exitCode = 1;
