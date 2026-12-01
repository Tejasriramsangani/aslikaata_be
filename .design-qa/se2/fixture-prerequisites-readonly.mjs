import { config } from 'dotenv';
import { MongoClient, ObjectId } from 'mongodb';
import { resolve } from 'node:path';

config({ path: resolve(process.cwd(), '.env'), quiet: true });
const uri = process.env.MONGODB_URI;
if (!uri || new URL(uri).pathname.replace(/^\//, '') !== 'aslikaata_staging') throw new Error('Refusing non-staging database.');
const client = new MongoClient(uri, { serverSelectionTimeoutMS: 8000, retryWrites: false });
try {
  await client.connect();
  const db = client.db('aslikaata_staging');
  const location = await db.collection('divisions').findOne({ _id: new ObjectId('6ae824d969e3b6cee0aada1d') },
    { projection: { name: 1, isActive: 1 } });
  const employee = await db.collection('employeeprofiles').findOne({ employeeCode: 'EMP-5CN4VY' },
    { projection: { _id: 1, divisionId: 1, status: 1, onDuty: 1, fullName: 1 } });
  const reference = await db.collection('pickups').findOne({ pickupCode: 'AK-CUBGS59A' },
    { projection: { timeSlotId: 1, timeSlotSnapshot: 1, estimatedWeightRangeId: 1,
      estimatedWeightSnapshot: 1, divisionId: 1 } });
  const syntheticUserExists = await db.collection('users').countDocuments({ mobile: '0000000000' });
  console.log(JSON.stringify({ location: location && { id: String(location._id), name: location.name, active: location.isActive },
    employee: employee && { profileId: String(employee._id), divisionId: String(employee.divisionId || ''),
      status: employee.status, onDuty: employee.onDuty },
    referenceConfig: reference && { timeSlotId: String(reference.timeSlotId), timeSlotSnapshot: reference.timeSlotSnapshot,
      weightRangeId: String(reference.estimatedWeightRangeId), weightRangeSnapshot: reference.estimatedWeightSnapshot },
    syntheticUserExists: Boolean(syntheticUserExists) }));
} finally { await client.close(); }
