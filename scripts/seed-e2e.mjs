import mongoose from 'mongoose';
import bcrypt from 'bcrypt';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { loadE2eEnv, assertE2eIsolation } = require('./e2e-safety.cjs');
loadE2eEnv();
const { database, uri } = assertE2eIsolation(process.env);
if (database !== 'aslikaata_e2e') throw new Error('Fixture seeding is restricted to aslikaata_e2e.');

const id = (suffix) => new mongoose.Types.ObjectId(`00000000000000000000${suffix}`);
const now = new Date('2026-11-16T09:00:00.000Z');
const tomorrow = '2026-11-17';
await mongoose.connect(uri, { serverSelectionTimeoutMS: 5000 });
const db = mongoose.connection.db;
if (!db || db.databaseName !== database) throw new Error('Connected database does not match the isolated E2E database.');

// Safe because both URI and the live connection were validated as the dedicated local *_e2e database.
await db.dropDatabase();
const superAdmin = id('0001'), dispatcher = id('0002'), customer = id('0101'), profile = id('0201'), address = id('0301');
const category = id('0401'), slot = id('0501'), weight = id('0601'), employeeUser = id('0801'), employee = id('0802');
const pickupScheduled = id('0701'), pickupCompleted = id('0702'), pickupCancelled = id('0703');
const ticketOpen = id('0901'), ticketResolved = id('0902');
const passwordHash = await bcrypt.hash('E2ePass!234', 4);

await db.collection('users').insertMany([
  { _id: superAdmin, mobile: '9000000001', roles: ['ADMIN'], status: 'ACTIVE', termsVersion: '1.0', termsAcceptedAt: now, createdAt: now, updatedAt: now },
  { _id: dispatcher, mobile: '9000000002', roles: ['ADMIN'], status: 'ACTIVE', termsVersion: '1.0', termsAcceptedAt: now, createdAt: now, updatedAt: now },
  { _id: customer, mobile: '9000000101', roles: ['CUSTOMER'], status: 'ACTIVE', termsVersion: '1.0', termsAcceptedAt: now, lastLoginAt: now, createdAt: now, updatedAt: now },
  { _id: employeeUser, mobile: '9000000801', roles: ['EMPLOYEE'], status: 'ACTIVE', termsVersion: '1.0', termsAcceptedAt: now, lastLoginAt: now, createdAt: now, updatedAt: now },
]);
await db.collection('admincredentials').insertMany([
  { _id: id('1001'), userId: superAdmin, email: 'superadmin.e2e@aslikaata.test', passwordHash, name: 'E2E Super Admin', role: 'SUPER_ADMIN', assignedDivision: 'E2E', isTotpEnabled: false, failedLoginAttempts: 0, createdAt: now, updatedAt: now },
  { _id: id('1002'), userId: dispatcher, email: 'dispatcher.e2e@aslikaata.test', passwordHash, name: 'E2E Dispatcher', role: 'DISPATCHER', assignedDivision: 'E2E', isTotpEnabled: false, failedLoginAttempts: 0, createdAt: now, updatedAt: now },
]);
await db.collection('customerprofiles').insertOne({ _id: profile, userId: customer, fullName: 'E2E Verified Customer', email: 'customer.e2e@aslikaata.test', createdAt: now, updatedAt: now });
await db.collection('addresses').insertOne({ _id: address, userId: customer, label: 'HOME', line1: '101 Test Lane', line2: '', houseNumber: '101', city: 'Vijayawada', state: 'Andhra Pradesh', pincode: '520001', location: { type: 'Point', coordinates: [80.648, 16.506] }, isDefault: true, landmark: 'E2E fixture', createdAt: now, updatedAt: now });
await db.collection('scrapcategories').insertMany([{ _id: category, name: 'Paper', code: 'E2E_PAPER', displayOrder: 1, isActive: true, createdAt: now, updatedAt: now }, { _id: id('0402'), name: 'Metal', code: 'E2E_METAL', displayOrder: 2, isActive: true, createdAt: now, updatedAt: now }]);
await db.collection('timeslots').insertOne({ _id: slot, startTime: '09:00', endTime: '12:00', displayLabel: '09:00 AM - 12:00 PM', maxPickups: 10, displayOrder: 1, isActive: true, createdAt: now, updatedAt: now });
await db.collection('weightranges').insertOne({ _id: weight, name: 'E2E_SMALL', displayLabel: '5 - 20 kg', minGrams: 5000, maxGrams: 20000, displayOrder: 1, isActive: true, createdAt: now, updatedAt: now });
await db.collection('donationrecipients').insertOne({ _id: id('1401'), name: 'E2E Community Partner', registrationNumber: 'E2E-REG-001', causeDescription: 'Isolated browser acceptance fixture', displayOrder: 1, isActive: true, createdAt: now, updatedAt: now });
await db.collection('employeeprofiles').insertOne({ _id: employee, userId: employeeUser, employeeCode: 'E2E-EMP-01', fullName: 'E2E Picker', status: 'APPROVED', onDuty: true, createdAt: now, updatedAt: now });

