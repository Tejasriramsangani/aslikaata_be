import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { BadRequestException, NotFoundException, UnauthorizedException, ValidationPipe, type ExecutionContext, type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { Model } from 'mongoose';
import { CustomersService } from '../src/modules/customers/customers.service.js';
import { CustomersController } from '../src/modules/customers/customers.controller.js';
import { JwtAuthGuard } from '../src/common/guards/jwt-auth.guard.js';
import type { AddressDocument } from '../src/modules/customers/schemas/address.schema.js';
import type { CustomerProfileDocument } from '../src/modules/customers/schemas/customer-profile.schema.js';
import type { UpdateAddressDto } from '../src/modules/customers/dto/customer.dto.js';

const id = '111111111111111111111111', owner = '222222222222222222222222';
const dto = (): UpdateAddressDto => ({ line1: 'Updated fixture road', city: 'Fixture city', state: 'Fixture state', pincode: '520010', coordinates: [80.66, 16.49], houseNumber: '4B', line2: 'Building', landmark: 'Gate', label: 'OTHER', labelName: 'Family' });
const model = {
  findOneAndUpdate: vi.fn(), create: vi.fn(), updateMany: vi.fn(), countDocuments: vi.fn(), findOneAndDelete: vi.fn(),
};
const service = new CustomersService({} as Model<CustomerProfileDocument>, model as unknown as Model<AddressDocument>);
beforeEach(() => {
  vi.clearAllMocks();
  model.findOneAndUpdate.mockImplementation(async (filter, update) => filter.userId === owner ? { _id: id, userId: owner, isDefault: true, createdAt: 'existing', ...update.$set } : null);
});

describe('owned saved-address update', () => {
  it('updates the same ID atomically while preserving primary and ownership metadata', async () => {
    const updated = await service.updateAddress(owner, id, dto());
    expect(updated).toMatchObject({ _id: id, userId: owner, isDefault: true, line1: 'Updated fixture road', location: { type: 'Point', coordinates: [80.66, 16.49] } });
    expect(model.findOneAndUpdate).toHaveBeenCalledWith({ _id: id, userId: owner }, { $set: expect.objectContaining({ houseNumber: '4B', label: 'OTHER', labelName: 'Family' }) }, { returnDocument: 'after', runValidators: true, upsert: false });
    const fields = model.findOneAndUpdate.mock.calls[0][1].$set;
    expect(fields).not.toHaveProperty('isDefault'); expect(fields).not.toHaveProperty('userId'); expect(fields).not.toHaveProperty('_id');
    expect(model.create).not.toHaveBeenCalled(); expect(model.updateMany).not.toHaveBeenCalled(); expect(model.countDocuments).not.toHaveBeenCalled(); expect(model.findOneAndDelete).not.toHaveBeenCalled();
  });
  it('does not update another customer address', async () => {
    await expect(service.updateAddress('333333333333333333333333', id, dto())).rejects.toThrow(NotFoundException);
  });
  it('returns 404 when the owned record is missing', async () => {
    model.findOneAndUpdate.mockResolvedValue(null);
    await expect(service.updateAddress(owner, id, dto())).rejects.toThrow(NotFoundException);
  });
  it('clears optional values intentionally without creating a replacement', async () => {
    const input = { ...dto(), houseNumber: '', line2: '', landmark: '', label: 'HOME' as const, labelName: 'ignored' };
    const result = await service.updateAddress(owner, id, input);
    expect(result).toMatchObject({ _id: id, houseNumber: '', line2: '', landmark: null, labelName: '' });
  });
  it.each([[181, 0], [0, 91], [NaN, 0], [1], [1, 2, 3]])('rejects invalid coordinates %j before querying', async (...coordinates) => {
    await expect(service.updateAddress(owner, id, { ...dto(), coordinates: coordinates as [number, number] })).rejects.toThrow(BadRequestException);
    expect(model.findOneAndUpdate).not.toHaveBeenCalled();
  });
  it('rejects malformed IDs and blank addresses before querying', async () => {
    await expect(service.updateAddress(owner, 'bad-id', dto())).rejects.toThrow(BadRequestException);
    await expect(service.updateAddress(owner, id, { ...dto(), city: ' ' })).rejects.toThrow(BadRequestException);
    expect(model.findOneAndUpdate).not.toHaveBeenCalled();
  });
});

let app: INestApplication;
beforeAll(async () => {
  // Controller/service only, with in-memory model and test guard. Never initialize AppModule/MongoDB.
  const module = await Test.createTestingModule({ controllers: [CustomersController], providers: [{ provide: CustomersService, useValue: service }] })
    .overrideGuard(JwtAuthGuard).useValue({ canActivate(context: ExecutionContext) {
      const req = context.switchToHttp().getRequest();
      if (!req.headers['x-test-user']) throw new UnauthorizedException();
      req.user = { userId: req.headers['x-test-user'], roles: [req.headers['x-test-role'] || 'CUSTOMER'] };
      return true;
    } }).compile();
  app = module.createNestApplication({ logger: false });
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
  await app.init();
});
afterAll(async () => { await app?.close(); });

describe('PUT /api/v1/customer/addresses/:id', () => {
  const route = `/api/v1/customer/addresses/${id}`;
  it('returns the original ID and new coordinates', async () => {
    const result = await request(app.getHttpServer()).put(route).set('x-test-user', owner).send(dto());
    expect(result.status).toBe(200); expect(result.body._id).toBe(id); expect(result.body.location.coordinates).toEqual([80.66, 16.49]);
  });
  it('requires authentication and the customer role', async () => {
    expect((await request(app.getHttpServer()).put(route).send(dto())).status).toBe(401);
    expect((await request(app.getHttpServer()).put(route).set('x-test-user', owner).set('x-test-role', 'EMPLOYEE').send(dto())).status).toBe(403);
    expect(model.findOneAndUpdate).not.toHaveBeenCalled();
  });
  it('rejects attempts to change ownership, primary flags or IDs', async () => {
    for (const field of ['userId', 'isDefault', '_id']) {
      expect((await request(app.getHttpServer()).put(route).set('x-test-user', owner).send({ ...dto(), [field]: field === 'isDefault' ? false : id })).status).toBe(400);
    }
    expect(model.findOneAndUpdate).not.toHaveBeenCalled();
  });
  it('validates PIN, coordinates and required details', async () => {
    for (const fields of [{ pincode: '123' }, { coordinates: [181, 0] }, { coordinates: [0] }, { line1: '' }, { label: 'INVALID' }]) {
      expect((await request(app.getHttpServer()).put(route).set('x-test-user', owner).send({ ...dto(), ...fields })).status).toBe(400);
    }
    expect(model.findOneAndUpdate).not.toHaveBeenCalled();
  });
  it('cannot update another owner record', async () => {
    expect((await request(app.getHttpServer()).put(route).set('x-test-user', '333333333333333333333333').send(dto())).status).toBe(404);
  });
});
