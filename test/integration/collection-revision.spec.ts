import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { MongoClient, ObjectId } from 'mongodb';
import { assertInvocation, type IntegrationManifest } from './isolation-attestation.js';

const enabled = process.env.RUN_PERSISTED_LIFECYCLE === 'explicit-local-run';

describe.skipIf(!enabled)('Persisted employee collection revisions over HTTP', () => {
  it('reopens an old review, creates and removes lines, saves a new review, and rejects stale confirmation', async () => {
    const runtime = process.env.INTEGRATION_RUNTIME!;
    const manifest = JSON.parse(fs.readFileSync(path.join(runtime, 'integration-manifest.json'), 'utf8')) as IntegrationManifest;
    assertInvocation(process.env, manifest);
    const auth = JSON.parse(fs.readFileSync(path.join(runtime, 'auth.json'), 'utf8'));
    const fixture = JSON.parse(fs.readFileSync(path.join(runtime, 'pickup.json'), 'utf8'));
    const client = new MongoClient(manifest.uri);
    await client.connect();
    const db = client.db();
    const pickupId = fixture.id as string;
    const pickupObjectId = new ObjectId(pickupId);
    const base = `http://127.0.0.1:${manifest.apiPort}/api/v1`;
    const api = async (actor: string, endpoint: string, method = 'GET', body?: unknown) => {
      const response = await fetch(base + endpoint, {
        method,
        headers: { Authorization: `Bearer ${auth.tokens[actor]}`, 'Content-Type': 'application/json' },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      const json = await response.json();
      return { status: response.status, body: json.data ?? json };
    };
    const good = async (actor: string, endpoint: string, method = 'GET', body?: unknown) => {
      const result = await api(actor, endpoint, method, body);
      expect(result.status, JSON.stringify(result.body)).toBeLessThan(300);
      return result.body;
    };
    try {
      const oldLine = 'old-kg-line';
      const oldHash = 'obsolete-customer-review';
      await db.collection('pickups').updateOne({ _id: pickupObjectId }, { $set: {
        status: 'SUMMARY_READY',
        __v: 0,
        assignment: { employeeProfileId: new ObjectId(auth.ids.employee), assignedBy: new ObjectId(manifest.identities.admin),
          assignedAt: new Date(), employeeName: 'Isolated Test Employee', employeeCode: 'QA-EMP-1',
          vehicleNumber: 'TEST-E2E-01', vehicleType: 'AUTO' },
        requestedProducts: [new ObjectId(auth.ids.product)],
        purchaseDraftLines: [{ lineItemId: oldLine, productId: new ObjectId(auth.ids.product),
          createdByEmployeeUserId: auth.ids.employeeUser, idempotencyKey: 'old-line', customerRequested: true,
          createdAt: new Date(), removedAt: null }],
        items: [{ lineItemId: oldLine, productId: new ObjectId(auth.ids.product), productName: 'Copper Wire',
          categoryId: new ObjectId(auth.ids.category), grossWeightGrams: 10000, wastageGrams: 0,
          netWeightGrams: 10000, pricingModel: 'FIXED_PER_KG', unit: 'KG', pieceCount: 0,
          rateId: new ObjectId(), ratePerKgSnapshot: 2500, appliedUnitRatePaise: 2500,
          amount: 25000, purchaseEvidence: [] }],
        totals: { grossWeightGrams: 10000, wastageGrams: 0, netWeightGrams: 10000, totalPieceCount: 0, totalAmount: 25000 },
        confirmation: { summaryHash: oldHash, confirmedAt: null, confirmedBy: null, method: 'IN_APP' },
        summaryVersion: 1,
        collectionSession: { revisionVersion: 1, startedAt: new Date(Date.now() - 3 * 3600_000), expiresAt: new Date(Date.now() - 2 * 3600_000) },
      } });

      const denied = await api('otherEmployeeUser', `/employee/pickups/${pickupId}/purchase-lines`, 'POST',
        { productId: auth.ids.product, idempotencyKey: 'foreign-line' });
      expect(denied.status).toBe(403);

      const first = await good('employeeUser', `/employee/pickups/${pickupId}/purchase-lines/batch`, 'POST', {
        items: [{ productId: auth.ids.product, idempotencyKey: 'new-kg-line' },
          { productId: auth.ids.pieceProduct, idempotencyKey: 'new-piece-line' }],
      });
      const retry = await good('employeeUser', `/employee/pickups/${pickupId}/purchase-lines/batch`, 'POST', {
        items: [{ productId: auth.ids.product, idempotencyKey: 'new-kg-line' },
          { productId: auth.ids.pieceProduct, idempotencyKey: 'new-piece-line' }],
      });
      expect(retry.items.map((item: any) => item.lineItemId)).toEqual(first.items.map((item: any) => item.lineItemId));
      const restoredLines = await good('employeeUser', `/employee/pickups/${pickupId}/purchase-lines`);
      expect(restoredLines.filter((line: any) => !line.removedAt)).toHaveLength(3);
      const kgLine = first.items[0].lineItemId;
      const pieceLine = first.items[1].lineItemId;
      let persisted = await db.collection('pickups').findOne({ _id: pickupObjectId });
      expect(persisted?.status).toBe('IN_PROGRESS');
      expect(persisted?.collectionSession?.revisionVersion).toBe(2);
      expect(persisted?.confirmation?.summaryHash).toBeNull();
      expect(persisted?.reviewSnapshots).toHaveLength(1);
      expect(persisted?.reviewSnapshots?.[0]?.summaryHash).toBe(oldHash);

      const removed = await good('employeeUser', `/employee/pickups/${pickupId}/purchase-lines/${oldLine}`, 'DELETE');
      expect(removed.lineItemId).toBe(oldLine);
      persisted = await db.collection('pickups').findOne({ _id: pickupObjectId });
      expect(persisted?.purchaseDraftLines?.find((line: any) => line.lineItemId === oldLine)?.removedAt).toBeInstanceOf(Date);
      expect(persisted?.purchaseDraftLines?.find((line: any) => line.lineItemId === kgLine)?.removedAt).toBeNull();

      const slots = await good('employeeUser', `/employee/pickups/${pickupId}/purchase-lines/${pieceLine}/pieces`, 'PUT', { pieceCount: 2 });
      expect(slots.pieceIds).toHaveLength(2);
      const evidence = async (lineItemId: string, productId: string, key: string, pieceId?: string, recoverInterrupted = false) => {
        const authorization = await good('employeeUser', `/employee/pickups/${pickupId}/purchase-lines/${lineItemId}/evidence/upload-authorization`, 'POST',
          { productId, idempotencyKey: key, ...(pieceId ? { pieceId } : {}) });
        let activeEvidenceId = authorization.evidenceId as string;
        if (recoverInterrupted) {
          await db.collection('scrap_photo_evidence').updateOne({ evidenceId: activeEvidenceId }, {
            $set: { status: 'FAILED', lastVerificationFailureCode: 'SIMULATED_UPLOAD_RESPONSE_LOST' },
          });
          const recovery = await good('employeeUser', `/employee/pickups/${pickupId}/purchase-lines/${lineItemId}/evidence/${activeEvidenceId}/recovery-authorization`, 'POST', {});
          expect(recovery.evidenceId).not.toBe(activeEvidenceId);
          expect((await db.collection('scrap_photo_evidence').findOne({ evidenceId: recovery.evidenceId }))?.supersedesEvidenceId).toBe(activeEvidenceId);
          activeEvidenceId = recovery.evidenceId;
        }
        const verified = await good('employeeUser', `/employee/pickups/${pickupId}/purchase-lines/${lineItemId}/evidence/${activeEvidenceId}/complete`, 'POST', {});
        expect(verified.status).toBe('VERIFIED');
        const retriedAfterLostResponse = await good('employeeUser', `/employee/pickups/${pickupId}/purchase-lines/${lineItemId}/evidence/${activeEvidenceId}/complete`, 'POST', {});
        expect(retriedAfterLostResponse.evidenceId).toBe(activeEvidenceId);
        expect(retriedAfterLostResponse.status).toBe('VERIFIED');
        return activeEvidenceId;
      };
      const kgEvidence = await evidence(kgLine, auth.ids.product, 'new-kg-photo', undefined, true);
      let pieceEvidence1 = await evidence(pieceLine, auth.ids.pieceProduct, 'piece-photo-1', slots.pieceIds[0]);
      let pieceEvidence2 = await evidence(pieceLine, auth.ids.pieceProduct, 'piece-photo-2', slots.pieceIds[1]);
      await good('employeeUser', `/employee/pickups/${pickupId}/items`, 'POST', { items: [
        { lineItemId: kgLine, productId: auth.ids.product, grossWeightGrams: 8000, wastageGrams: 0, evidenceIds: [kgEvidence] },
        { lineItemId: pieceLine, productId: auth.ids.pieceProduct, pieceCount: 2, evidenceIds: [pieceEvidence1, pieceEvidence2] },
      ] });
      persisted = await db.collection('pickups').findOne({ _id: pickupObjectId });
      expect(persisted?.status).toBe('SUMMARY_READY');
      expect(persisted?.items).toHaveLength(2);
      expect(persisted?.items?.find((item: any) => item.lineItemId === kgLine)?.grossWeightGrams).toBe(8000);
      expect(persisted?.items?.find((item: any) => item.lineItemId === pieceLine)?.pieceCount).toBe(2);
      expect(persisted?.items?.find((item: any) => item.lineItemId === pieceLine)?.pieceIds).toEqual(slots.pieceIds);
      expect(persisted?.items?.find((item: any) => item.lineItemId === pieceLine)?.purchaseEvidence.map((photo: any) => photo.pieceId)).toEqual(slots.pieceIds);
      expect(persisted?.totals?.totalPieceCount).toBe(2);
      expect(persisted?.confirmation?.summaryHash).not.toBe(oldHash);

      await db.collection('pickups').updateOne({ _id: pickupObjectId }, { $set: { 'collectionSession.expiresAt': new Date(Date.now() - 8 * 3600_000) } });
      await good('employeeUser', `/employee/pickups/${pickupId}/reopen-for-editing`, 'POST', {});
      persisted = await db.collection('pickups').findOne({ _id: pickupObjectId });
      expect(persisted?.status).toBe('IN_PROGRESS');
      expect(persisted?.reviewSnapshots).toHaveLength(2);
      const replacement = await good('employeeUser', `/employee/pickups/${pickupId}/purchase-lines/${pieceLine}/evidence/upload-authorization`, 'POST',
        { productId: auth.ids.pieceProduct, idempotencyKey: 'replace-piece-photo-1', replacesEvidenceId: pieceEvidence1, pieceId: slots.pieceIds[0] });
      expect((await db.collection('scrap_photo_evidence').findOne({ evidenceId: pieceEvidence1 }))?.status).toBe('FINALIZED');
      const replacementVerified = await good('employeeUser', `/employee/pickups/${pickupId}/purchase-lines/${pieceLine}/evidence/${replacement.evidenceId}/complete`, 'POST', {});
      expect(replacementVerified.status).toBe('VERIFIED');
      const priorPhoto = await db.collection('scrap_photo_evidence').findOne({ evidenceId: pieceEvidence1 });
      expect(priorPhoto?.status).toBe('REMOVED');
      expect(priorPhoto?.cleanupStatus).toBe('COMPLETE');
      expect(priorPhoto?.cloudinaryAssetId).toBeTruthy();
      pieceEvidence1 = replacement.evidenceId;
      await good('employeeUser', `/employee/pickups/${pickupId}/purchase-lines/${pieceLine}/evidence/${pieceEvidence2}/remove`, 'POST', {});
      expect((await db.collection('scrap_photo_evidence').findOne({ evidenceId: pieceEvidence2 }))?.status).toBe('REMOVED');
      pieceEvidence2 = await evidence(pieceLine, auth.ids.pieceProduct, 'piece-photo-after-removal', slots.pieceIds[1]);
      const stale = await api('customer', `/customer/pickups/${pickupId}/approve`, 'POST', { summaryHash: oldHash });
      expect(stale.status).toBeGreaterThanOrEqual(400);
      let extra = await good('employeeUser', `/employee/pickups/${pickupId}/purchase-lines`, 'POST',
        { productId: auth.ids.product, idempotencyKey: 'third-edit-entry' });
      expect(extra.lineItemId).not.toBe(kgLine);
      expect((await db.collection('pickups').findOne({ _id: pickupObjectId }))?.purchaseDraftLines?.filter((line: any) => !line.removedAt)).toHaveLength(3);
      const extraLines: Array<{ lineItemId: string; evidenceId: string }> = [];
      let latestMeasurementItems: unknown[] = [];
      for (let cycle = 0; cycle < 3; cycle++) {
        const extraEvidence = await evidence(extra.lineItemId, auth.ids.product, `repeat-photo-${cycle}`);
        extraLines.push({ lineItemId: extra.lineItemId, evidenceId: extraEvidence });
        latestMeasurementItems = [
          { lineItemId: kgLine, productId: auth.ids.product, grossWeightGrams: 8000 + cycle * 1000, wastageGrams: 0, evidenceIds: [kgEvidence] },
          { lineItemId: pieceLine, productId: auth.ids.pieceProduct, pieceCount: 2, evidenceIds: [pieceEvidence1, pieceEvidence2] },
          ...extraLines.map((line) => ({ lineItemId: line.lineItemId, productId: auth.ids.product,
            grossWeightGrams: 1000, wastageGrams: 0, evidenceIds: [line.evidenceId] })),
        ];
        await good('employeeUser', `/employee/pickups/${pickupId}/items`, 'POST', { items: latestMeasurementItems });
        persisted = await db.collection('pickups').findOne({ _id: pickupObjectId });
        expect(persisted?.status).toBe('SUMMARY_READY');
        expect(persisted?.items).toHaveLength(3 + cycle);
        expect(persisted?.items?.find((item: any) => item.lineItemId === kgLine)?.grossWeightGrams).toBe(8000 + cycle * 1000);
        expect(persisted?.items?.find((item: any) => item.lineItemId === pieceLine)?.pieceCount).toBe(2);
        if (cycle < 2) {
          await db.collection('pickups').updateOne({ _id: pickupObjectId }, { $set: {
            'collectionSession.expiresAt': new Date(Date.now() - (cycle === 0 ? 24 * 3600_000 : 7 * 86400_000)),
          } });
          await good('employeeUser', `/employee/pickups/${pickupId}/reopen-for-editing`, 'POST', {});
          extra = await good('employeeUser', `/employee/pickups/${pickupId}/purchase-lines`, 'POST',
            { productId: auth.ids.product, idempotencyKey: `repeat-line-${cycle}` });
          expect(extraLines.every((line) => line.lineItemId !== extra.lineItemId)).toBe(true);
        }
      }
      const latestHash = persisted?.confirmation?.summaryHash;
      expect(latestHash).toBeTruthy();
      const [approvalRace, editRace] = await Promise.all([
        api('customer', `/customer/pickups/${pickupId}/approve`, 'POST', { summaryHash: latestHash }),
        api('employeeUser', `/employee/pickups/${pickupId}/reopen-for-editing`, 'POST', {}),
      ]);
      expect(approvalRace.status < 300 && editRace.status < 300).toBe(false);
      persisted = await db.collection('pickups').findOne({ _id: pickupObjectId });
      if (persisted?.status === 'IN_PROGRESS') {
        expect(approvalRace.status).toBeGreaterThanOrEqual(400);
        expect(persisted?.confirmation?.summaryHash).toBeNull();
        await good('employeeUser', `/employee/pickups/${pickupId}/items`, 'POST', { items: latestMeasurementItems });
        persisted = await db.collection('pickups').findOne({ _id: pickupObjectId });
        await good('customer', `/customer/pickups/${pickupId}/approve`, 'POST', { summaryHash: persisted?.confirmation?.summaryHash });
      } else {
        expect(persisted?.status).toBe('CUSTOMER_CONFIRMED');
        expect(editRace.status).toBeGreaterThanOrEqual(400);
      }
      expect((await db.collection('pickups').findOne({ _id: pickupObjectId }))?.status).toBe('CUSTOMER_CONFIRMED');
      const afterConfirmation = await api('employeeUser', `/employee/pickups/${pickupId}/purchase-lines`, 'POST',
        { productId: auth.ids.product, idempotencyKey: 'must-fail-after-confirmation' });
      expect(afterConfirmation.status).toBeGreaterThanOrEqual(400);
    } finally {
      await client.close();
    }
  }, 120_000);
});
