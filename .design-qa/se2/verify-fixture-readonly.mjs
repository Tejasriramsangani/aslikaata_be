import { config } from 'dotenv';
import { MongoClient, ObjectId } from 'mongodb';
config({ path: '.env', quiet: true });
const uri = process.env.MONGODB_URI;
if (process.env.NODE_ENV !== 'development' || !uri || new URL(uri).pathname !== '/aslikaata_staging') throw new Error('Staging development database required.');
const client = new MongoClient(uri, { serverSelectionTimeoutMS: 8000 });
try {
  await client.connect();
  const db = client.db('aslikaata_staging');
  const pickup = await db.collection('pickups').findOne({ pickupCode: 'AK-SE2-20261128' },
    { projection: { status: 1, divisionId: 1, assignment: 1, purchaseDraftLines: 1, items: 1, totals: 1, preparation: 1 } });
  if (!pickup || !String(pickup.preparation?.remarks || '').includes('SE-2 SYNTHETIC')) throw new Error('SE-2 synthetic fixture missing or not marked.');
  const names = (await db.listCollections({}, { nameOnly: true }).toArray()).map((entry) => entry.name)
    .filter((name) => /settlement|invoice|receipt|journal|evidence/i.test(name));
  const financial = {};
  for (const name of names) {
    financial[name] = await db.collection(name).countDocuments({ $or: [
      { pickupId: pickup._id }, { pickupId: String(pickup._id) },
      { 'sourceDocument.id': String(pickup._id) }, { sourceId: String(pickup._id) },
    ] });
  }
  const evidence = await db.collection('scrap_photo_evidence').find({ pickupId: pickup._id },
    { projection: { evidenceId: 1, lineItemId: 1, productId: 1, employeeId: 1, mediaSource: 1,
      status: 1, cloudinaryAssetId: 1, cloudinaryProviderAssetId: 1, uploadedAtServer: 1, verifiedAtServer: 1, finalizedAtServer: 1 } }).toArray();
  console.log(JSON.stringify({ pickupId: String(pickup._id), code: 'AK-SE2-20261128', status: pickup.status,
    canonicalLocation: String(pickup.divisionId), assignedEmployee: String(pickup.assignment?.employeeProfileId),
    draftLineCount: pickup.purchaseDraftLines?.length || 0,
    draftLines: (pickup.purchaseDraftLines || []).map((line) => ({ lineItemId: line.lineItemId, productId: String(line.productId), removed: Boolean(line.removedAt) })),
    finalizedItemCount: pickup.items?.length || 0,
    finalizedItems: (pickup.items || []).map((item) => ({ lineItemId: item.lineItemId, productId: String(item.productId),
      unit: item.unit, netWeightGrams: item.netWeightGrams, appliedUnitRatePaise: item.appliedUnitRatePaise,
      amountPaise: item.amount, evidenceIds: (item.purchaseEvidence || []).map((entry) => entry.evidenceId) })),
    totals: pickup.totals && { netWeightGrams: pickup.totals.netWeightGrams, totalAmountPaise: pickup.totals.totalAmount },
    evidence: evidence.map((item) => ({ evidenceId: item.evidenceId, lineItemId: item.lineItemId, productId: String(item.productId),
      employeeId: String(item.employeeId), mediaSource: item.mediaSource, status: item.status,
      cloudinaryAssetRecorded: Boolean(item.cloudinaryAssetId && item.cloudinaryProviderAssetId),
      uploadedAtServer: item.uploadedAtServer, verifiedAtServer: item.verifiedAtServer, finalizedAtServer: item.finalizedAtServer })),
    relatedRecordCounts: financial }));
} finally { await client.close(); }
