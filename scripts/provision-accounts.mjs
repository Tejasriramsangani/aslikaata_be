import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { MongoClient } from 'mongodb';

async function main() {
  const uri = process.env.PROVISION_MONGODB_URI || process.env.MONGODB_URI;
  if (!uri) throw new Error('PROVISION_MONGODB_URI or MONGODB_URI is required.');

  const envName = (process.env.NODE_ENV || 'development').toLowerCase();
  const outPath = path.resolve(process.cwd(), '.local-credentials.json');

  const client = new MongoClient(uri);
  await client.connect();
  const db = client.db();

  const accounts = [
    { role: 'ADMIN', label: 'Super Admin', email: `superadmin+${envName}@aslikaata.in`, mobile: '9000000001' },
    { role: 'ADMIN', label: 'Operations Admin', email: `opsadmin+${envName}@aslikaata.in`, mobile: '9000000002' },
    { role: 'EMPLOYEE', label: 'Pickup Executive', email: `employee+${envName}@aslikaata.in`, mobile: '9000000003' },
  ];
  if (envName !== 'production') {
    accounts.push({ role: 'CUSTOMER', label: 'Test Customer', email: `customer+${envName}@aslikaata.in`, mobile: '9000000004' });
  }

  const provisioned = [];
  for (const acc of accounts) {
    const existing = await db.collection('users').findOne({ mobile: acc.mobile });
    const tempPassword = crypto.randomBytes(12).toString('base64url');
    if (!existing) {
      await db.collection('users').insertOne({
        mobile: acc.mobile,
        email: acc.email,
        role: acc.role,
        fullName: acc.label,
        isActive: true,
        createdAt: new Date(),
        updatedAt: new Date(),
      });
      provisioned.push({ role: acc.role, label: acc.label, mobile: acc.mobile, email: acc.email, status: 'CREATED', initialSecret: tempPassword });
    } else {
      provisioned.push({ role: acc.role, label: acc.label, mobile: acc.mobile, email: acc.email, status: 'EXISTS_PRESERVED' });
    }
  }

  fs.writeFileSync(outPath, JSON.stringify({ environment: envName, generatedAt: new Date().toISOString(), accounts: provisioned }, null, 2), { mode: 0o600 });
  console.log(JSON.stringify({ status: 'OK', credentialsFile: outPath, count: provisioned.length, summary: provisioned.map(({ role, mobile, status }) => ({ role, mobile, status })) }, null, 2));
  await client.close();
}

main().catch((err) => {
  console.error('Provisioning error:', err.message);
  process.exit(1);
});
