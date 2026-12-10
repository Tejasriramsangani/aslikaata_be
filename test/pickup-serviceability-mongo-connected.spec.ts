import 'reflect-metadata';
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import mongoose, { Types, type Connection } from 'mongoose';
import { Test } from '@nestjs/testing';
import { Injectable, type INestApplication, ValidationPipe } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import request from 'supertest';
import { PickupsController } from '../src/modules/pickups/pickups.controller.js';
import { PickupsService } from '../src/modules/pickups/pickups.service.js';
import { Pickup, PickupSchema } from '../src/modules/pickups/schemas/pickup.schema.js';
import { Address, AddressSchema } from '../src/modules/customers/schemas/address.schema.js';
import { Division, DivisionSchema } from '../src/modules/routing/schemas/division.schema.js';
import { ScrapCategory, ScrapCategorySchema } from '../src/modules/catalog/schemas/scrap-category.schema.js';
import { Vehicle, VehicleSchema, VehicleStatus } from '../src/modules/routing/schemas/vehicle.schema.js';
import { EmployeeProfile, EmployeeProfileSchema, EmployeeStatus } from '../src/modules/employees/schemas/employee-profile.schema.js';
import { User, UserSchema, UserStatus } from '../src/modules/identity/schemas/user.schema.js';
import { EmployeesController } from '../src/modules/employees/employees.controller.js';
import { EmployeesService } from '../src/modules/employees/employees.service.js';
import { YardInventoryService } from '../src/modules/operations/yard-inventory.service.js';
import { AdminRoutingController } from '../src/modules/routing/controllers/admin-routing.controller.js';
import { RouteRunsService } from '../src/modules/routing/services/route-runs.service.js';
import { DivisionService } from '../src/modules/routing/services/division.service.js';
import { VehicleService } from '../src/modules/routing/services/vehicle.service.js';
import { RouteScheduleService } from '../src/modules/routing/services/route-schedule.service.js';
import { HolidayService } from '../src/modules/routing/services/holiday.service.js';
import { AppSettingsService } from '../src/modules/routing/services/app-settings.service.js';
import { OrderClassificationService } from '../src/modules/routing/services/order-classification.service.js';
import { AvailabilityService } from '../src/modules/routing/services/availability.service.js';
import { CatalogService } from '../src/modules/catalog/catalog.service.js';
import { getModelToken } from '@nestjs/mongoose';
import { CanonicalLocationService } from '../src/modules/routing/services/canonical-location.service.js';
import { ScrapPhotoEvidenceService } from '../src/modules/pickups/scrap-photo-evidence.service.js';
import { CustomerPickupPhotoService } from '../src/modules/pickups/customer-pickup-photo.service.js';
import { GlobalExceptionFilter } from '../src/common/filters/global-exception.filter.js';

const enabled = process.env.RUN_CF04C_CONNECTED === 'explicit-isolated-run';
const owner = new Types.ObjectId(), other = new Types.ObjectId(), divisionId = new Types.ObjectId();
const inside = { lat: 16.5, lng: 80.6 }, outside = { lat: 16.3, lng: 80.4 };
const fix = (point = inside) => ({ ...point, accuracyMeters: 20, capturedAt: new Date().toISOString() });
const date = () => new Date(Date.now() + 3 * 86400000 + 5.5 * 3600000).toISOString().slice(0, 10);
const signer = new JwtService({ secret: 'cf04c-isolated-jwt-only' });
const bearer = (id = owner, role = 'CUSTOMER', staffRole?: string) => `Bearer ${signer.sign({ userId: String(id), roles: [role], staffRole })}`;

@Injectable()
class IsolatedJwtStrategy extends PassportStrategy(Strategy, 'jwt') {
  constructor() { super({ jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(), secretOrKey: 'cf04c-isolated-jwt-only' }); }
  validate(payload: any) { return payload; }
}

