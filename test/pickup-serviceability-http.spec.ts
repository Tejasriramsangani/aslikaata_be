import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { Test } from '@nestjs/testing';
import { INestApplication, Injectable, ValidationPipe } from '@nestjs/common';
import request from 'supertest';
import { JwtService } from '@nestjs/jwt';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { PickupsController } from '../src/modules/pickups/pickups.controller.js';
import { PickupsService } from '../src/modules/pickups/pickups.service.js';
import { ScrapPhotoEvidenceService } from '../src/modules/pickups/scrap-photo-evidence.service.js';
import { CustomerPickupPhotoService } from '../src/modules/pickups/customer-pickup-photo.service.js';
import { GlobalExceptionFilter } from '../src/common/filters/global-exception.filter.js';
import { IdentityController } from '../src/modules/identity/identity.controller.js';
import { IdentityService } from '../src/modules/identity/identity.service.js';
import { CatalogController } from '../src/modules/catalog/catalog.controller.js';
import { CatalogService } from '../src/modules/catalog/catalog.service.js';
import { ProductAnalyticsAccessGuard } from '../src/modules/catalog/product-analytics-access.guard.js';

@Injectable()
class IsolatedJwtStrategy extends PassportStrategy(Strategy, 'jwt') {
  constructor() { super({ jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(), secretOrKey: 'cf04b-isolated-test-only' }); }
  validate(payload: any) { return payload; }
}
const signer = new JwtService({ secret: 'cf04b-isolated-test-only' });
const authorization = (userId = id, role = 'CUSTOMER', staffRole?: string) =>
  `Bearer ${signer.sign({ userId, roles: [role], staffRole })}`;

const id = '640000000000000000000001';
const other = '640000000000000000000099';
const inside = { lat: 16.5, lng: 80.6 };
const outside = { lat: 16.3, lng: 80.4 };
const todayPlusThree = () => new Date(Date.now() + 3 * 86400000 + 5.5 * 3600000).toISOString().slice(0, 10);
const evidence = (point = inside) => ({ ...point, accuracyMeters: 20, capturedAt: new Date().toISOString() });

let app: INestApplication;
let addressPoint = inside;
let geocodeAvailable = true;
const created: any[] = [];
const writes = { pickup: vi.fn(), event: vi.fn(), outbox: vi.fn(), assignment: vi.fn(), financial: vi.fn() };
const record = <T>(value: T) => ({ session: async () => value, then: (resolve: (row: T) => unknown) => Promise.resolve(value).then(resolve) });
const service: any = Object.assign(Object.create(PickupsService.prototype), {
  addressModel: { findOne: vi.fn(async (query: any) => query._id === id && query.userId === id ? {
    line1: 'Synthetic address', city: 'Wrong city text', state: 'Andhra Pradesh', pincode: '999999',
    location: { type: 'Point', coordinates: [addressPoint.lng, addressPoint.lat] },
  } : null) },
  canonicalLocationService: { getCanonicalDivision: vi.fn(async () => ({
    _id: id, name: 'Vijayawada', code: 'VJA_C', state: 'Andhra Pradesh', isActive: true,
  })) },
  googleGeoService: { reverse: vi.fn(async (lat: number) => {
    if (!geocodeAvailable) throw new Error('Google lookup unavailable');
    return { resolved: true, city: lat === outside.lat ? 'Guntur' : 'Vijayawada', state: 'Andhra Pradesh', country: 'India' };
  }) },
  financialPosting: { pickupCompletionAccountReadiness: vi.fn(async () => { writes.financial(); return { ready: true }; }) },
  settingsService: { getWorkingDays: vi.fn(async () => [1, 2, 3, 4, 5, 6, 7]) },
  holidayService: { isHoliday: vi.fn(async () => false) },
  slotModel: { findById: vi.fn(() => record({ _id: id, isActive: true, maxPickups: 10, displayLabel: '09-11', startTime: '09:00', endTime: '11:00' })) },
  weightRangeModel: { findById: vi.fn(() => record({ _id: id, isActive: true, revision: 1, name: 'SMALL', displayLabel: '10-20kg', minGrams: 10000, maxGrams: 20000 })), db: { collection: () => ({ findOneAndUpdate: vi.fn(async () => ({})) }) } },
  catalogService: { listCategories: vi.fn(async () => [{ _id: id }]), listProducts: vi.fn(async () => []), getActiveRates: vi.fn(async () => []) },
  sequenceService: { generatePickupCode: vi.fn(async () => 'AK-SYNTHETIC'), getNextSequence: vi.fn(async () => 1) },
  transactionRunner: { runInTransaction: vi.fn(async (work: Function) => work({})) },
  pickupModel: { create: vi.fn(async (rows: any[]) => { writes.pickup(); const result = { ...rows[0], _id: id, save: vi.fn(async () => undefined) }; created.push(result); return [result]; }), countDocuments: vi.fn(() => ({ session: async () => 0 })), exists: vi.fn(async () => null) },
  pickupEventModel: { create: writes.event },
  outboxService: { createEvent: writes.outbox },
  stateMachine: { transition: vi.fn(async ({ pickup, toStatus }: any) => ({ ...pickup, status: toStatus })) },
  listCustomerPickups: vi.fn(async () => [{ _id: id, status: 'CONFIRMED' }]),
  getPickupById: vi.fn(async () => ({ _id: id, status: 'CONFIRMED', tracking: { phase: 'ON_THE_WAY' } })),
  cancelPickup: vi.fn(async () => ({ _id: id, status: 'CANCELLED' })),
});

