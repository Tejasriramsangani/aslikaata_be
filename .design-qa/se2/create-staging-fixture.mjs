import { config } from 'dotenv';
import mongoose, { Types } from 'mongoose';
import { resolve } from 'node:path';
import { UserSchema } from '../../dist/modules/identity/schemas/user.schema.js';
import { CustomerProfileSchema } from '../../dist/modules/customers/schemas/customer-profile.schema.js';
import { PickupSchema } from '../../dist/modules/pickups/schemas/pickup.schema.js';

config({ path: resolve(process.cwd(), '.env'), quiet: true });
const apply = process.argv.includes('--apply');
const uri = process.env.MONGODB_URI;
if (process.env.NODE_ENV !== 'development' || !uri ||
    new URL(uri).pathname.replace(/^\//, '') !== 'aslikaata_staging') {
  throw new Error('SE-2 fixture requires development mode and the explicitly approved aslikaata_staging database.');
}
const connection = await mongoose.createConnection(uri, { serverSelectionTimeoutMS: 8000 }).asPromise();
try {
  const User = connection.model('Se2User', UserSchema, 'users');
  const CustomerProfile = connection.model('Se2CustomerProfile', CustomerProfileSchema, 'customerprofiles');
  const Pickup = connection.model('Se2Pickup', PickupSchema, 'pickups');
  const code = 'AK-SE2-20261128';
  const marker = 'SE-2 SYNTHETIC STAGING FIXTURE — NO CUSTOMER VISIT OR FINANCIAL EXECUTION';
  const existingPickup = await Pickup.findOne({ pickupCode: code }).lean();
  if (existingPickup) {
    if (!String(existingPickup.preparation?.remarks || '').includes('SE-2 SYNTHETIC')) {
      throw new Error('Pickup code conflicts with a non-fixture record. No changes made.');
    }
    console.log(JSON.stringify({ mode: apply ? 'apply' : 'dry-run', existing: true,
      pickupId: String(existingPickup._id), pickupCode: code, status: existingPickup.status }));
    process.exitCode = 0;
  } else {
    const canonical = await connection.db.collection('divisions').findOne({ _id: new Types.ObjectId('6ae824d969e3b6cee0aada1d'), isActive: true });
    const employee = await connection.db.collection('employeeprofiles').findOne({ employeeCode: 'EMP-5CN4VY', status: 'APPROVED', divisionId: canonical?._id });
    const reference = await connection.db.collection('pickups').findOne({ pickupCode: 'AK-CUBGS59A' },
      { projection: { timeSlotId: 1, timeSlotSnapshot: 1, estimatedWeightRangeId: 1, estimatedWeightSnapshot: 1 } });
    const product = await connection.db.collection('scrapproducts').findOne({ _id: new Types.ObjectId('6ae84bcdca91ae7380154bea'), isActive: true });
    const existingUser = await User.findOne({ mobile: '0000000000' }).lean();
    if (!canonical || !employee || !reference || !product || (existingUser &&
      (existingUser.status !== 'SUSPENDED' || !existingUser.roles?.includes('CUSTOMER')))) {
      throw new Error('A required staging fixture prerequisite is missing or the reserved synthetic user conflicts. No changes made.');
    }
    const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
    const datePart = (part) => parts.find((entry) => entry.type === part)?.value;
    const scheduledDate = `${datePart('year')}-${datePart('month')}-${datePart('day')}`;
    const now = new Date();
    const userId = existingUser?._id || new Types.ObjectId();
    const userDraft = new User({ _id: userId, mobile: '0000000000', roles: ['CUSTOMER'], status: 'SUSPENDED',
      termsVersion: 'SE2_FIXTURE_NO_CONSENT', termsAcceptedAt: null });
    const customerDraft = new CustomerProfile({ userId, fullName: 'SE-2 SYNTHETIC TEST CUSTOMER — NO CONTACT' });
    const pickupDraft = new Pickup({ pickupCode: code, customerId: userId, scheduledDate,
      addressSnapshot: { line1: 'SE-2 STAGING TEST POINT — NO CUSTOMER VISIT', city: 'Vijayawada',
        state: 'Andhra Pradesh', pincode: '520001', location: { type: 'Point', coordinates: [80.648, 16.506] } },
      timeSlotId: reference.timeSlotId, timeSlotSnapshot: reference.timeSlotSnapshot,
      estimatedWeightRangeId: reference.estimatedWeightRangeId, estimatedWeightSnapshot: reference.estimatedWeightSnapshot,
      categories: [new Types.ObjectId('6ae84bcdca91ae7380154be9')], requestedProducts: [product._id],
      settlementPreference: 'CASH', status: 'IN_PROGRESS', pickupSize: 'SMALL', divisionId: canonical._id,
      assignment: { employeeProfileId: employee._id, employeeCode: employee.employeeCode, employeeName: employee.fullName,
        vehicleType: 'SE-2 TEST CARRIER', vehicleNumber: 'SE2-NO-ROAD-VEHICLE', assignedAt: now, acceptedAt: now,
        assignedBy: new Types.ObjectId('000000000000000000000001'), method: 'ADMIN', notes: marker },
      timestamps: { requestedAt: now, scheduledAt: now, assignedAt: now, arrivedAt: now, verifiedAt: now, startedAt: now },
      preparation: { tools: [], remarks: marker },
      unassigned: false,
    });
    await Promise.all([userDraft.validate(), customerDraft.validate(), pickupDraft.validate()]);
    if (!apply) {
      console.log(JSON.stringify({ mode: 'dry-run', valid: true, pickupCode: code, customer: 'synthetic suspended account',
        employeeProfileId: String(employee._id), serviceLocationId: String(canonical._id),
        productId: String(product._id), plannedWrites: 3, financialWrites: 0 }));
    } else {
      const session = await connection.startSession();
      try {
        await session.withTransaction(async () => {
          if (await Pickup.exists({ pickupCode: code }).session(session)) throw new Error('Fixture pickup appeared concurrently.');
          if (!existingUser) await User.create([userDraft], { session, ordered: true });
          const existingProfile = await CustomerProfile.findOne({ userId }).session(session);
          if (existingProfile && !existingProfile.fullName.includes('SE-2 SYNTHETIC')) throw new Error('Reserved customer profile conflicts.');
          if (!existingProfile) await CustomerProfile.create([customerDraft], { session, ordered: true });
          await Pickup.create([pickupDraft], { session, ordered: true });
        });
      } finally { await session.endSession(); }
      const persisted = await Pickup.findOne({ pickupCode: code }).lean();
      console.log(JSON.stringify({ mode: 'apply', pickupId: String(persisted?._id), pickupCode: code,
        status: persisted?.status, assignedEmployeeProfileId: String(persisted?.assignment?.employeeProfileId || ''),
        serviceLocationId: String(persisted?.divisionId || ''), financialWrites: 0 }));
    }
  }
} finally { await connection.close(); }
