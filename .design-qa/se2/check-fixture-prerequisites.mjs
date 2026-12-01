import { config } from 'dotenv';
import { MongoClient, ObjectId } from 'mongodb';
config({ path: '.env', quiet: true });
const uri = process.env.MONGODB_URI;
if (process.env.NODE_ENV !== 'development' || !uri || new URL(uri).pathname !== '/aslikaata_staging') throw new Error('Staging development database required.');
const client = new MongoClient(uri, { serverSelectionTimeoutMS: 8000 });
try {
  await client.connect();
  const db = client.db('aslikaata_staging');
  const [location, employee, reference, product, user] = await Promise.all([
    db.collection('divisions').findOne({ _id: new ObjectId('6ae824d969e3b6cee0aada1d') }, { projection: { isActive: 1 } }),
    db.collection('employeeprofiles').findOne({ employeeCode: 'EMP-5CN4VY' }, { projection: { status: 1, divisionId: 1 } }),
    db.collection('pickups').findOne({ pickupCode: 'AK-CUBGS59A' }, { projection: { timeSlotId: 1, estimatedWeightRangeId: 1 } }),
    db.collection('scrapproducts').findOne({ _id: new ObjectId('6ae84bcdca91ae7380154bea') }, { projection: { status: 1, isActive: 1, name: 1 } }),
    db.collection('users').findOne({ mobile: '0000000000' }, { projection: { status: 1, roles: 1 } }),
  ]);
  console.log(JSON.stringify({ canonicalActive: location?.isActive, employeeStatus: employee?.status,
    employeeLocationMatches: String(employee?.divisionId) === String(location?._id),
    referencePresent: Boolean(reference), product, syntheticUser: user && { status: user.status, roles: user.roles } }));
} finally { await client.close(); }