const payload = (deviceLocation: any = evidence()) => ({ addressId: id, scheduledDate: todayPlusThree(), timeSlotId: id,
  estimatedWeightRangeId: id, estimatedWeightRangeRevision: 1, categoryIds: [id], settlementPreference: 'CASH', deviceLocation });
const post = (body: any, user = id) => request(app.getHttpServer()).post('/api/v1/customer/pickups/request').set('Authorization', authorization(user)).send(body);

beforeAll(async () => {
  const module = await Test.createTestingModule({ controllers: [PickupsController, IdentityController, CatalogController], providers: [
    { provide: PickupsService, useValue: service },
    { provide: IdentityService, useValue: { sendOtp: async () => ({ accepted: true }), verifyOtp: async () => ({ userId: id, created: true }) } },
    { provide: CatalogService, useValue: { getFullCatalog: async () => ({ categories: [] }) } },
    { provide: ProductAnalyticsAccessGuard, useValue: { canActivate: () => true } },
    { provide: ScrapPhotoEvidenceService, useValue: {} },
    { provide: CustomerPickupPhotoService, useValue: {} },
    IsolatedJwtStrategy,
  ] }).overrideGuard(ProductAnalyticsAccessGuard).useValue({ canActivate: () => true }).compile();
  app = module.createNestApplication({ logger: ['error'] });
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
  app.useGlobalFilters(new GlobalExceptionFilter());
  await app.init();
});
afterAll(async () => { await app?.close(); });
beforeEach(() => { addressPoint = inside; geocodeAvailable = true; created.length = 0; Object.values(writes).forEach((spy) => spy.mockClear()); });

describe('connected synthetic HTTP pickup serviceability', () => {
  it('allows browsing, OTP login/registration and profile access with an outside location', async () => {
    addressPoint = outside;
    expect((await request(app.getHttpServer()).get('/api/v1/catalog')).status).toBe(200);
    expect((await request(app.getHttpServer()).post('/api/v1/auth/otp/send').send({ mobile: '9000000001', purpose: 'LOGIN' })).status).toBe(200);
    expect((await request(app.getHttpServer()).post('/api/v1/auth/otp/verify').send({ mobile: '9000000001', code: '123456', purpose: 'LOGIN' })).status).toBe(200);
    expect((await request(app.getHttpServer()).get('/api/v1/auth/me').set('Authorization', authorization())).status).toBe(200);
  });
  it('requires a signed customer token', async () => {
    expect((await request(app.getHttpServer()).post('/api/v1/customer/pickups/request').send(payload())).status).toBe(401);
    expect((await request(app.getHttpServer()).post('/api/v1/customer/pickups/request').set('Authorization', authorization(id, 'EMPLOYEE')).send(payload())).status).toBe(403);
    expect(created).toHaveLength(0);
  });
  it('A/U: accepts both inside and associates the canonical division', async () => {
    const result = await post(payload());
    expect(result.status).toBe(201);
    expect(created).toHaveLength(1);
    expect(created[0].divisionId).toBe(id);
  });
  it.each([
    ['unsupported address', outside, 'PICKUP_ADDRESS_OUTSIDE_SERVICE_AREA'],
  ])('%s rejects before writes', async (_, address, code) => {
    addressPoint = address;
    const result = await post(payload(undefined));
    expect(result.status).toBe(400);
    expect(result.body.error.details.code).toBe(code);
    expect(created).toHaveLength(0);
    expect(writes.pickup).not.toHaveBeenCalled(); expect(writes.event).not.toHaveBeenCalled(); expect(writes.outbox).not.toHaveBeenCalled(); expect(writes.financial).not.toHaveBeenCalled();
  });
  it('K/L: missing polygon approval does not block; failed geocoding requests verification', async () => {
    geocodeAvailable = false;
    const response = await post(payload());
    expect(response.status).toBe(503);
    expect(response.body.error.details.code).toBe('PICKUP_ADDRESS_VERIFICATION_REQUIRED');
    expect(created).toHaveLength(0);
  });
  it('M/N/O: address ownership and coordinate checks survive direct API calls and spoofed city text', async () => {
    expect((await post(payload(), other)).status).toBe(400);
    addressPoint = outside; expect((await post({ ...payload(), city: 'Vijayawada' })).status).toBe(400);
    addressPoint = { lat: 999, lng: 80.6 }; expect((await post(payload())).status).toBe(400);
    expect(created).toHaveLength(0);
  });
  it('P: admin on-behalf request cannot use admin GPS', async () => {
    const result = await request(app.getHttpServer()).post('/api/v1/admin/pickups/request')
      .set('Authorization', authorization(id, 'ADMIN', 'SUPER_ADMIN'))
      .send({ ...payload(), customerId: other });
    expect(result.status).toBe(503); expect(created).toHaveLength(0);
  });
  it('Q/R/S: existing pickup reads, tracking and cancellation remain available without device location', async () => {
    expect((await request(app.getHttpServer()).get('/api/v1/customer/pickups').set('Authorization', authorization())).status).toBe(200);
    expect((await request(app.getHttpServer()).get(`/api/v1/customer/pickups/${id}`).set('Authorization', authorization())).status).toBe(200);
    expect((await request(app.getHttpServer()).post(`/api/v1/customer/pickups/${id}/cancel`).set('Authorization', authorization()).send({ reason: 'Customer request' })).status).toBe(201);
  });
});
