import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import { MongoClient, ObjectId } from 'mongodb';

const require = createRequire(import.meta.url);
const { loadE2eEnv, assertE2eIsolation } = require('./e2e-safety.cjs');
loadE2eEnv();
const { database, uri } = assertE2eIsolation(process.env);
if (database !== 'aslikaata_e2e') throw new Error('This inspection requires the dedicated isolated E2E database.');
const client = new MongoClient(uri);
await client.connect();
try {
  const db = client.db(database);
  const pickup = await db.collection('pickups').findOne({ _id: new ObjectId('000000000000000000000701') });
  if (!pickup) throw new Error('Isolated collection fixture was not found.');
  const activeLines = (pickup.purchaseDraftLines || []).filter(line => !line.removedAt);
  const removedLines = (pickup.purchaseDraftLines || []).filter(line => line.removedAt);
  const evidence = await db.collection('scrap_photo_evidence').find({ pickupId: pickup._id }).toArray();
  const result = {
    pickupId: String(pickup._id), status: pickup.status,
    revisionVersion: pickup.collectionSession?.revisionVersion,
    summaryVersion: pickup.summaryVersion, reviewSnapshotCount: pickup.reviewSnapshots?.length || 0,
    totalAmountPaise: pickup.totals?.totalAmount, totalWeightGrams: pickup.totals?.netWeightGrams,
    totalPieces: pickup.totals?.totalPieceCount,
    activeLines: activeLines.map(line => ({ lineItemId: line.lineItemId, productId: String(line.productId) })),
    removedLines: removedLines.map(line => ({ lineItemId: line.lineItemId, productId: String(line.productId) })),
    items: (pickup.items || []).map(item => ({ lineItemId: item.lineItemId, productId: String(item.productId),
      unit: item.unit, appliedRatePaise: item.appliedUnitRatePaise, weightGrams: item.netWeightGrams,
      pieceCount: item.pieceCount, amountPaise: item.amount, evidenceIds: (item.purchaseEvidence || []).map(photo => photo.evidenceId),
      pieceEvidence: (item.purchaseEvidence || []).map(photo => ({ evidenceId: photo.evidenceId, pieceId: photo.pieceId || null })),
      pieceIds: item.pieceIds || null })),
    evidence: evidence.map(photo => ({ evidenceId: photo.evidenceId, lineItemId: photo.lineItemId, status: photo.status,
      removedAt: photo.removedAtServer || null, pieceId: photo.pieceId || null })),
    confirmationHashPresent: Boolean(pickup.confirmation?.summaryHash),
    confirmedAt: pickup.confirmation?.confirmedAt || null,
  };
  if (process.argv.includes('--assert-accepted')) {
    assert.equal(result.status, 'SUMMARY_READY');
    assert.equal(result.totalAmountPaise, 348400);
    assert.equal(result.totalWeightGrams, 7000);
    assert.equal(result.totalPieces, 4);
    assert.equal(result.items.length, 5);
    for (const item of result.items.filter(row => row.unit === 'PIECE')) {
      assert.equal(item.pieceIds?.length, item.pieceCount, `${item.lineItemId}: slot count`);
      assert.equal(new Set(item.pieceIds).size, item.pieceCount, `${item.lineItemId}: unique piece IDs`);
      assert.equal(item.pieceEvidence.length, item.pieceCount, `${item.lineItemId}: photo count`);
      assert.deepEqual(new Set(item.pieceEvidence.map(photo => photo.pieceId)), new Set(item.pieceIds), `${item.lineItemId}: slot association`);
      for (const photo of item.pieceEvidence) {
        assert.ok(evidence.some(row => row.evidenceId === photo.evidenceId && row.pieceId === photo.pieceId && row.status === 'FINALIZED'));
      }
    }
    const refrigerator = result.items.find(item => item.lineItemId === 'e2e-fridge-line');
    assert.equal(refrigerator?.pieceIds?.[0], 'd38616d1-628b-4ad4-9850-b4c7d342e001');
    assert.ok(evidence.some(photo => photo.lineItemId === 'e2e-fridge-line' && photo.status === 'REMOVED' &&
      photo.pieceId && !refrigerator.pieceIds.includes(photo.pieceId)), 'decreased piece photo must be removed from active slots');
  }
  console.log(JSON.stringify(result, null, 2));
} finally { await client.close(); }