const basePickup = { customerId: customer, addressSnapshot: { line1: '101 Test Lane', line2: '', houseNumber: '101', city: 'Vijayawada', state: 'Andhra Pradesh', pincode: '520001', location: { type: 'Point', coordinates: [80.648, 16.506] }, landmark: 'E2E fixture' }, scheduledDate: tomorrow, timeSlotId: String(slot), timeSlotSnapshot: { startTime: '09:00', endTime: '12:00', displayLabel: '09:00 AM - 12:00 PM' }, estimatedWeightRangeId: String(weight), estimatedWeightSnapshot: { name: 'E2E_SMALL', displayLabel: '5 - 20 kg', minGrams: 5000, maxGrams: 20000 }, categories: [category], settlementPreference: 'CASH', preparation: { tools: [], remarks: 'E2E fixture' }, photos: [], pickupSize: 'SMALL', orderMeta: { orderType: 'BULK', limitKgApplied: 10, rangeMinKg: 5, rangeMaxKg: 20, decidedAt: now }, createdAt: now, updatedAt: now, __v: 0 };
await db.collection('pickups').insertMany([
  { ...basePickup, _id: pickupScheduled, pickupCode: 'E2E-PICKUP-SCHEDULED', status: 'SCHEDULED', unassigned: true, needsAdminReview: true, totals: { grossWeightGrams: 0, wastageGrams: 0, netWeightGrams: 0, totalAmount: 0 }, timestamps: { requestedAt: now, scheduledAt: now } },
  { ...basePickup, _id: pickupCompleted, pickupCode: 'E2E-PICKUP-COMPLETED', status: 'COMPLETED', assignment: { employeeProfileId: employee, employeeCode: 'E2E-EMP-01', employeeName: 'E2E Picker', vehicleType: 'THREE_WHEELER', vehicleNumber: 'E2E-VEH-01', assignedAt: now, assignedBy: superAdmin, method: 'ADMIN' }, items: [{ productId: id('1101'), productName: 'Paper', categoryId: category, grossWeightGrams: 10000, wastageGrams: 500, netWeightGrams: 9500, rateId: id('1201'), ratePerKgSnapshot: 2000, amount: 19000 }], totals: { grossWeightGrams: 10000, wastageGrams: 500, netWeightGrams: 9500, totalAmount: 19000 }, confirmation: { confirmedBy: customer, method: 'IN_APP', summaryHash: 'e2e-summary', confirmedAt: now }, timestamps: { requestedAt: now, scheduledAt: now, assignedAt: now, measuredAt: now, confirmedAt: now, settledAt: now, completedAt: now } },
  { ...basePickup, _id: pickupCancelled, pickupCode: 'E2E-PICKUP-CANCELLED', status: 'CANCELLED', closure: { reason: 'E2E cancellation', closedBy: superAdmin }, totals: { grossWeightGrams: 0, wastageGrams: 0, netWeightGrams: 0, totalAmount: 0 }, timestamps: { requestedAt: now, scheduledAt: now, cancelledAt: now } },
]);
await db.collection('pickupevents').insertMany([
  { pickupId: pickupScheduled, eventType: 'PICKUP_REQUESTED', fromStatus: 'REQUESTED', toStatus: 'SCHEDULED', actor: { userId: customer, role: 'SYSTEM', name: 'System Scheduler' }, payload: {}, occurredAt: now },
  { pickupId: pickupCompleted, eventType: 'PICKUP_COMPLETED', fromStatus: 'INVOICED', toStatus: 'COMPLETED', actor: { userId: employeeUser, role: 'EMPLOYEE', name: 'E2E Picker' }, payload: {}, occurredAt: now },
]);
await db.collection('settlements').insertOne({ _id: id('1301'), pickupId: pickupCompleted, type: 'CASH', amount: 19000, status: 'COMPLETED', idempotencyKey: 'e2e-settlement-completed', receiptNumber: 'E2E-RCPT-1', settledAt: now, createdAt: now, updatedAt: now });
await db.collection('supporttickets').insertMany([
  { _id: ticketOpen, customerId: String(customer), ticketCode: 'E2E-TICKET-OPEN', subject: 'Pickup timing question', category: 'Pickup', priority: 'NORMAL', description: 'E2E fixture ticket', status: 'OPEN', createdBy: String(superAdmin), createdAt: now, updatedAt: now },
  { _id: ticketResolved, customerId: String(customer), ticketCode: 'E2E-TICKET-RESOLVED', subject: 'Payment receipt', category: 'Payment', priority: 'LOW', description: 'E2E resolved fixture', status: 'RESOLVED', createdBy: String(superAdmin), createdAt: now, updatedAt: now },
]);
await db.collection('supportticketevents').insertMany([{ customerId: String(customer), ticketId: String(ticketOpen), eventType: 'TICKET_CREATED', actor: { userId: String(superAdmin), role: 'SUPER_ADMIN', name: 'E2E Super Admin' }, changes: { subject: 'Pickup timing question' }, occurredAt: now }]);
await db.collection('customeradminevents').insertOne({ customerId: String(customer), actorId: String(superAdmin), eventType: 'PROFILE_UPDATED', changes: { emailChanged: false }, occurredAt: now });
console.log(`Seeded deterministic browser fixtures in isolated database ${database}.`);
await mongoose.disconnect();
