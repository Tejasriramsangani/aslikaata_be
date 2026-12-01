import { config } from 'dotenv';
import { MongoClient } from 'mongodb';
import { resolve } from 'node:path';

config({ path: resolve(process.cwd(), '.env'), quiet: true });
const uri = process.env.MONGODB_URI;
if (!uri || new URL(uri).pathname.replace(/^\//, '') !== 'aslikaata_staging') {
  throw new Error('Refusing non-staging database.');
}
const client = new MongoClient(uri, { serverSelectionTimeoutMS: 8000, retryWrites: false });
try {
  await client.connect();
  const db = client.db('aslikaata_staging');
  const customers = await db.collection('customerprofiles').find(
    { fullName: /\b(test|qa|synthetic|demo)\b/i }, { projection: { _id: 1, userId: 1, fullName: 1 }, limit: 20 },
  ).toArray();
  const pickups = await db.collection('pickups').find(
    { $or: [{ pickupCode: /TEST|QA|SE2/i }, { 'preparation.remarks': /TEST|QA|SE-2|SYNTHETIC/i }] },
    { projection: { _id: 1, pickupCode: 1, status: 1, customerId: 1, 'assignment.employeeProfileId': 1 }, limit: 30 },
  ).toArray();
  const employee = await db.collection('employeeprofiles').findOne(
    { employeeCode: 'EMP-5CN4VY' }, { projection: { _id: 1, userId: 1, status: 1, onDuty: 1 } },
  );
  console.log(JSON.stringify({
    testCustomers: customers.map((row) => ({ profileId: String(row._id), userId: String(row.userId), label: row.fullName })),
    testPickups: pickups.map((row) => ({ id: String(row._id), code: row.pickupCode, status: row.status,
      customerId: String(row.customerId), assignedEmployeeProfileId: String(row.assignment?.employeeProfileId || '') })),
    authorizedEmployee: employee ? { profileId: String(employee._id), userId: String(employee.userId), status: employee.status,
      onDuty: Boolean(employee.onDuty) } : null,
  }));
} finally {
  await client.close();
}
