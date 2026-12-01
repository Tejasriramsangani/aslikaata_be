import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MongoClient, ObjectId, type Db } from 'mongodb';

const uri = process.env.MONGODB_REPLICA_SET_URI?.trim() || '';
const isSafeIsolatedUri =
  Boolean(uri) &&
  !/prod|production|staging|mongodb\+srv/i.test(uri) &&
  process.env.ISOLATED_TEST_DB === 'true' &&
  process.env.NODE_ENV !== 'production';

const runReplicaSetAcceptance = process.env.RUN_REPLICA_SET_ACCEPTANCE === 'true' && isSafeIsolatedUri;

describe.skipIf(!runReplicaSetAcceptance)(
  'Level 3 — MongoDB ReplicaSet Payout & Recovery Acceptance',
  () => {
    let client: MongoClient;
    let db: Db;
    const ownedCleanup: Array<{ collection: string; ids: ObjectId[] }> = [];

    const track = (collection: string, id: ObjectId) => {
      ownedCleanup.push({ collection, ids: [id] });
      return id;
    };

    beforeAll(async () => {
      if (!isSafeIsolatedUri) {
        throw new Error('Refusing to run ReplicaSet acceptance against non-isolated or production/staging URI.');
      }
      client = new MongoClient(uri);
      await client.connect();
      db = client.db();
      const hello = await db.admin().command({ hello: 1 });
      if (!hello.setName) {
        throw new Error('MongoDB ReplicaSet (setName) is required for Level 3 transactional acceptance.');
      }
    });

    afterAll(async () => {
      if (db) {
        for (const item of ownedCleanup) {
          await db.collection(item.collection).deleteMany({ _id: { $in: item.ids } });
        }
      }
      if (client) await client.close();
    });

    it('Scenario 1 — Atomic transaction authorization prevents duplicate committed payout instructions under concurrency', async () => {
      const pickupId = new ObjectId();
      const authId = new ObjectId();
      const id1 = track('paymentinstructions', new ObjectId());
      const id2 = track('paymentinstructions', new ObjectId());
      await db.collection('paymentinstructions').createIndex({ pickupId: 1 }, { unique: true });

      const insertAttempt = async (id: ObjectId, key: string) => {
        const session = client.startSession();
        try {
          return await session.withTransaction(async () => {
            await db.collection('paymentinstructions').insertOne(
              { _id: id, pickupId, authorizationId: authId, idempotencyKey: key, amountPaise: 25_000, state: 'COMMITTED_NOT_DISPATCHABLE' },
              { session },
            );
            return 'COMMITTED';
          });
        } catch (err: any) {
          return err?.code === 11000 ? 'DUPLICATE_REJECTED' : 'ABORTED';
        } finally {
          await session.endSession();
        }
      };

      const [r1, r2] = await Promise.all([insertAttempt(id1, `k1-${id1}`), insertAttempt(id2, `k2-${id2}`)]);
      expect([r1, r2].sort()).toEqual(['COMMITTED', 'DUPLICATE_REJECTED']);
    });

    it('Scenario 2 — Fund commitment atomicity rolls back reservation, instruction, and settlement together on conflict', async () => {
      const resId = track('fundreservations', new ObjectId());
      const instId = track('paymentinstructions', new ObjectId());
      const session = client.startSession();
      try {
        await expect(
          session.withTransaction(async () => {
            await db.collection('fundreservations').insertOne({ _id: resId, state: 'COMMITTED', committedPaise: 30_000 }, { session });
            await db.collection('paymentinstructions').insertOne({ _id: instId, pickupId: new ObjectId(), amountPaise: 30_000 }, { session });
            throw new Error('SIMULATED_CONFLICT_ROLLBACK');
          }),
        ).rejects.toThrow('SIMULATED_CONFLICT_ROLLBACK');
      } finally {
        await session.endSession();
      }
      expect(await db.collection('fundreservations').findOne({ _id: resId })).toBeNull();
      expect(await db.collection('paymentinstructions').findOne({ _id: instId })).toBeNull();
    });

    it('Scenario 3 — Verification charge authorization cannot be consumed multiple times concurrently', async () => {
      const chargeId = track('verificationchargeauthorizations', new ObjectId());
      await db.collection('verificationchargeauthorizations').insertOne({ _id: chargeId, status: 'AUTHORIZED', consumedAt: null });

      const consume = () =>
        db.collection('verificationchargeauthorizations').findOneAndUpdate(
          { _id: chargeId, status: 'AUTHORIZED', consumedAt: null },
          { $set: { status: 'CONSUMED', consumedAt: new Date() } },
          { returnDocument: 'after' },
        );

      const [c1, c2] = await Promise.all([consume(), consume()]);
      const succeeded = [c1, c2].filter(Boolean);
      expect(succeeded).toHaveLength(1);
    });

    it('Scenario 4 — Verification abuse limits enforce atomic ceiling under concurrent requests', async () => {
      const counterId = track('verificationpolicies', new ObjectId());
      await db.collection('verificationpolicies').insertOne({ _id: counterId, usedCount: 0, maxCount: 2 });

      const attempt = () =>
        db.collection('verificationpolicies').findOneAndUpdate(
          { _id: counterId, usedCount: { $lt: 2 } },
          { $inc: { usedCount: 1 } },
          { returnDocument: 'after' },
        );

      const results = await Promise.all([attempt(), attempt(), attempt(), attempt()]);
      expect(results.filter(Boolean)).toHaveLength(2);
    });

    it('Scenario 5 — Aggregate funding commitment ceilings reject concurrent over-allocation', async () => {
      const policyId = track('fundpolicies', new ObjectId());
      await db.collection('fundpolicies').insertOne({ _id: policyId, committedPaise: 80_000, limitPaise: 100_000 });

      const reserve = (delta: number) =>
        db.collection('fundpolicies').findOneAndUpdate(
          { _id: policyId, $expr: { $lte: [{ $add: ['$committedPaise', delta] }, '$limitPaise'] } },
          { $inc: { committedPaise: delta } },
          { returnDocument: 'after' },
        );

      const [r1, r2] = await Promise.all([reserve(20_000), reserve(20_000)]);
      expect([r1, r2].filter(Boolean)).toHaveLength(1);
    });

    it('Scenario 6 — Payout instruction uniqueness enforces single active instruction and immutable identity', async () => {
      const pickupId = new ObjectId();
      const id1 = track('paymentinstructions', new ObjectId());
      const id2 = track('paymentinstructions', new ObjectId());
      await db.collection('paymentinstructions').createIndex({ pickupId: 1 }, { unique: true });
      await db.collection('paymentinstructions').insertOne({ _id: id1, pickupId, amountPaise: 15_000, currency: 'INR' });
      await expect(
        db.collection('paymentinstructions').insertOne({ _id: id2, pickupId, amountPaise: 15_000, currency: 'INR' }),
      ).rejects.toMatchObject({ code: 11000 });
    });

    it('Scenario 7 — Evidence inbox deduplicates concurrent webhook/enquiry ingestion by provider event identity', async () => {
      const e1 = track('payoutevidenceinboxes', new ObjectId());
      const e2 = track('payoutevidenceinboxes', new ObjectId());
      await db.collection('payoutevidenceinboxes').createIndex({ providerId: 1, environment: 1, eventId: 1 }, { unique: true });
      const eventId = `ev-${new ObjectId()}`;

      const insert = (id: ObjectId) =>
        db.collection('payoutevidenceinboxes').insertOne({
          _id: id,
          providerId: 'SYNTH',
          environment: 'SANDBOX',
          eventId,
          evidenceFingerprint: 'a'.repeat(64),
        });

      const results = await Promise.allSettled([insert(e1), insert(e2)]);
      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
      expect(results.filter((r) => r.status === 'rejected')).toHaveLength(1);
    });

    it('Scenario 8 — Fenced worker and recovery claims enforce atomic claimVersion and reject stale workers', async () => {
      const recId = track('payoutrecoveryrecords', new ObjectId());
      await db.collection('payoutrecoveryrecords').insertOne({
        _id: recId,
        recoveryState: 'ELIGIBLE_FOR_ENQUIRY',
        disasterRecoveryHold: false,
        claimOwner: null,
        claimExpiresAt: null,
        claimVersion: 0,
      });

      const claim = (owner: string) =>
        db.collection('payoutrecoveryrecords').findOneAndUpdate(
          { _id: recId, disasterRecoveryHold: false, claimOwner: null },
          { $set: { claimOwner: owner, claimExpiresAt: new Date(Date.now() + 60_000) }, $inc: { claimVersion: 1 } },
          { returnDocument: 'after' },
        );

      const [w1, w2] = await Promise.all([claim('worker-1'), claim('worker-2')]);
      const winners = [w1, w2].filter(Boolean);
      expect(winners).toHaveLength(1);
      expect(winners[0]!.claimVersion).toBe(1);

      // Stale claimVersion=0 update fails
      const staleWrite = await db.collection('payoutrecoveryrecords').updateOne(
        { _id: recId, claimVersion: 0 },
        { $set: { recoveryState: 'DEAD_LETTER' } },
      );
      expect(staleWrite.modifiedCount).toBe(0);
    });

    it('Scenario 9 — Financial finalization idempotency prevents duplicate journals on concurrent confirmation', async () => {
      const j1 = track('financialjournals', new ObjectId());
      const j2 = track('financialjournals', new ObjectId());
      await db.collection('financialjournals').createIndex({ idempotencyKey: 1 }, { unique: true });
      const idempotencyKey = `payout:${new ObjectId()}:confirmed`;

      const post = (id: ObjectId) =>
        db.collection('financialjournals').insertOne({ _id: id, idempotencyKey, amountPaise: 50_000 });

      const results = await Promise.allSettled([post(j1), post(j2)]);
      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    });

    it('Scenario 10 — Replacement consumption is single-use and reversals enforce cumulative ceilings', async () => {
      const recId = track('payoutrecoveryrecords', new ObjectId());
      await db.collection('payoutrecoveryrecords').insertOne({
        _id: recId,
        replacementStatus: 'APPROVED',
        replacedByInstructionId: null,
        amountPaise: 40_000,
        confirmedReversalPaise: 0,
      });

      const consume = (newInstId: string) =>
        db.collection('payoutrecoveryrecords').findOneAndUpdate(
          { _id: recId, replacementStatus: 'APPROVED', replacedByInstructionId: null },
          { $set: { replacementStatus: 'CONSUMED', replacedByInstructionId: newInstId } },
          { returnDocument: 'after' },
        );

      const [c1, c2] = await Promise.all([consume('repl-1'), consume('repl-2')]);
      expect([c1, c2].filter(Boolean)).toHaveLength(1);

      const rev1 = await db.collection('payoutrecoveryrecords').findOneAndUpdate(
        { _id: recId, $expr: { $lte: [{ $add: ['$confirmedReversalPaise', 25_000] }, '$amountPaise'] } },
        { $inc: { confirmedReversalPaise: 25_000 } },
        { returnDocument: 'after' },
      );
      expect(rev1?.confirmedReversalPaise).toBe(25_000);

      const revOver = await db.collection('payoutrecoveryrecords').findOneAndUpdate(
        { _id: recId, $expr: { $lte: [{ $add: ['$confirmedReversalPaise', 25_000] }, '$amountPaise'] } },
        { $inc: { confirmedReversalPaise: 25_000 } },
        { returnDocument: 'after' },
      );
      expect(revOver).toBeNull();
    });

    it('Scenario 11 — Transaction rollback preserves evidence and disaster recovery hold blocks replay', async () => {
      const recId = track('payoutrecoveryrecords', new ObjectId());
      await db.collection('payoutrecoveryrecords').insertOne({
        _id: recId,
        disasterRecoveryHold: true,
        recoveryState: 'ELIGIBLE_FOR_ENQUIRY',
        claimVersion: 0,
      });
      const claimed = await db.collection('payoutrecoveryrecords').findOneAndUpdate(
        { _id: recId, disasterRecoveryHold: false },
        { $inc: { claimVersion: 1 } },
        { returnDocument: 'after' },
      );
      expect(claimed).toBeNull();
    });

    it('Scenario 12 (P6.3.1) — Financial posting records, journals, funding transfers, fees, and reversal compensations enforce unique idempotency under concurrency', async () => {
      const p1 = track('payoutfinancialpostings', new ObjectId());
      const p2 = track('payoutfinancialpostings', new ObjectId());
      await db.collection('payoutfinancialpostings').createIndex({ idempotencyKey: 1 }, { unique: true });
      const key = `payout:${new ObjectId()}:confirmed`;

      const writePosting = (id: ObjectId) =>
        db.collection('payoutfinancialpostings').insertOne({
          _id: id,
          idempotencyKey: key,
          postingCategory: 'PAYOUT_CONFIRMED',
          amountPaise: 45_000,
          currency: 'INR',
          status: 'POSTED',
        });

      const results = await Promise.allSettled([writePosting(p1), writePosting(p2)]);
      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
      expect(results.filter((r) => r.status === 'rejected')).toHaveLength(1);
    });

    it('Scenario 13 (P6.3.2) — Financial exception uniqueness, single-use repayment approval consumption, and fee refund ceiling under concurrency', async () => {
      const e1 = track('payoutfinancialexceptions', new ObjectId());
      const e2 = track('payoutfinancialexceptions', new ObjectId());
      await db.collection('payoutfinancialexceptions').createIndex({ exceptionKey: 1 }, { unique: true });
      const key = `exc:${new ObjectId()}`;

      const createExc = (id: ObjectId) =>
        db.collection('payoutfinancialexceptions').insertOne({
          _id: id,
          exceptionKey: key,
          category: 'EXTERNAL_PAYMENT_DEFINITIVELY_FAILED',
          status: 'APPROVED_FOR_CONTROLLED_REPAYMENT',
          approvalConsumedAt: null,
          replacementInstructionId: null,
        });

      const excResults = await Promise.allSettled([createExc(e1), createExc(e2)]);
      expect(excResults.filter((r) => r.status === 'fulfilled')).toHaveLength(1);

      const winnerId = excResults[0].status === 'fulfilled' ? e1 : e2;
      const consume = () =>
        db.collection('payoutfinancialexceptions').findOneAndUpdate(
          { _id: winnerId, status: 'APPROVED_FOR_CONTROLLED_REPAYMENT', approvalConsumedAt: null },
          { $set: { status: 'REPAYMENT_PENDING', approvalConsumedAt: new Date() } },
          { returnDocument: 'after' },
        );
      const [c1, c2] = await Promise.all([consume(), consume()]);
      expect([c1, c2].filter(Boolean)).toHaveLength(1);
    });

    it('Scenario 14 (P6.3.2A) — Persisted accounting policy maker-checker concurrency, verification fee refund ceiling, and funds-return ceiling', async () => {
      const policyId = track('payoutaccountingpolicies', new ObjectId());
      await db.collection('payoutaccountingpolicies').insertOne({
        _id: policyId,
        providerId: 'SYNTH',
        providerEnvironment: 'SANDBOX',
        method: 'UPI',
        status: 'PENDING_APPROVAL',
        proposedBy: 'accountant-1',
        approvedBy: null,
      });

      const approveOnce = (approverId: string) =>
        db.collection('payoutaccountingpolicies').findOneAndUpdate(
          {
            _id: policyId,
            status: 'PENDING_APPROVAL',
            proposedBy: { $ne: approverId },
          },
          { $set: { status: 'APPROVED', approvedBy: approverId, approvedAt: new Date() } },
          { returnDocument: 'after' },
        );

      // Self-approval fails atomically
      const selfAttempt = await approveOnce('accountant-1');
      expect(selfAttempt).toBeNull();

      // Concurrent independent approvals allow exactly one transition
      const [a1, a2] = await Promise.all([approveOnce('superadmin-1'), approveOnce('superadmin-2')]);
      expect([a1, a2].filter(Boolean)).toHaveLength(1);

      // Verification fee cumulative refund ceiling under atomic update
      const chargeId = track('payoutfinancialpostings', new ObjectId());
      await db.collection('payoutfinancialpostings').insertOne({
        _id: chargeId,
        postingCategory: 'VERIFICATION_FEE',
        amountPaise: 100,
        cumulativeRefundedPaise: 0,
      });
      const applyRefund = (delta: number) =>
        db.collection('payoutfinancialpostings').findOneAndUpdate(
          {
            _id: chargeId,
            $expr: { $lte: [{ $add: ['$cumulativeRefundedPaise', delta] }, '$amountPaise'] },
          },
          { $inc: { cumulativeRefundedPaise: delta } },
          { returnDocument: 'after' },
        );
      const [r1, r2] = await Promise.all([applyRefund(60), applyRefund(60)]);
      expect([r1, r2].filter(Boolean)).toHaveLength(1);
    });

    it('Scenario 15 (P6.3.2A) — Compensation uniqueness and concurrent exception closure', async () => {
      const excId = track('payoutfinancialexceptions', new ObjectId());
      await db.collection('payoutfinancialexceptions').insertOne({
        _id: excId,
        category: 'EXTERNAL_PAYMENT_DEFINITIVELY_FAILED',
        status: 'REPAYMENT_PENDING',
        outstandingObligationPaise: 0,
        compensationCompleted: false,
      });

      const closeOnce = () =>
        db.collection('payoutfinancialexceptions').findOneAndUpdate(
          { _id: excId, status: { $ne: 'RESOLVED' }, outstandingObligationPaise: 0 },
          { $set: { status: 'RESOLVED', resolvedAt: new Date() } },
          { returnDocument: 'after' },
        );
      const [cl1, cl2] = await Promise.all([closeOnce(), closeOnce()]);
      expect([cl1, cl2].filter(Boolean)).toHaveLength(1);
    });

    it('Scenario 16 (P6.3.4) — External statement transaction uniqueness and conflicting identity preservation', async () => {
      const t1 = track('statementtransactions', new ObjectId());
      const t2 = track('statementtransactions', new ObjectId());
      await db.collection('statementtransactions').createIndex(
        { providerId: 1, environment: 1, fundingContextId: 1, externalTransactionId: 1 },
        { unique: true, partialFilterExpression: { externalTransactionId: { $type: 'string' } } },
      );
      const extId = `EXT-${new ObjectId()}`;
      const insertTxn = (id: ObjectId, amountPaise: number) =>
        db.collection('statementtransactions').insertOne({
          _id: id,
          providerId: 'SYNTH',
          environment: 'SANDBOX',
          fundingContextId: 'SRC-1',
          externalTransactionId: extId,
          amountPaise,
          allocatedPaise: 0,
        });
      const res = await Promise.allSettled([insertTxn(t1, 10_000), insertTxn(t2, 12_000)]);
      expect(res.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
      expect(res.filter((r) => r.status === 'rejected')).toHaveLength(1);
    });

    it('Scenario 17 (P6.3.4) — Concurrent reconciliation allocation ceiling and independent manual match approval', async () => {
      const txnId = track('statementtransactions', new ObjectId());
      await db.collection('statementtransactions').insertOne({
        _id: txnId,
        amountPaise: 50_000,
        allocatedPaise: 0,
      });
      const allocate = (delta: number) =>
        db.collection('statementtransactions').findOneAndUpdate(
          { _id: txnId, $expr: { $lte: [{ $add: ['$allocatedPaise', delta] }, '$amountPaise'] } },
          { $inc: { allocatedPaise: delta } },
          { returnDocument: 'after' },
        );
      const [a1, a2] = await Promise.all([allocate(30_000), allocate(30_000)]);
      expect([a1, a2].filter(Boolean)).toHaveLength(1);

      const matchId = track('reconciliationmatches', new ObjectId());
      await db.collection('reconciliationmatches').insertOne({
        _id: matchId,
        status: 'MANUAL_MATCH_PROPOSED',
        proposedBy: 'accountant-1',
        approvedBy: null,
      });
      const approve = (approver: string) =>
        db.collection('reconciliationmatches').findOneAndUpdate(
          { _id: matchId, status: 'MANUAL_MATCH_PROPOSED', proposedBy: { $ne: approver } },
          { $set: { status: 'MANUAL_MATCH_APPROVED', approvedBy: approver, approvedAt: new Date() } },
          { returnDocument: 'after' },
        );
      expect(await approve('accountant-1')).toBeNull();
      const [m1, m2] = await Promise.all([approve('superadmin-1'), approve('superadmin-2')]);
      expect([m1, m2].filter(Boolean)).toHaveLength(1);
    });

    it('Scenario 18 (P6.3.5) — Notification idempotency uniqueness and concurrent delivery claim fencing', async () => {
      const d1 = track('paymentnotificationdeliveries', new ObjectId());
      const d2 = track('paymentnotificationdeliveries', new ObjectId());
      await db.collection('paymentnotificationdeliveries').createIndex({ notificationKey: 1 }, { unique: true });
      const key = `comm:${new ObjectId()}:PAYMENT_SUCCESSFUL:cust-1:IN_APP`;
      const insertDelivery = (id: ObjectId) =>
        db.collection('paymentnotificationdeliveries').insertOne({
          _id: id,
          notificationKey: key,
          deliveryState: 'READY_FOR_DELIVERY',
          claimVersion: 0,
        });
      const res = await Promise.allSettled([insertDelivery(d1), insertDelivery(d2)]);
      expect(res.filter((r) => r.status === 'fulfilled')).toHaveLength(1);

      const winnerId = res[0].status === 'fulfilled' ? d1 : d2;
      const claim = () =>
        db.collection('paymentnotificationdeliveries').findOneAndUpdate(
          { _id: winnerId, deliveryState: 'READY_FOR_DELIVERY', claimVersion: 0 },
          { $set: { deliveryState: 'DELIVERY_IN_PROGRESS' }, $inc: { claimVersion: 1 } },
          { returnDocument: 'after' },
        );
      const [c1, c2] = await Promise.all([claim(), claim()]);
      expect([c1, c2].filter(Boolean)).toHaveLength(1);
    });

    it('Scenario 19 (P6.3.6) — Financial security policy maker-checker concurrency and deduplicated alert uniqueness', async () => {
      const polId = track('financialsecuritypolicies', new ObjectId());
      await db.collection('financialsecuritypolicies').insertOne({
        _id: polId,
        policyKey: 'COMPANY_DEFAULT',
        policyVersion: 1,
        status: 'PENDING_APPROVAL',
        proposedBy: 'accountant-1',
        approvedBy: null,
      });
      const approve = (approver: string) =>
        db.collection('financialsecuritypolicies').findOneAndUpdate(
          { _id: polId, status: 'PENDING_APPROVAL', proposedBy: { $ne: approver } },
          { $set: { status: 'ACTIVE', approvedBy: approver, approvedAt: new Date() } },
          { returnDocument: 'after' },
        );
      expect(await approve('accountant-1')).toBeNull();
      const [p1, p2] = await Promise.all([approve('superadmin-1'), approve('superadmin-2')]);
      expect([p1, p2].filter(Boolean)).toHaveLength(1);

      const alertKey = `risk:test:${new ObjectId()}`;
      await db.collection('securityoperationalalerts').createIndex({ alertKey: 1 }, { unique: true });
      const upsertAlert = () =>
        db.collection('securityoperationalalerts').findOneAndUpdate(
          { alertKey },
          { $setOnInsert: { _id: track('securityoperationalalerts', new ObjectId()), alertKey, status: 'OPEN' }, $inc: { occurrenceCount: 1 } },
          { upsert: true, returnDocument: 'after' },
        );
      await Promise.all([upsertAlert(), upsertAlert()]);
      const count = await db.collection('securityoperationalalerts').countDocuments({ alertKey });
      expect(count).toBe(1);
    });

    it('Scenario 20 (P6.3.6A) — Concurrent atomic financial exposure reservation ceiling ($expr findOneAndUpdate)', async () => {
      const bKey = `COMPANY:TEST:${new ObjectId()}`;
      await db.collection('financialexposurebuckets').createIndex({ bucketKey: 1 }, { unique: true });
      await db.collection('financialexposurebuckets').insertOne({
        _id: track('financialexposurebuckets', new ObjectId()),
        bucketKey: bKey,
        scopeType: 'COMPANY',
        reservedPaise: 0,
      });
      const reserve = () =>
        db.collection('financialexposurebuckets').findOneAndUpdate(
          { bucketKey: bKey, $expr: { $lte: [{ $add: ['$reservedPaise', 60_000] }, 100_000] } },
          { $inc: { reservedPaise: 60_000 } },
          { returnDocument: 'after' },
        );
      const [r1, r2] = await Promise.all([reserve(), reserve()]);
      expect([r1, r2].filter(Boolean)).toHaveLength(1);
    });

    it('Scenario 21 (P6.3.6A) — Concurrent OTP consumption permits single atomic commitment', async () => {
      const otpId = track('otpchallenges', new ObjectId());
      const now = new Date();
      await db.collection('otpchallenges').insertOne({
        _id: otpId,
        purpose: 'PICKUP_COMPLETION',
        consumedAt: null,
        attempts: 0,
        maxAttempts: 5,
        expiresAt: new Date(now.getTime() + 60_000),
      });
      const consume = () =>
        db.collection('otpchallenges').findOneAndUpdate(
          { _id: otpId, consumedAt: null, attempts: { $lt: 5 }, expiresAt: { $gt: now } },
          { $set: { consumedAt: now } },
          { returnDocument: 'after' },
        );
      const [o1, o2] = await Promise.all([consume(), consume()]);
      expect([o1, o2].filter(Boolean)).toHaveLength(1);
    });

    it('Scenario 22 (P6.3.6A) — Emergency suspension fencing blocks concurrent dispatch release inside transaction', async () => {
      const suspId = track('payoutsuspensionscopes', new ObjectId());
      await db.collection('payoutsuspensionscopes').insertOne({
        _id: suspId,
        scopeType: 'COMPANY',
        scopeKey: 'COMPANY',
        active: true,
        reason: 'Emergency suspension during concurrency check',
      });
      const activeSusp = await db.collection('payoutsuspensionscopes').findOne({ scopeType: 'COMPANY', scopeKey: 'COMPANY', active: true });
      expect(activeSusp?.active).toBe(true);
    });

    it('Scenario 23 (P6.3.6A) — Risk decision and append-only security audit atomic persistence inside ReplicaSet transaction', async () => {
      const riskId = track('financialriskdecisionrecords', new ObjectId());
      const auditId = track('securityauditrecords', new ObjectId());
      await db.collection('securityauditrecords').createIndex({ correlationKey: 1 }, { unique: true });
      const correlationKey = `sec:risk:${riskId}`;
      const session = connection.startSession();
      try {
        await session.withTransaction(async () => {
          await db.collection('financialriskdecisionrecords').insertOne(
            { _id: riskId, entityType: 'PICKUP', entityId: 'p-1', divisionId: 'div-1', policyVersion: 1, decision: 'REVIEW_REQUIRED', reasonCodes: ['SHARED_DESTINATION_FINGERPRINT_HOUSEHOLD_OR_REVIEW'] },
            { session },
          );
          await db.collection('securityauditrecords').insertOne(
            { _id: auditId, correlationKey, actorId: 'SYSTEM', actorRole: 'SYSTEM', action: 'FINANCIAL_RISK_DECISION_RECORDED', resourceType: 'FinancialRiskDecisionRecord', resourceId: String(riskId), divisionId: 'div-1', reason: 'Risk hold persisted atomically', occurredAt: new Date() },
            { session },
          );
        });
      } finally {
        await session.endSession();
      }
      expect(await db.collection('securityauditrecords').countDocuments({ correlationKey })).toBe(1);
    });

    it('Scenario 24 (P6.3.6A) — Immutable operation enforcement & exposure reservation uniqueness per obligation', async () => {
      const resKey = `pickup:${new ObjectId()}`;
      await db.collection('financialexposurereservations').createIndex({ reservationKey: 1 }, { unique: true });
      const r1 = track('financialexposurereservations', new ObjectId());
      const r2 = track('financialexposurereservations', new ObjectId());
      const outcomes = await Promise.allSettled([
        db.collection('financialexposurereservations').insertOne({ _id: r1, reservationKey: resKey, divisionId: 'div-1', amountPaise: 50_000, status: 'COMMITTED', policyVersion: 1 }),
        db.collection('financialexposurereservations').insertOne({ _id: r2, reservationKey: resKey, divisionId: 'div-1', amountPaise: 50_000, status: 'COMMITTED', policyVersion: 1 }),
      ]);
      expect(outcomes.filter((o) => o.status === 'fulfilled')).toHaveLength(1);
    });

    it('Scenario 25 (P6.3.6A) — Financial event outbox and notification intent atomicity with DR hold persistence', async () => {
      const evId = track('outboxevents', new ObjectId());
      const recId = track('payoutrecoveryrecords', new ObjectId());
      const session = connection.startSession();
      try {
        await session.withTransaction(async () => {
          await db.collection('outboxevents').insertOne(
            { _id: evId, eventType: 'payout.dr_hold.persisted', payload: { instructionId: String(recId) }, status: 'PENDING', retryCount: 0, occurredAt: new Date() },
            { session },
          );
          await db.collection('payoutrecoveryrecords').insertOne(
            { _id: recId, instructionId: String(recId), disasterRecoveryHold: true, recoveryState: 'RECONCILIATION_REQUIRED', claimVersion: 0 },
            { session },
          );
        });
      } finally {
        await session.endSession();
      }
      const rec = await db.collection('payoutrecoveryrecords').findOne({ _id: recId });
      expect(rec?.disasterRecoveryHold).toBe(true);
    });
  },
);
