import { config } from 'dotenv';
import { MongoClient } from 'mongodb';
import { resolve } from 'node:path';

config({ path: resolve(process.cwd(), '.env'), quiet: true });
const uri = process.env.MONGODB_URI;
if (!uri) throw new Error('Configured MongoDB URI is missing.');
const databaseName = new URL(uri).pathname.replace(/^\//, '');
if (databaseName !== 'aslikaata_staging') throw new Error('Refusing to inspect any database other than aslikaata_staging.');
const client = new MongoClient(uri, { serverSelectionTimeoutMS: 8000, retryWrites: false });
try {
  await client.connect();
  const pickup = await client.db(databaseName).collection('pickups').findOne(
    { pickupCode: 'AK-BELNSNL5' }, { projection: { _id: 1, pickupCode: 1, status: 1 } },
  );
  console.log(JSON.stringify({ configuredDatabase: databaseName,
    apiRecordMatches: String(pickup?._id || '') === '6b054b5810b87f7bdc3cc3e4',
    status: pickup?.status || null }));
} finally {
  await client.close();
}
