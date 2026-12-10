import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { MongoClient, ObjectId } from 'mongodb';
import { assertInvocation, type IntegrationManifest } from './isolation-attestation.js';

const enabled = process.env.RUN_PERSISTED_LIFECYCLE === 'explicit-local-run';

describe.skipIf(!enabled)('PROD-07 connected booking acceptance', () => {
  it('creates Cash and UPI pickups, rejects new Donation, and preserves an active legacy Donation pickup', async () => {
    const runtime = process.env.INTEGRATION_RUNTIME!;
    if (!runtime || !path.isAbsolute(runtime)) throw new Error('Absolute isolated runtime required');
    const manifest = JSON.parse(fs.readFileSync(path.join(runtime, 'integration-manifest.json'), 'utf8')) as IntegrationManifest;
    assertInvocation(process.env, manifest);
    const auth = JSON.parse(fs.readFileSync(path.join(runtime, 'auth.json'), 'utf8'));
    const ids = auth.ids;
    const base = `http://127.0.0.1:${manifest.apiPort}/api/v1`;
    const client = new MongoClient(manifest.uri);
    await client.connect();
    const db = client.db();
    expect(db.databaseName).toBe(manifest.database);
    const date = new Date(Date.now() + 3 * 86400_000 + 5.5 * 3600_000).toISOString().slice(0, 10);
    const request = {
      addressId: ids.address, pickupSize: 'SMALL', scheduledDate: date, timeSlotId: ids.slot,
      estimatedWeightRangeId: ids.weightRange, estimatedWeightRangeRevision: 1,
      categoryIds: [ids.category], settlementPreference: 'CASH',
    };
    const api = async (actor: 'customer' | 'dispatcher' | 'employeeUser', endpoint: string, method = 'GET', body?: unknown) => {
      const response = await fetch(base + endpoint, {
        method,
        headers: { Authorization: `Bearer ${auth.tokens[actor]}`, 'Content-Type': 'application/json', 'Idempotency-Key': randomUUID() },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      return { status: response.status, body: await response.json() };
    };
    try {
      const legacyId = new ObjectId(ids.historicalDonation);
      const legacyBefore = await db.collection('pickups').findOne({ _id: legacyId });
      expect(legacyBefore).toMatchObject({ status: 'SCHEDULED', settlementPreference: 'DONATE' });
      const before = await db.collection('pickups').countDocuments();

      const cash = await api('customer', '/customer/pickups/request', 'POST', request);
      expect(cash.status, JSON.stringify(cash.body)).toBe(201);
      expect(cash.body.data.settlementPreference).toBe('CASH');
      const cashSaved = await db.collection('pickups').findOne({ _id: new ObjectId(cash.body.data._id) });
      expect(cashSaved).toMatchObject({ settlementPreference: 'CASH', customerId: new ObjectId(manifest.identities.customer) });

      const invalidUpi = await api('customer', '/customer/pickups/request', 'POST', { ...request, settlementPreference: 'UPI', upiId: 'invalid-upi' });
      expect(invalidUpi.status).toBe(400);
      const missingUpi = await api('customer', '/customer/pickups/request', 'POST', { ...request, settlementPreference: 'UPI' });
      expect(missingUpi.status).toBe(400);
      const upi = await api('customer', '/customer/pickups/request', 'POST', { ...request, settlementPreference: 'UPI', upiId: 'customer@upi' });
      expect(upi.status, JSON.stringify(upi.body)).toBe(201);
      expect(upi.body.data.settlementPreference).toBe('UPI');
      const upiSaved = await db.collection('pickups').findOne({ _id: new ObjectId(upi.body.data._id) });
      expect(upiSaved).toMatchObject({ settlementPreference: 'UPI', customerUpiId: 'customer@upi' });

      const pieceOnlyRequest = {
        addressId: ids.address, pickupSize: 'SMALL', scheduledDate: date, timeSlotId: ids.slot,
        selectedScrapTypes: [`test-piece-${ids.pieceProduct.slice(-8)}`], estimatedPieceCount: 4,
        settlementPreference: 'CASH',
      };
      const pieceOnly = await api('customer', '/customer/pickups/request', 'POST', pieceOnlyRequest);
      expect(pieceOnly.status, JSON.stringify(pieceOnly.body)).toBe(201);
      const pieceOnlySaved = await db.collection('pickups').findOne({ _id: new ObjectId(pieceOnly.body.data._id) });
      expect(pieceOnlySaved).toMatchObject({ estimatedPieceCount: 4, estimatedWeightRangeId: null, settlementPreference: 'CASH' });
      expect(pieceOnlySaved?.selectedScrapTypeSnapshots?.[0]?.mappedProductIds).toContain(ids.pieceProduct);
      const fractionalPieceEstimate = await api('customer', '/customer/pickups/request', 'POST', { ...pieceOnlyRequest, estimatedPieceCount: 1.5 });
      expect(fractionalPieceEstimate.status).toBe(400);
      const weightlessKgRequest = await api('customer', '/customer/pickups/request', 'POST', {
        ...pieceOnlyRequest, selectedScrapTypes: [], categoryIds: [ids.category], estimatedPieceCount: undefined,
      });
      expect(weightlessKgRequest.status).toBe(400);

      const assigned = await api('dispatcher', `/admin/pickups/${upi.body.data._id}/assign`, 'POST', {
        employeeProfileId: ids.employee, vehicleType: ids.vehicleType, vehicleNumber: ids.vehicleNumber,
      });
      expect(assigned.status, JSON.stringify(assigned.body)).toBe(201);
      const adminRead = await api('dispatcher', `/pickups/${upi.body.data._id}`);
      expect(adminRead.status, JSON.stringify(adminRead.body)).toBe(200);
      expect(adminRead.body.data).toMatchObject({ settlementPreference: 'UPI', customerUpiId: 'customer@upi' });
      const employeeRead = await api('employeeUser', `/pickups/${upi.body.data._id}`);
      expect(employeeRead.status, JSON.stringify(employeeRead.body)).toBe(200);
      expect(employeeRead.body.data).toMatchObject({ settlementPreference: 'UPI', customerUpiId: 'customer@upi' });

      const upiUpdate = await api('customer', `/customer/pickups/${upi.body.data._id}/payment-method`, 'PATCH', { settlementPreference: 'UPI', upiId: 'updated@upi' });
      expect(upiUpdate.status, JSON.stringify(upiUpdate.body)).toBe(200);
      expect(upiUpdate.body.data).toMatchObject({ settlementPreference: 'UPI', customerUpiId: 'updated@upi' });
      expect(await db.collection('pickups').findOne({ _id: new ObjectId(upi.body.data._id) })).toMatchObject({ settlementPreference: 'UPI', customerUpiId: 'updated@upi' });
      expect((await api('dispatcher', `/pickups/${upi.body.data._id}`)).body.data.customerUpiId).toBe('updated@upi');
      expect((await api('employeeUser', `/pickups/${upi.body.data._id}`)).body.data.customerUpiId).toBe('updated@upi');

      const cashUpdate = await api('customer', `/customer/pickups/${upi.body.data._id}/payment-method`, 'PATCH', { settlementPreference: 'CASH' });
      expect(cashUpdate.status, JSON.stringify(cashUpdate.body)).toBe(200);
      expect(cashUpdate.body.data).toMatchObject({ settlementPreference: 'CASH', customerUpiId: null });
      expect(await db.collection('pickups').findOne({ _id: new ObjectId(upi.body.data._id) })).toMatchObject({ settlementPreference: 'CASH', customerUpiId: null });
      expect((await api('dispatcher', `/pickups/${upi.body.data._id}`)).body.data.customerUpiId).toBeNull();
      expect((await api('employeeUser', `/pickups/${upi.body.data._id}`)).body.data.customerUpiId).toBeNull();
      const paymentEvents = await db.collection('outboxevents').find({ eventType: 'pickup.payment_details_changed', 'payload.pickupId': upi.body.data._id }).toArray();
      expect(paymentEvents).toHaveLength(2);
      expect(paymentEvents.every((event) => !('customerUpiId' in event.payload) && !('upiId' in event.payload))).toBe(true);

      const unauthorizedEmployeeRead = await api('employeeUser', `/pickups/${ids.historicalDonation}`);
      expect(unauthorizedEmployeeRead.status).toBe(403);
      await db.collection('pickups').updateOne({ _id: new ObjectId(cash.body.data._id) }, { $set: { status: 'SETTLED' } });
      const lockedPaymentUpdate = await api('customer', `/customer/pickups/${cash.body.data._id}/payment-method`, 'PATCH', { settlementPreference: 'UPI', upiId: 'late@upi' });
      expect(lockedPaymentUpdate.status).toBe(400);

      const customerDonation = await api('customer', '/customer/pickups/request', 'POST', { ...request, settlementPreference: 'DONATE' });
      expect(customerDonation.status).toBe(400);
      const adminDonation = await api('dispatcher', '/admin/pickups/request', 'POST', { ...request, customerId: manifest.identities.customer, settlementPreference: 'DONATE' });
      expect(adminDonation.status).toBe(400);
      const defaultDonation = await api('customer', '/customer/payment-preference', 'PUT', { method: 'DONATE' });
      expect(defaultDonation.status).toBe(400);
      const changeDonation = await api('customer', `/customer/pickups/${cash.body.data._id}/payment-method`, 'PATCH', { settlementPreference: 'DONATE' });
      expect(changeDonation.status).toBe(400);
      expect(await db.collection('pickups').countDocuments()).toBe(before + 3);

      const legacyAfter = await db.collection('pickups').findOne({ _id: legacyId });
      expect(legacyAfter).toEqual(legacyBefore);
      const legacyRead = await api('customer', `/pickups/${ids.historicalDonation}`);
      expect(legacyRead.status, JSON.stringify(legacyRead.body)).toBe(200);
      expect(legacyRead.body.data).toMatchObject({ status: 'SCHEDULED', settlementPreference: 'DONATE' });
      console.log(JSON.stringify({ prod19: 'connected-pass', prod20PieceBooking: 'connected-pass', cashId: cash.body.data._id, upiId: upi.body.data._id, pieceOnlyId: pieceOnly.body.data._id, legacyId: ids.historicalDonation, authorizedReads: ['admin', 'assigned employee'], paymentUpdates: ['UPI changed and synchronized', 'Cash cleared UPI'], rejected: ['unauthorized employee read', 'payment change after settlement', 'fractional piece estimate', 'weightless KG request'], sanitizedPaymentEvents: paymentEvents.length }));
    } finally {
      await client.close();
    }
  }, 120000);
});
