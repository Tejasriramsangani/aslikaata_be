import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { MongoClient, ObjectId } from 'mongodb';
import { CryptoUtil } from '../../src/common/utils/crypto.util.js';
import { assertInvocation, type IntegrationManifest } from './isolation-attestation.js';

const enabled = process.env.RUN_PERSISTED_LIFECYCLE === 'explicit-local-run';
describe.skipIf(!enabled)('Persisted completion atomicity over application APIs', () => {
  it('rolls back settlement, invoice, OTP use and completion on a receipt uniqueness conflict, then retries once', async () => {
    const runtime = process.env.INTEGRATION_RUNTIME!;
    if (!runtime || !path.isAbsolute(runtime)) throw new Error('Absolute INTEGRATION_RUNTIME required');
    const manifest = JSON.parse(fs.readFileSync(path.join(runtime, 'integration-manifest.json'), 'utf8')) as IntegrationManifest;
    assertInvocation(process.env, manifest);
    const auth = JSON.parse(fs.readFileSync(path.join(runtime, 'auth.json'), 'utf8'));
    const fixture = JSON.parse(fs.readFileSync(path.join(runtime, 'pickup.json'), 'utf8'));
    const client = new MongoClient(manifest.uri);
    await client.connect();
    const db = client.db();
    const pickupId = fixture.id;
    const pickupObjectId = new ObjectId(pickupId);
    const base = `http://127.0.0.1:${manifest.apiPort}/api/v1`;
    const api = async (actor: string, endpoint: string, method = 'GET', body?: unknown) => {
      const response = await fetch(base + endpoint, { method, headers: { Authorization: `Bearer ${auth.tokens[actor]}`, 'Content-Type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
      const json = await response.json();
      return { status: response.status, body: json.data ?? json };
    };
    const good = async (actor: string, endpoint: string, method = 'GET', body?: unknown) => {
      const result = await api(actor, endpoint, method, body);
      expect(result.status, JSON.stringify(result.body)).toBeLessThan(300);
      return result.body;
    };
    try {
      const before = await db.collection('pickups').findOne({ _id: pickupObjectId });
      expect(before?.status).toBe('SCHEDULED');
      await good('admin', `/admin/pickups/${pickupId}/assign`, 'POST', { employeeProfileId: auth.ids.employee, vehicleType: auth.ids.vehicleType, vehicleNumber: auth.ids.vehicleNumber });
      await good('employeeUser', `/employee/pickups/${pickupId}/on-the-way`, 'POST', {});
      await good('employeeUser', `/employee/pickups/${pickupId}/arrived`, 'POST', {});
      const qr = await good('customer', `/customer/pickups/${pickupId}/qr`);
      await good('employeeUser', `/employee/pickups/${pickupId}/verify-qr`, 'POST', { qrToken: qr.qrToken });
      await good('employeeUser', `/employee/pickups/${pickupId}/start`, 'POST', {});
      const batch = await good('employeeUser', `/employee/pickups/${pickupId}/purchase-lines/batch`, 'POST', {
        items: [{ productId: auth.ids.product, idempotencyKey: `atomic-line-${pickupId}` }],
      });
      const lineItemId = batch.items[0].lineItemId;
      const authz = await good('employeeUser', `/employee/pickups/${pickupId}/purchase-lines/${lineItemId}/evidence/upload-authorization`, 'POST', {
        productId: auth.ids.product,
        idempotencyKey: `ev-key-${lineItemId}`,
      });
      const evidenceId = authz.evidenceId;
      await good('employeeUser', `/employee/pickups/${pickupId}/purchase-lines/${lineItemId}/evidence/${evidenceId}/complete`, 'POST', {});
      await good('employeeUser', `/employee/pickups/${pickupId}/items`, 'POST', { items: [{ lineItemId, productId: auth.ids.product, grossWeightGrams: 10000, wastageGrams: 500, wastageReason: 'Atomicity QA deduction', evidenceIds: [evidenceId] }] });
      const record = await db.collection('pickups').findOne({ _id: pickupObjectId });
      expect(record?.status).toBe('SUMMARY_READY');
      expect(record?.totals.totalAmount).toBe(23750);
      const summary = await good('customer', `/customer/pickups/${pickupId}/summary`);
      await good('customer', `/customer/pickups/${pickupId}/approve`, 'POST', { summaryHash: summary.summaryHash || summary.confirmation?.summaryHash || record.confirmation.summaryHash });
      const closing = await good('customer', `/customer/pickups/${pickupId}/closing-code`, 'POST', { customerAcknowledged: true });
      const closingCode = closing.code;

      // A deliberately conflicting receipt row makes the real completion transaction fail
      // at its final unique index write, after settlement/invoice creation has been attempted.
      const conflictId = new ObjectId();
      await db.collection('operations_pickup_receipts').insertOne({
        _id: conflictId, pickupId: pickupObjectId, idempotencyKey: `atomic-conflict:${pickupId}`,
        pickupCode: fixture.code, divisionId: new ObjectId(auth.ids.division), invoiceId: new ObjectId(), settlementId: new ObjectId(),
        lines: [], totalAcquisitionValuePaise: 0, status: 'AWAITING_YARD_RECEIPT', recordedBy: new ObjectId(auth.ids.employeeUser),
      });
      const failed = await api('employeeUser', `/employee/pickups/${pickupId}/verify-closing-otp`, 'POST', { code: closingCode, paymentType: 'CASH' });
      expect(failed.status).toBeGreaterThanOrEqual(400);
      let afterFailure = await db.collection('pickups').findOne({ _id: pickupObjectId });
      expect(afterFailure?.status).toBe('CUSTOMER_CONFIRMED');
      expect(await db.collection('settlements').countDocuments({ pickupId: pickupObjectId })).toBe(0);
      expect(await db.collection('invoices').countDocuments({ pickupId: pickupObjectId })).toBe(0);
      const challenge = await db.collection('otpchallenges').findOne({ pickupId: pickupObjectId, purpose: 'PICKUP_COMPLETION' }, { sort: { createdAt: -1 } });
      expect(challenge?.consumedAt ?? null).toBeNull();
      expect(await db.collection('operations_pickup_receipts').countDocuments({ pickupId: pickupObjectId })).toBe(1);
      await db.collection('operations_pickup_receipts').deleteOne({ _id: conflictId, pickupId: pickupObjectId });

      const retry = await good('employeeUser', `/employee/pickups/${pickupId}/verify-closing-otp`, 'POST', { code: closingCode, paymentType: 'CASH' });
      expect(retry.pickup.status).toBe('COMPLETED');
      const duplicateAttempts = await Promise.all([1, 2].map(() => api('employeeUser', `/employee/pickups/${pickupId}/verify-closing-otp`, 'POST', { code: closingCode, paymentType: 'CASH' })));
      expect(duplicateAttempts.every((attempt) => attempt.status < 300 || attempt.status >= 400)).toBe(true);
      afterFailure = await db.collection('pickups').findOne({ _id: pickupObjectId });
      const settlement = await db.collection('settlements').findOne({ pickupId: pickupObjectId });
      const invoice = await db.collection('invoices').findOne({ pickupId: pickupObjectId });
      const receipt = await db.collection('operations_pickup_receipts').findOne({ pickupId: pickupObjectId });
      expect(afterFailure?.status).toBe('COMPLETED');
      expect(settlement?.amount).toBe(23750);
      expect(invoice?.totalAmount).toBe(23750);
      expect(String(invoice?.settlementDetails?.settlementId)).toBe(String(settlement?._id));
      expect(receipt?.totalAcquisitionValuePaise).toBe(23750);
      expect(await db.collection('settlements').countDocuments({ pickupId: pickupObjectId })).toBe(1);
      expect(await db.collection('invoices').countDocuments({ pickupId: pickupObjectId })).toBe(1);
      expect(await db.collection('operations_pickup_receipts').countDocuments({ pickupId: pickupObjectId })).toBe(1);
      expect(await db.collection('pickupevents').countDocuments({ pickupId: pickupObjectId, toStatus: 'COMPLETED' })).toBe(1);
    } finally {
      await client.close();
    }
  }, 120_000);
});
