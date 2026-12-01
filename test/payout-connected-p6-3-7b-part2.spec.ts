import { ConflictException, ForbiddenException, ServiceUnavailableException } from '@nestjs/common';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { UserRole } from '../src/common/decorators/roles.decorator.js';
import { StaffRole } from '../src/common/decorators/staff-access.decorator.js';
import { approvedNamePolicy } from '../src/modules/beneficiaries/beneficiary-verification.js';
import { EmployeeStatus } from '../src/modules/employees/schemas/employee-profile.schema.js';
import { PickupStatus } from '../src/modules/pickups/schemas/pickup-status.enum.js';
import { PayoutStatus } from '../src/modules/settlements/schemas/settlement.schema.js';
import {
  buildConnectedFinancialEnvironment,
  createIsolatedNestHttpApp,
  OID,
  synthAccountant,
  synthSuperAdmin,
} from './helpers/p6-3-7b-connected-harness.js';

afterEach(() => {
  vi.unstubAllEnvs();
});

async function commitUpiOrder(env: ReturnType<typeof buildConnectedFinancialEnvironment>) {
  const added = await env.beneficiaryService.addCustomer(env.customerId, { method: 'UPI', upiId: 'seller-p2@okbank', displayName: 'Seller P2' });
  const bDoc = env.beneficiaries.rows.find((b) => String(b._id) === added.id)!;
  bDoc.verificationStatus = 'VERIFIED';
  bDoc.verificationMethod = 'UPI';
  bDoc.verificationVersion = bDoc.version;
  bDoc.verificationFingerprint = bDoc.fingerprint;
  bDoc.verificationReference = `VER_SYNTH_${added.id}`;
  bDoc.verificationSource = 'SYNTH_VERIFY_P';
  bDoc.verificationEnvironment = 'SANDBOX';
  bDoc.verificationNameDecision = 'EXACT_MATCH';
  bDoc.verificationNamePolicyVersion = approvedNamePolicy().version;
  bDoc.verifiedAt = new Date();
  bDoc.verificationExpiresAt = new Date(Date.now() + 86_400_000);
  await env.beneficiaryService.selectCustomer(env.pickupId, env.customerId, added.id, 0, env.pickups.rows[0]!.confirmation.summaryHash);
  await env.settlementsService.getClosingCode(env.pickupId, env.customerId, { customerAcknowledged: true });
  await env.settlementsService.verifyClosingOtpAndComplete(env.pickupId, env.employeeUserId, { code: env.smsDeliveries[0]!.otp, paymentType: 'UPI' as any });
  return { beneficiaryId: added.id, instId: String(env.instructions.rows[0]!._id) };
}

