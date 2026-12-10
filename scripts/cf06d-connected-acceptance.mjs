import mongoose from 'mongoose';
import bcrypt from 'bcrypt';
import { randomBytes, randomInt } from 'node:crypto';

const isolatedUri = process.env.CF06D_ISOLATED_URI;
if (!/^mongodb:\/\/127\.0\.0\.1:\d+\/cf06d_e2e\?replicaSet=/.test(isolatedUri ?? '')) {
  throw new Error('Explicit isolated loopback cf06d_e2e URI required');
}
const connection = await mongoose.createConnection(isolatedUri).asPromise();
if (connection.db?.databaseName !== 'cf06d_e2e') throw new Error('Isolated database mismatch');
const base = 'http://127.0.0.1:4001/api/v1';
const mobile = `9${String(randomInt(1_000_000_000)).padStart(9, '0')}`;
const results = [];
const call = async (method, route, body, token) => {
  const response = await fetch(`${base}${route}`, { method, headers: {
    ...(body ? { 'Content-Type': 'application/json' } : {}),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  }, ...(body ? { body: JSON.stringify(body) } : {}) });
  const payload = await response.json().catch(() => null);
  return { status: response.status, payload };
};
const check = (name, actual, expected) => {
  results.push({ name, status: actual, expected, pass: actual === expected });
  if (actual !== expected) process.exitCode = 1;
};
const health = await fetch('http://127.0.0.1:4001/health');
check('isolated_backend_health', health.status, 200);
const sent = await call('POST', '/auth/otp/send', { mobile, purpose: 'LOGIN' });
check('new_customer_otp_send', sent.status, 200);
const code = sent.payload?.data?.devOtp;
if (!/^\d{6}$/.test(code ?? '')) throw new Error('Mock OTP unavailable in isolated backend');
const verified = await call('POST', '/auth/otp/verify', { mobile, code, purpose: 'LOGIN', requestedRole: 'CUSTOMER' });
check('new_customer_otp_verify', verified.status, 200);
const access = verified.payload?.data?.accessToken;
if (!access) throw new Error('No isolated access token returned');
const initial = await call('GET', '/customer/profile', undefined, access);
check('new_customer_profile_read', initial.status, 200);
results.push({ name: 'new_customer_profile_incomplete', pass: !initial.payload?.data?.fullName });
const blank = await call('PUT', '/customer/profile', { fullName: '   ' }, access);
check('whitespace_name_rejected', blank.status, 400);
const initials = await call('PUT', '/customer/profile', { fullName: 'A. Kumar' }, access);
check('initials_name_saved', initials.status, 200);
const spaces = await call('PUT', '/customer/profile', { fullName: '  Mary   Ann  ' }, access);
check('normal_spaces_name_saved', spaces.status, 200);
results.push({ name: 'name_whitespace_normalized', pass: spaces.payload?.data?.fullName === 'Mary Ann' });
const saved = await call('PUT', '/customer/profile', { fullName: 'राधा देवी' }, access);
check('unicode_name_saved', saved.status, 200);
const reread = await call('GET', '/customer/profile', undefined, access);
check('saved_name_reread', reread.status, 200);
results.push({ name: 'saved_name_matches', pass: reread.payload?.data?.fullName === 'राधा देवी' });
const invalid = await call('GET', '/customer/profile', undefined, 'invalid-isolated-token');
check('invalid_session_rejected', invalid.status, 401);
const logout = await call('POST', '/auth/logout', undefined, access);
check('logout', logout.status, 200);
const afterLogout = await call('GET', '/customer/profile', undefined, access);
check('revoked_session_rejected', afterLogout.status, 401);
const sentAgain = await call('POST', '/auth/otp/send', { mobile, purpose: 'LOGIN' });
check('existing_customer_otp_send', sentAgain.status, 200);
const againCode = sentAgain.payload?.data?.devOtp;
if (!/^\d{6}$/.test(againCode ?? '')) throw new Error('Existing mock OTP unavailable');
const again = await call('POST', '/auth/otp/verify', { mobile, code: againCode, purpose: 'LOGIN', requestedRole: 'CUSTOMER' });
check('existing_customer_otp_verify', again.status, 200);
const existing = await call('GET', '/customer/profile', undefined, again.payload?.data?.accessToken);
check('existing_customer_profile_read', existing.status, 200);
results.push({ name: 'existing_name_persisted', pass: existing.payload?.data?.fullName === 'राधा देवी' });
const adminPassword = randomBytes(24).toString('base64url');
const adminEmail = `cf06d-${randomBytes(8).toString('hex')}@isolated.test`;
const adminId = new mongoose.Types.ObjectId();
await connection.db.collection('users').insertOne({ _id: adminId, mobile: `9${String(randomInt(1_000_000_000)).padStart(9, '0')}`, roles: ['ADMIN'], status: 'ACTIVE', createdAt: new Date(), updatedAt: new Date() });
await connection.db.collection('admincredentials').insertOne({ userId: adminId, email: adminEmail,
  passwordHash: await bcrypt.hash(adminPassword, 10), name: 'CF06D Isolated Admin', role: 'SUPER_ADMIN',
  failedLoginAttempts: 0, createdAt: new Date(), updatedAt: new Date() });
const adminLogin = await call('POST', '/auth/admin/login', { email: adminEmail, password: adminPassword });
check('isolated_admin_login', adminLogin.status, 200);
const customerId = verified.payload?.data?.user?.id;
if (!customerId) throw new Error('New customer id unavailable');
const adminCustomer = await call('GET', `/admin/customers/${customerId}`, undefined, adminLogin.payload?.data?.accessToken);
check('admin_customer_details', adminCustomer.status, 200);
results.push({ name: 'admin_name_consistent', pass: adminCustomer.payload?.data?.fullName === 'राधा देवी' });
if (results.some((item) => !item.pass)) process.exitCode = 1;
console.log(JSON.stringify(results, null, 2));
await connection.close();