describe.skipIf(!enabled)('CF-04C isolated MongoDB-connected pickup acceptance', () => {
  let replSet: MongoMemoryReplSet;
  let connection: Connection;
  let app: INestApplication;
  let dbPath: string;
  let externalServer = false;
  let divisionModel: any;
  let pickupModel: any;
  let vehicleModel: any;
  let profileModel: any;
  let userModel: any;
  const addressIds = { inside: new Types.ObjectId(), outside: new Types.ObjectId(), other: new Types.ObjectId() };
  const slotId = new Types.ObjectId(), weightRangeId = new Types.ObjectId();
  const record = <T>(value: T) => ({ session: async () => value, then: (resolve: (row: T) => unknown) => Promise.resolve(value).then(resolve) });
  const body = (addressId = addressIds.inside, deviceLocation: any = fix()) => ({ addressId: String(addressId),
    scheduledDate: date(), timeSlotId: String(slotId), estimatedWeightRangeId: String(weightRangeId),
    estimatedWeightRangeRevision: 1, selectedScrapTypes: ['iron'], settlementPreference: 'CASH', deviceLocation });
  const post = (payload: any, user = owner) => request(app.getHttpServer()).post('/api/v1/customer/pickups/request')
    .set('Authorization', bearer(user)).send(payload);
  const counts = async () => {
    const db = connection.db!;
    const collections = ['pickups', 'outboxevents', 'pickupevents', 'settlements', 'paymentinstructions', 'notifications'];
    const results: Record<string, number> = {};
    for (const name of collections) results[name] = await db.collection(name).countDocuments();
    results.assignments = await db.collection('pickups').countDocuments({ assignment: { $ne: null } });
    return results;
  };
  const rejectWithoutWrites = async (payload: any, expectedStatus = 400, user = owner) => {
    const before = await counts();
    const response = await post(payload, user);
    const after = await counts();
    expect(response.status, JSON.stringify(response.body)).toBe(expectedStatus);
    expect(after).toEqual(before);
    return response;
  };

  beforeAll(async () => {
    const externalUri = process.env.CF04C_MONGO_URI;
    if (externalUri) {
      if (!/^mongodb:\/\/(127\.0\.0\.1|localhost):\d+\/cf04c_connected\?replicaSet=/.test(externalUri)) throw new Error('Only isolated loopback replica-set URI is permitted');
      externalServer = true;
      dbPath = 'external isolated CF04C process';
      connection = await mongoose.createConnection(externalUri, { autoIndex: false }).asPromise();
    } else {
      const root = process.env.CF04C_ISOLATED_ROOT;
      const binary = process.env.MONGOMS_SYSTEM_BINARY;
      if (!root || !binary || !fs.existsSync(binary) || !path.isAbsolute(root) ||
        !root.toLowerCase().startsWith('d:\\asli-kaata-testinfrastructure')) throw new Error('Explicit isolated D: test root and binary required');
      dbPath = path.join(root, `tmp-cf04c-connected-${process.pid}-${Date.now()}`);
      fs.mkdirSync(dbPath, { recursive: true });
      replSet = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: 'wiredTiger' }, instanceOpts: [{ dbPath }] });
      connection = await mongoose.createConnection(replSet.getUri('cf04c_connected'), { autoIndex: false }).asPromise();
    }
    if (connection.db?.databaseName !== 'cf04c_connected') throw new Error('Isolated database name mismatch');
    const addressModel = connection.model(Address.name, AddressSchema);
    divisionModel = connection.model(Division.name, DivisionSchema);
    connection.model(ScrapCategory.name, ScrapCategorySchema);
    pickupModel = connection.model(Pickup.name, PickupSchema);
    vehicleModel = connection.model(Vehicle.name, VehicleSchema);
    profileModel = connection.model(EmployeeProfile.name, EmployeeProfileSchema);
    userModel = connection.model(User.name, UserSchema);
    await divisionModel.create({ _id: divisionId, code: 'VJA_C', name: 'Vijayawada', city: 'Vijayawada', state: 'Andhra Pradesh', isActive: true });
    await addressModel.insertMany([
      { _id: addressIds.inside, userId: owner, line1: 'Synthetic inside', city: 'Not trusted', state: 'Andhra Pradesh', pincode: '999999', location: { type: 'Point', coordinates: [inside.lng, inside.lat] } },
      { _id: addressIds.outside, userId: owner, line1: 'Synthetic outside', city: 'Vijayawada', state: 'Andhra Pradesh', pincode: '520001', location: { type: 'Point', coordinates: [outside.lng, outside.lat] } },
      { _id: addressIds.other, userId: other, line1: 'Other customer', city: 'Vijayawada', state: 'Andhra Pradesh', pincode: '520001', location: { type: 'Point', coordinates: [inside.lng, inside.lat] } },
    ]);
    const service: any = Object.assign(Object.create(PickupsService.prototype), {
      addressModel, pickupModel, canonicalLocationService: new CanonicalLocationService(divisionModel),
      googleGeoService: { reverse: async (lat: number) => ({ resolved: true,
        city: lat === outside.lat ? 'Guntur' : 'Vijayawada', state: 'Andhra Pradesh', country: 'India' }) },
      financialPosting: { pickupCompletionAccountReadiness: vi.fn(async () => ({ ready: true })) },
      settingsService: { getWorkingDays: vi.fn(async () => [1, 2, 3, 4, 5, 6, 7]) },
      holidayService: { isHoliday: vi.fn(async () => false) },
      slotModel: { findById: vi.fn(() => record({ _id: slotId, isActive: true, maxPickups: 100, displayLabel: '09-11', startTime: '09:00', endTime: '11:00' })) },
      weightRangeModel: { findById: vi.fn(() => record({ _id: weightRangeId, isActive: true, revision: 1, name: 'SMALL', displayLabel: '10-20kg', minGrams: 10000, maxGrams: 20000 })), db: connection.db },
      catalogService: { listCategories: vi.fn(async () => []), listProducts: vi.fn(async () => []), getActiveRates: vi.fn(async () => []) },
      sequenceService: { generatePickupCode: vi.fn(async () => `AK-CF04C-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`), getNextSequence: vi.fn(async () => 1) },
      transactionRunner: { runInTransaction: async (work: (session: any) => Promise<any>) => {
        const session = await connection.startSession();
        try { return await session.withTransaction(() => work(session)); } finally { await session.endSession(); }
      } },
      stateMachine: { transition: async ({ pickup, toStatus, session }: any) => { pickup.status = toStatus; await pickup.save({ session }); return pickup; } },
      outboxService: { createEvent: async (type: string, payload: any, session: any) => connection.db!.collection('outboxevents').insertOne({ type, payload }, { session }) },
    });
    const employeeService: any = Object.assign(Object.create(EmployeesService.prototype), { profileModel });
    const routeRunsService: any = Object.assign(Object.create(RouteRunsService.prototype), { vehicleModel, pickupModel });
    const module = await Test.createTestingModule({ controllers: [PickupsController, EmployeesController, AdminRoutingController], providers: [
      { provide: PickupsService, useValue: service }, { provide: ScrapPhotoEvidenceService, useValue: {} },
      { provide: CustomerPickupPhotoService, useValue: {} }, IsolatedJwtStrategy,
      { provide: EmployeesService, useValue: employeeService }, { provide: YardInventoryService, useValue: {} },
      { provide: RouteRunsService, useValue: routeRunsService },
      ...[DivisionService, VehicleService, RouteScheduleService, HolidayService, AppSettingsService,
        OrderClassificationService, AvailabilityService, CatalogService].map((provide) => ({ provide, useValue: {} })),
      { provide: getModelToken(Pickup.name), useValue: pickupModel },
    ] }).compile();
    app = module.createNestApplication({ logger: ['error'] });
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    app.useGlobalFilters(new GlobalExceptionFilter());
    await app.init();
    console.log(`CF04C_ISOLATED_DB=${connection.db?.databaseName} PATH=${dbPath}`);
  }, 90_000);
  afterAll(async () => { await app?.close(); await connection?.close(); if (!externalServer) await replSet?.stop(); }, 30_000);

  it('A/I: creates one pickup in MongoDB with the canonical division', async () => {
    const before = await counts();
    const response = await post(body());
    expect(response.status, JSON.stringify(response.body)).toBe(201);
    const after = await counts();
    expect(after.pickups - before.pickups).toBe(1);
    const saved = await pickupModel.findOne({ pickupCode: response.body.pickupCode });
    expect(String(saved.divisionId)).toBe(String(divisionId));
  });
  it('B/C/D: rejects outside physical, address and both with zero collection deltas', async () => {
    await rejectWithoutWrites(body(addressIds.inside, fix(outside)));
    await rejectWithoutWrites(body(addressIds.outside, fix(inside)));
    await rejectWithoutWrites(body(addressIds.outside, fix(outside)));
  });
  it('E/F: rejects missing, stale, inaccurate GPS and another customer address', async () => {
    const missing = body(); delete (missing as any).deviceLocation;
    await rejectWithoutWrites(missing);
    await rejectWithoutWrites(body(addressIds.inside, { ...fix(), capturedAt: new Date(Date.now() - 61000).toISOString() }));
    await rejectWithoutWrites(body(addressIds.inside, { ...fix(), accuracyMeters: 101 }));
    await rejectWithoutWrites(body(addressIds.other));
  });
  it('G: no polygon or approval metadata does not block an otherwise eligible booking', async () => {
    const before = await counts();
    const response = await post(body());
    expect(response.status, JSON.stringify(response.body)).toBe(201);
    const after = await counts();
    expect(after.pickups - before.pickups).toBe(1);
  });
  it('H: admin on-behalf bypass fails with zero writes', async () => {
    const before = await counts();
    const response = await request(app.getHttpServer()).post('/api/v1/admin/pickups/request')
      .set('Authorization', bearer(owner, 'ADMIN', 'SUPER_ADMIN')).send({ ...body(), customerId: String(other) });
    expect(response.status).toBe(503);
    expect(await counts()).toEqual(before);
  });
  it('M/N: existing pickup read and eligible cancellation stay accessible', async () => {
    const saved = await pickupModel.findOne({ customerId: owner });
    expect((await request(app.getHttpServer()).get('/api/v1/customer/pickups').set('Authorization', bearer())).status).toBe(200);
    expect((await request(app.getHttpServer()).get(`/api/v1/customer/pickups/${saved._id}`).set('Authorization', bearer())).status).toBe(200);
    const cancel = await request(app.getHttpServer()).post(`/api/v1/customer/pickups/${saved._id}/cancel`)
      .set('Authorization', bearer()).send({ reason: 'Customer request' });
    expect(cancel.status, JSON.stringify(cancel.body)).toBe(201);
  });
  it('O: authenticated employee and fleet views preserve operational eligibility', async () => {
    const users = await userModel.insertMany([
      { mobile: '9000000001', roles: ['EMPLOYEE'], status: UserStatus.ACTIVE },
      { mobile: '9000000002', roles: ['EMPLOYEE'], status: UserStatus.ACTIVE },
      { mobile: '9000000003', roles: ['EMPLOYEE'], status: UserStatus.SUSPENDED },
    ]);
    await profileModel.insertMany([
      { userId: users[0]._id, divisionId, employeeCode: 'CF04C-ON', fullName: 'Test On Duty', status: EmployeeStatus.APPROVED, onDuty: true },
      { userId: users[1]._id, divisionId, employeeCode: 'CF04C-OFF', fullName: 'Test Off Duty', status: EmployeeStatus.APPROVED, onDuty: false },
      { userId: users[2]._id, divisionId, employeeCode: 'CF04C-SUSPENDED', fullName: 'Test Suspended', status: EmployeeStatus.APPROVED, onDuty: true },
    ]);
    await vehicleModel.insertMany([
      { divisionId, registrationNumber: 'CF04C ACTIVE', name: 'Test Active', vehicleType: 'EV_AUTO', capacityKg: 500, maxStops: 20, status: VehicleStatus.ACTIVE },
      { divisionId, registrationNumber: 'CF04C MAINT', name: 'Test Maintenance', vehicleType: 'EV_AUTO', capacityKg: 500, maxStops: 20, status: VehicleStatus.MAINTENANCE },
    ]);
    const auth = bearer(owner, 'ADMIN', 'SUPER_ADMIN');
    const employees = await request(app.getHttpServer()).get(`/api/v1/admin/employees/directory?divisionId=${divisionId}`)
      .set('Authorization', auth);
    expect(employees.status, JSON.stringify(employees.body)).toBe(200);
    expect(employees.body.summary.total).toBe(3);
    expect(employees.body.summary.onDuty).toBe(1);
    expect(employees.body.summary.offDuty).toBe(1);
    const fleet = await request(app.getHttpServer()).get('/api/v1/admin/dispatch/fleet').set('Authorization', auth);
    expect(fleet.status, JSON.stringify(fleet.body)).toBe(200);
    expect(fleet.body.totalVehicles).toBe(2);
    expect(fleet.body.vehicles.find((vehicle: any) => vehicle.registrationNumber === 'CF04C ACTIVE').operationallyAvailable).toBe(true);
    expect(fleet.body.vehicles.find((vehicle: any) => vehicle.registrationNumber === 'CF04C MAINT').operationallyAvailable).toBe(false);
  });
});