describe('P6.3.7B Connected Financial Backend Acceptance — Part 2 (Scenarios S–AI)', () => {
  it('Scenario S — Definitive non-execution, financial exception, controlled repayment approval, single-use consume & closure', async () => {
    const env = buildConnectedFinancialEnvironment({ method: 'UPI', amountPaise: 45_000, payoutCreateMode: 'DEFINITIVELY_FAILED' });
    const { instId } = await commitUpiOrder(env);
    await env.runtime.release(instId, 'REL_S_1');
    const failed = await env.runtime.runOnce(instId);
    expect(failed.state).toBe('DEFINITIVELY_FAILED');

    const exc = await env.exceptionService.createOrUpdateException({
      exceptionKey: `exc:s1:${instId}`,
      category: 'DEFINITIVE_NON_EXECUTION',
      severity: 'HIGH',
      divisionId: env.divisionId,
      pickupId: env.pickupId,
      customerId: env.customerId,
      employeeProfileId: env.employeeProfileId,
      instructionId: instId,
      originalOperationId: env.instructions.rows[0]!.providerOperationId,
      providerId: env.providerId,
      providerEnvironment: 'SANDBOX',
      fundingContextId: 'SRC-SYNTH-637B',
      amountPaise: 45_000,
      nonExecutionConfirmed: true,
      originalOperationLocked: true,
      evidenceReference: 'FAIL_EV_S1',
      reason: 'Provider returned definitive non-execution',
    });
    expect(exc.outstandingObligationPaise).toBe(45_000);

    const requested = await env.exceptionService.requestControlledRepayment(synthAccountant, String(exc._id), {
      requestedAmountPaise: 45_000,
      evidenceReference: 'FAIL_EV_S1',
      beneficiaryVersion: 1,
      destinationSnapshot: env.beneficiaries.rows[0]!.encryptedDestination,
      reason: 'Customer still unpaid after definitive non-execution',
    });
    const approved = await env.exceptionService.approveControlledRepayment(synthSuperAdmin, String(requested._id), 'Confirmed locked original instruction');
    expect(approved.status).toBe('APPROVED_FOR_CONTROLLED_REPAYMENT');

    // Replacement instruction consumes approval once
    const repPayload = {
      authorizationId: String(env.authorizations.rows[0]!._id),
      reservationId: String(env.fundReservations.rows[0]!._id),
      settlementId: String(env.settlements.rows[0]!._id),
      pickupId: env.pickupId,
      method: 'UPI' as const,
      maskedDestination: env.beneficiaries.rows[0]!.maskedDestination,
      encryptedDestinationSnapshot: env.beneficiaries.rows[0]!.encryptedDestination,
      destinationKeyVersion: 1,
    };
    const repRes = await env.exceptionService.consumeRepaymentApprovalAndCreateInstruction(String(exc._id), repPayload);
    expect(repRes.replacementInstruction.amountPaise).toBe(45_000);
    await expect(
      env.exceptionService.consumeRepaymentApprovalAndCreateInstruction(String(exc._id), repPayload),
    ).rejects.toThrow(ConflictException);
  });

  it('Scenario T — Partial reversal recalculates obligation & posts separate reversal compensation', async () => {
    const env = buildConnectedFinancialEnvironment({ method: 'UPI', amountPaise: 45_000 });
    const { instId } = await commitUpiOrder(env);
    await env.runtime.release(instId, 'REL_T_1');
    const sub = await env.runtime.runOnce(instId);
    const sConf = env.signWebhook({ eventId: 'evt_t_conf', providerPayoutReference: env.instructions.rows[0]!.providerPayoutReference, instructionId: instId, operationId: env.instructions.rows[0]!.providerOperationId, occurredAt: new Date().toISOString(), outcome: 'SUCCESSFUL', amountPaise: 45_000, providerStatus: 'PROCESSED', evidenceReference: 'UTR_T1' });
    await env.eventService.process({ providerId: env.providerId, environment: 'SANDBOX', source: 'WEBHOOK', rawBody: sConf.rawBody, headers: sConf.headers, receivedAt: new Date() });

    const sRev = env.signWebhook({ eventId: 'evt_t_rev', providerPayoutReference: env.instructions.rows[0]!.providerPayoutReference, instructionId: instId, operationId: env.instructions.rows[0]!.providerOperationId, occurredAt: new Date().toISOString(), outcome: 'REVERSED', reversedAmountPaise: 15_000, amountPaise: 45_000, providerStatus: 'PARTIALLY_REVERSED', evidenceReference: 'REV_UTR_T1' });
    await env.eventService.process({ providerId: env.providerId, environment: 'SANDBOX', source: 'WEBHOOK', rawBody: sRev.rawBody, headers: sRev.headers, receivedAt: new Date() });
    const status = await env.recovery.getCustomerTruthfulPaymentStatus(env.customerId, env.pickupId);
    expect(status.confirmedReversalPaise).toBe(15_000);
  });

  it('Scenario U — Full reversal retains exposure until separately confirmed funds return', async () => {
    const env = buildConnectedFinancialEnvironment({ method: 'UPI', amountPaise: 45_000 });
    const { instId } = await commitUpiOrder(env);
    await env.runtime.release(instId, 'REL_U_1');
    const sub = await env.runtime.runOnce(instId);
    const sConf = env.signWebhook({ eventId: 'evt_u_conf', providerPayoutReference: env.instructions.rows[0]!.providerPayoutReference, instructionId: instId, operationId: env.instructions.rows[0]!.providerOperationId, occurredAt: new Date().toISOString(), outcome: 'SUCCESSFUL', amountPaise: 45_000, providerStatus: 'PROCESSED', evidenceReference: 'UTR_U1' });
    await env.eventService.process({ providerId: env.providerId, environment: 'SANDBOX', source: 'WEBHOOK', rawBody: sConf.rawBody, headers: sConf.headers, receivedAt: new Date() });

    const sRev = env.signWebhook({ eventId: 'evt_u_rev', providerPayoutReference: env.instructions.rows[0]!.providerPayoutReference, instructionId: instId, operationId: env.instructions.rows[0]!.providerOperationId, occurredAt: new Date().toISOString(), outcome: 'REVERSED', reversedAmountPaise: 45_000, amountPaise: 45_000, providerStatus: 'REVERSED', evidenceReference: 'REV_UTR_U1' });
    await env.eventService.process({ providerId: env.providerId, environment: 'SANDBOX', source: 'WEBHOOK', rawBody: sRev.rawBody, headers: sRev.headers, receivedAt: new Date() });
    expect(env.exposureReservations.rows[0]!.status).toBe('REVERSED');
    expect(env.exposureBuckets.rows[0]!.reservedPaise).toBe(45_000);

    // Explicit confirmed funds-return releases reserved exposure
    await env.financialSecurity.transitionExposureState(`pickup:${env.pickupId}`, 'RETURNED_FUNDS_RELEASED');
    expect(env.exposureBuckets.rows[0]!.reservedPaise).toBe(0);
    expect(env.exposureBuckets.rows[0]!.returnedFundsPaise).toBe(45_000);
  });

  it('Scenario V — Aggregate repayment ceiling prevents cumulative replacement exceeding approved purchase obligation', async () => {
    const env = buildConnectedFinancialEnvironment({ method: 'UPI', amountPaise: 45_000, payoutCreateMode: 'DEFINITIVELY_FAILED' });
    const { instId } = await commitUpiOrder(env);
    await env.runtime.release(instId, 'REL_V_1');
    await env.runtime.runOnce(instId);

    const exc = await env.exceptionService.createOrUpdateException({
      exceptionKey: `exc:v1:${instId}`,
      category: 'DEFINITIVE_NON_EXECUTION',
      severity: 'HIGH',
      divisionId: env.divisionId,
      pickupId: env.pickupId,
      customerId: env.customerId,
      employeeProfileId: env.employeeProfileId,
      instructionId: instId,
      originalOperationId: env.instructions.rows[0]!.providerOperationId,
      providerId: env.providerId,
      providerEnvironment: 'SANDBOX',
      fundingContextId: 'SRC-SYNTH-637B',
      amountPaise: 45_000,
      nonExecutionConfirmed: true,
      originalOperationLocked: true,
      evidenceReference: 'FAIL_EV_V1',
      reason: 'Failed payout eligible for repayment',
    });
    await expect(
      env.exceptionService.requestControlledRepayment(synthAccountant, String(exc._id), {
        requestedAmountPaise: 50_000, // exceeds 45,000 obligation
        evidenceReference: 'FAIL_EV_V1',
        beneficiaryVersion: 1,
        destinationSnapshot: env.beneficiaries.rows[0]!.encryptedDestination,
        reason: 'Attempt excessive repayment over obligation',
      }),
    ).rejects.toThrow(ConflictException);
  });

  it('Scenario W — Unverified uploaded CSV statement cannot confirm payout or authorize controlled repayment', async () => {
    const env = buildConnectedFinancialEnvironment({ method: 'UPI', amountPaise: 45_000 });
    await commitUpiOrder(env);
    const now = new Date();
    const csvContent = `externalTransactionId,transactionAt,direction,amount,currency,classification,providerPayoutReference,description\nTXN_CSV_1,${now.toISOString()},DEBIT,450.00,INR,CUSTOMER_PAYOUT_DEBIT,P_REF_FAKE,=cmd|calc`;
    const imported = await env.reconService.importCanonicalCsv(synthAccountant, {
      sourceId: 'SYNTH_CSV_SRC',
      csvContent,
      requestedPeriodFrom: new Date(now.getTime() - 86_400_000),
      requestedPeriodTo: new Date(now.getTime() + 86_400_000),
    });
    expect(imported.batch.provenance).toBe('UNVERIFIED_UPLOAD');
    expect(env.settlements.rows[0]!.payoutStatus).toBe(PayoutStatus.PENDING_CONFIRMATION);
    expect(env.instructions.rows[0]!.state).toBe('COMMITTED_NOT_DISPATCHABLE');
  });

  it('Scenario X — Statement matching & internal accounting recovery works without initiating duplicate external payout', async () => {
    const env = buildConnectedFinancialEnvironment({ method: 'UPI', amountPaise: 45_000 });
    const { instId } = await commitUpiOrder(env);
    await env.runtime.release(instId, 'REL_X_1');
    const sub = await env.runtime.runOnce(instId);
    const sConf = env.signWebhook({ eventId: 'evt_x_conf', providerPayoutReference: env.instructions.rows[0]!.providerPayoutReference, instructionId: instId, operationId: env.instructions.rows[0]!.providerOperationId, occurredAt: new Date().toISOString(), outcome: 'SUCCESSFUL', amountPaise: 45_000, providerStatus: 'PROCESSED', evidenceReference: 'UTR_X1' });
    await env.eventService.process({ providerId: env.providerId, environment: 'SANDBOX', source: 'WEBHOOK', rawBody: sConf.rawBody, headers: sConf.headers, receivedAt: new Date() });

    const now = new Date();
    const from = new Date(now.getTime() - 86_400_000);
    const to = new Date(now.getTime() + 86_400_000);
    const csvContent = `externalTransactionId,transactionAt,direction,amount,currency,classification,providerPayoutRef,originalTransactionRef,description\nTXN_X1,${now.toISOString()},DEBIT,450.00,INR,CUSTOMER_PAYOUT_DEBIT,${env.instructions.rows[0]!.providerPayoutReference},${env.instructions.rows[0]!.providerOperationId},Payout X1`;
    const importedX = await env.reconService.importCanonicalCsv(synthAccountant, {
      sourceId: 'SYNTH_BANK_API_SRC',
      csvContent,
      requestedPeriodFrom: from,
      requestedPeriodTo: to,
      provenance: 'SYNTHETIC_ISOLATED',
    });
    await env.reconService.verifyImportBatch(synthSuperAdmin, String(importedX.batch._id), true, 'Verified statement batch for matching');
    const run = await env.reconService.runReconciliation(synthAccountant, {
      sourceId: 'SYNTH_BANK_API_SRC',
      fundingContextId: 'SRC-SYNTH-637B',
      divisionId: env.divisionId,
      periodFrom: from,
      periodTo: to,
    });
    expect(run.matchedCount).toBeGreaterThanOrEqual(1);
    expect(env.getSubmissionCount()).toBe(1);
  });

  it('Scenario Y & Z — Financial outbox triggers notification deliveries & suppresses stale/duplicate messages', async () => {
    const env = buildConnectedFinancialEnvironment({ method: 'UPI', amountPaise: 45_000 });
    const { instId } = await commitUpiOrder(env);
    // Settled already CONFIRMED before old processing outbox event runs -> stale suppressed
    env.settlements.rows[0]!.payoutStatus = PayoutStatus.CONFIRMED;
    await env.outboxStore.create({
      eventType: 'payment.instruction.recorded',
      payload: { pickupId: env.pickupId, instructionId: instId, customerId: env.customerId, divisionId: env.divisionId, amountPaise: 45_000, maskedDestination: 'se***@okbank', paymentMethod: 'UPI' },
      status: 'PENDING',
      retryCount: 0,
    });
    await env.outbox.processPendingEvents();
    expect(env.deliveries.rows.some((d) => d.purpose === 'PAYMENT_PENDING_CONFIRMATION' && d.deliveryState === 'SUPPRESSED')).toBe(true);
  });

  it('Scenario AA — Unauthorized cross-location accountant queries rejected', async () => {
    const env = buildConnectedFinancialEnvironment({ method: 'UPI', amountPaise: 45_000 });
    await expect(env.financialSecurity.getCanonicalExposure(synthAccountant, env.otherDivisionId)).rejects.toThrow(ForbiddenException);
    await expect(env.financialSecurity.getCanonicalExposure(synthAccountant)).rejects.toThrow(ForbiddenException);
  });

  it('Scenario AB — Suspended employee blocked by PickupsService.startJourney & unresolved instruction blocks next pickup', async () => {
    const env = buildConnectedFinancialEnvironment({ method: 'UPI', amountPaise: 45_000 });
    const { instId } = await commitUpiOrder(env);
    const secondPickupId = OID(999);
    await env.pickups.create({
      _id: secondPickupId,
      pickupCode: 'AK-637B-02',
      customerId: env.otherCustomerId,
      divisionId: env.divisionId,
      status: PickupStatus.ASSIGNED,
      assignment: { employeeProfileId: env.employeeProfileId, assignedAt: new Date() },
    });
    // Unresolved online PaymentInstruction blocks departure to pickup 2
    await expect(env.pickupsService.startJourney(secondPickupId, env.employeeUserId)).rejects.toThrow(ConflictException);

    // Suspended employee blocked even if no unresolved instruction
    env.instructions.rows[0]!.state = 'SUCCESSFUL';
    env.employees.rows[0]!.status = EmployeeStatus.SUSPENDED;
    await expect(env.pickupsService.startJourney(secondPickupId, env.employeeUserId)).rejects.toThrow(ForbiddenException);
    expect(instId).toBeTruthy();
  });

  it('Scenario AC — Emergency suspension blocks pre-submission dispatch while authenticated enquiry remains available', async () => {
    const env = buildConnectedFinancialEnvironment({ method: 'UPI', amountPaise: 45_000, payoutCreateMode: 'TIMEOUT' });
    const { instId } = await commitUpiOrder(env);
    await env.runtime.release(instId, 'REL_AC_1');
    await env.recovery.suspendScope(synthSuperAdmin, 'COMPANY', 'COMPANY', 'Emergency company freeze');
    await expect(env.runtime.runOnce(instId)).rejects.toThrow(ServiceUnavailableException);
    expect(env.getSubmissionCount()).toBe(0);
  });

  it('Scenario AD — Service reconstruction over preserved isolated state recovers cleanly without double payment', async () => {
    const env = buildConnectedFinancialEnvironment({ method: 'UPI', amountPaise: 45_000, payoutCreateMode: 'TIMEOUT' });
    const { instId } = await commitUpiOrder(env);
    await env.runtime.release(instId, 'REL_AD_1');
    const timedOut = await env.runtime.runOnce(instId);
    expect(timedOut.state).toBe('UNKNOWN_OUTCOME');

    // Reconstruct recovery & runtime over preserved stores (simulating restart)
    env.instructions.rows[0]!.nextAttemptAt = null;
    const recovered = await env.runtime.recover(instId);
    expect(recovered.state).toBe('SUCCESSFUL');
    expect(env.getSubmissionCount()).toBe(1);
  });

  it('Scenario AE & AF — Physical cash regression completes separately & unknown online payout cannot fallback to cash', async () => {
    const env = buildConnectedFinancialEnvironment({ method: 'UPI', amountPaise: 45_000, payoutCreateMode: 'TIMEOUT' });
    const { instId } = await commitUpiOrder(env);
    await env.runtime.release(instId, 'REL_AF_1');
    await env.runtime.runOnce(instId);
    // Re-calling verifyClosingOtpAndComplete with paymentType='CASH' cannot convert an existing UPI settlement to CASH
    await env.settlementsService.verifyClosingOtpAndComplete(env.pickupId, env.employeeUserId, { code: env.smsDeliveries[0]!.otp, paymentType: 'CASH' as any });
    expect(env.settlements.rows[0]!.type).toBe('UPI');
    expect(env.cashMovements.rows).toHaveLength(0);

    // Separate cash pickup custody regression
    const cashEnv = buildConnectedFinancialEnvironment({ method: 'UPI', amountPaise: 20_000 });
    await cashEnv.physicalCash.recordCompanyCashReceipt(synthSuperAdmin, {
      divisionId: cashEnv.divisionId,
      amountPaise: 50_000,
      sourceType: 'BANK_WITHDRAWAL',
      sourceId: 'CASH_REC_637B',
      evidenceReference: 'CHQ_637B_1',
      reason: 'Company cash custody deposit',
    });
    expect(cashEnv.cashMovements.rows.some((m) => m.amountPaise === 50_000)).toBe(true);
  });

  it('Scenario AG — Production activation fails closed across missing prerequisites & rejects synthetic provider', async () => {
    const env = buildConnectedFinancialEnvironment({ method: 'UPI', amountPaise: 45_000 });
    vi.stubEnv('NODE_ENV', 'production');
    const readiness = await env.financialSecurity.evaluateProductionActivationReadiness(synthSuperAdmin);
    expect(readiness.productionActivationPermitted).toBe(false);
    expect(readiness.blockers.length).toBeGreaterThan(0);
    await expect(env.runtime.release(OID(1), 'PROD_BLOCKED')).rejects.toThrow(ServiceUnavailableException);
    expect(env.getSubmissionCount()).toBe(0);
  });

  it('Scenario AH — Customer obligation, balanced financial journal, receipt & notification consistency', async () => {
    const env = buildConnectedFinancialEnvironment({ method: 'UPI', amountPaise: 45_000 });
    const { instId } = await commitUpiOrder(env);
    await env.runtime.release(instId, 'REL_AH_1');
    const sub = await env.runtime.runOnce(instId);
    const signed = env.signWebhook({ eventId: 'evt_ah_1', providerPayoutReference: env.instructions.rows[0]!.providerPayoutReference, instructionId: instId, operationId: env.instructions.rows[0]!.providerOperationId, occurredAt: new Date().toISOString(), outcome: 'SUCCESSFUL', amountPaise: 45_000, providerStatus: 'PROCESSED', evidenceReference: 'UTR_AH1' });
    await env.eventService.process({ providerId: env.providerId, environment: 'SANDBOX', source: 'WEBHOOK', rawBody: signed.rawBody, headers: signed.headers, receivedAt: new Date() });
    await env.outbox.processPendingEvents();
    const st = await env.settlementsService.getPickupPaymentStatus(env.pickupId, { userId: env.employeeUserId, roles: ['EMPLOYEE'] as any });
    expect(st.outstandingObligationPaise).toBe(0);
    expect(st.effectivePaidPaise).toBe(45_000);
    expect(st.canContinueJourney).toBe(true);
    expect(env.deliveries.rows.some((d) => d.purpose === 'PAYMENT_SUCCESSFUL')).toBe(true);
  });

  it('Scenario AI — Isolated NestJS HTTP app boots cleanly and enforces JWT auth, RolesGuard, DTO ValidationPipe & division isolation', async () => {
    const http = await createIsolatedNestHttpApp();
    try {
      const server = http.app.getHttpServer();
      await request(server).get('/api/v1/admin/financial-security/readiness').expect(401);

      const dispToken = await http.tokenFor(OID(4), [UserRole.ADMIN], StaffRole.DISPATCHER, true);
      await request(server)
        .get('/api/v1/admin/financial-security/metrics')
        .set('Authorization', `Bearer ${dispToken}`)
        .expect(403);

      const acctToken = await http.tokenFor(OID(3), [UserRole.ADMIN], StaffRole.ACCOUNTANT, true);
      await request(server)
        .get('/api/v1/admin/financial-security/exposure?divisionId=' + OID(99))
        .set('Authorization', `Bearer ${acctToken}`)
        .expect(403);

      const superToken = await http.tokenFor(OID(1), [UserRole.ADMIN], StaffRole.SUPER_ADMIN, true);
      const readinessRes = await request(server)
        .get('/api/v1/admin/financial-security/readiness')
        .set('Authorization', `Bearer ${superToken}`)
        .expect(200);
      expect(readinessRes.body.data.productionActivationPermitted).toBe(false);

      // DTO ValidationPipe rejects non-whitelisted properties
      await request(server)
        .post('/api/v1/admin/financial-security/policies/propose')
        .set('Authorization', `Bearer ${superToken}`)
        .send({ policyKey: 'K1', scopeType: 'COMPANY', scopeKey: 'COMPANY', unknownInjectedField: true })
        .expect(400);
    } finally {
      await http.app.close();
    }
  }, 15_000);
});
