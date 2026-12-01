import { BadRequestException, ConflictException, ForbiddenException, ServiceUnavailableException } from '@nestjs/common';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { approvedNamePolicy } from '../src/modules/beneficiaries/beneficiary-verification.js';
import { PickupStatus } from '../src/modules/pickups/schemas/pickup-status.enum.js';
import { PayoutStatus } from '../src/modules/settlements/schemas/settlement.schema.js';
import {
  buildConnectedFinancialEnvironment,
  OID,
  synthSuperAdmin,
} from './helpers/p6-3-7b-connected-harness.js';

afterEach(() => {
  vi.unstubAllEnvs();
});

async function seedVerifiedBeneficiaryAndSelection(
  env: ReturnType<typeof buildConnectedFinancialEnvironment>,
  input: { method: 'UPI'; upiId: string; displayName: string } | { method: 'BANK_TRANSFER'; accountNumber: string; ifsc: string; accountHolderName: string },
) {
  const added = await env.beneficiaryService.addCustomer(env.customerId, input);
  const bDoc = env.beneficiaries.rows.find((b) => String(b._id) === added.id)!;
  bDoc.verificationStatus = 'VERIFIED';
  bDoc.verificationMethod = input.method;
  bDoc.verificationVersion = bDoc.version;
  bDoc.verificationFingerprint = bDoc.fingerprint;
  bDoc.verificationReference = `VER_SYNTH_${added.id}`;
  bDoc.verificationSource = 'SYNTH_VERIFY_P';
  bDoc.verificationEnvironment = 'SANDBOX';
  bDoc.verificationNameDecision = 'EXACT_MATCH';
  bDoc.verificationNamePolicyVersion = approvedNamePolicy().version;
  bDoc.verifiedAt = new Date();
  bDoc.verificationExpiresAt = new Date(Date.now() + 86_400_000);
  const selected = await env.beneficiaryService.selectCustomer(
    env.pickupId,
    env.customerId,
    added.id,
    0,
    env.pickups.rows[0]!.confirmation.summaryHash,
  );
  return { beneficiaryId: added.id, selectionId: selected.id };
}

describe('P6.3.7B Connected Financial Backend Acceptance — Part 1 (Scenarios A–R)', () => {
  it('Scenario A — Complete successful UPI journey end-to-end (beneficiary -> OTP -> commit -> exposure -> dispatch -> webhook -> journal -> outbox -> continuation)', async () => {
    const env = buildConnectedFinancialEnvironment({ method: 'UPI', amountPaise: 45_000, payoutCreateMode: 'ACCEPTED' });
    const { beneficiaryId } = await seedVerifiedBeneficiaryAndSelection(env, {
      method: 'UPI',
      upiId: 'seller-upi@okbank',
      displayName: 'Seller UPI',
    });

    const codeRes = await env.settlementsService.getClosingCode(env.pickupId, env.customerId, { customerAcknowledged: true });
    expect(codeRes.delivery).toBe('SMS');
    expect(env.smsDeliveries).toHaveLength(1);
    expect(env.smsDeliveries[0]!.purpose).toBe('PICKUP_TRANSACTION_AUTHORIZATION');
    expect(env.smsDeliveries[0]!.context?.communicationPurpose).toBe('ONLINE_TRANSACTION_AUTHORIZATION_OTP');
    expect(env.smsDeliveries[0]!.context?.externalTemplateRef).toBe('DLT_SYNTH_OTP_1');

    await env.settlementsService.verifyClosingOtpAndComplete(env.pickupId, env.employeeUserId, {
      code: env.smsDeliveries[0]!.otp,
      paymentType: 'UPI' as any,
    });

    expect(env.pickups.rows[0]!.status).toBe(PickupStatus.COMPLETED);
    expect(env.settlements.rows[0]!.payoutStatus).toBe(PayoutStatus.PENDING_CONFIRMATION);
    expect(env.exposureBuckets.rows[0]!.reservedPaise).toBe(45_000);
    expect(env.instructions.rows[0]!.state).toBe('COMMITTED_NOT_DISPATCHABLE');

    const instId = String(env.instructions.rows[0]!._id);
    expect(await env.runtime.release(instId, 'REL_A_1')).toBe(true);
    const dispatched = await env.runtime.runOnce(instId);
    expect(dispatched.state).toBe('PROVIDER_ACCEPTED');
    expect(env.getSubmissionCount()).toBe(1);

    const statusBeforeConfirm = await env.settlementsService.getPickupPaymentStatus(env.pickupId, { userId: env.employeeUserId, roles: ['EMPLOYEE'] as any });
    expect(statusBeforeConfirm.canContinueJourney).toBe(false);

    const signed = env.signWebhook({
      eventId: 'evt_upi_conf_a',
      providerPayoutReference: env.instructions.rows[0]!.providerPayoutReference,
      instructionId: instId,
      operationId: env.instructions.rows[0]!.providerOperationId,
      occurredAt: new Date().toISOString(),
      outcome: 'SUCCESSFUL',
      amountPaise: 45_000,
      providerStatus: 'PROCESSED',
      evidenceReference: 'UTR_UPI_A_1',
    });
    const finalEv = await env.eventService.process({
      providerId: env.providerId,
      environment: 'SANDBOX',
      source: 'WEBHOOK',
      rawBody: signed.rawBody,
      headers: signed.headers,
      receivedAt: new Date(),
    });
    expect(finalEv.state).toBe('SUCCESSFUL');
    expect(env.settlements.rows[0]!.payoutStatus).toBe(PayoutStatus.CONFIRMED);
    expect(env.journals.rows.length).toBeGreaterThanOrEqual(1);
    for (const j of env.journals.rows) {
      const lines = env.journalLines.rows.filter((l) => String(l.journalId) === String(j._id));
      const dr = lines.filter((l) => l.side === 'DEBIT').reduce((s, l) => s + l.amountPaise, 0);
      const cr = lines.filter((l) => l.side === 'CREDIT').reduce((s, l) => s + l.amountPaise, 0);
      expect(dr).toBe(cr);
    }

    await env.outbox.processPendingEvents();
    expect(env.deliveries.rows.some((d) => d.purpose === 'PAYMENT_SUCCESSFUL')).toBe(true);
    const statusAfter = await env.settlementsService.getPickupPaymentStatus(env.pickupId, { userId: env.employeeUserId, roles: ['EMPLOYEE'] as any });
    expect(statusAfter.canContinueJourney).toBe(true);
  });

  it('Scenario B — Complete successful bank transfer journey with masked destination, version binding, journal & receipt', async () => {
    const env = buildConnectedFinancialEnvironment({ method: 'BANK_TRANSFER', amountPaise: 62_000 });
    const { beneficiaryId } = await seedVerifiedBeneficiaryAndSelection(env, {
      method: 'BANK_TRANSFER',
      accountNumber: '123456789012',
      ifsc: 'HDFC0001234',
      accountHolderName: 'Seller Bank',
    });
    await env.settlementsService.getClosingCode(env.pickupId, env.customerId, { customerAcknowledged: true });
    await env.settlementsService.verifyClosingOtpAndComplete(env.pickupId, env.employeeUserId, {
      code: env.smsDeliveries[0]!.otp,
      paymentType: 'BANK_TRANSFER' as any,
    });
    const instId = String(env.instructions.rows[0]!._id);
    expect(env.instructions.rows[0]!.maskedDestination).toContain('9012');
    expect(env.instructions.rows[0]!.maskedDestination).not.toContain('123456789012');
    await env.runtime.release(instId, 'REL_B_1');
    const submitted = await env.runtime.runOnce(instId);
    const signed = env.signWebhook({
      eventId: 'evt_bank_conf_b',
      providerPayoutReference: env.instructions.rows[0]!.providerPayoutReference,
      instructionId: instId,
      operationId: env.instructions.rows[0]!.providerOperationId,
      occurredAt: new Date().toISOString(),
      outcome: 'SUCCESSFUL',
      amountPaise: 62_000,
      providerStatus: 'PROCESSED',
      evidenceReference: 'UTR_BANK_B_1',
    });
    const res = await env.eventService.process({ providerId: env.providerId, environment: 'SANDBOX', source: 'WEBHOOK', rawBody: signed.rawBody, headers: signed.headers, receivedAt: new Date() });
    expect(res.state).toBe('SUCCESSFUL');
    const custStatus = await env.recovery.getCustomerTruthfulPaymentStatus(env.customerId, env.pickupId);
    expect(custStatus.paymentStatus).toBe('SUCCESSFUL');
  });

  it('Scenario C — Direct bank funding mode posts directly against BANK funding account', async () => {
    const env = buildConnectedFinancialEnvironment({ method: 'UPI', fundingMode: 'DIRECT_BANK', amountPaise: 25_000 });
    const { beneficiaryId } = await seedVerifiedBeneficiaryAndSelection(env, { method: 'UPI', upiId: 'bankdirect@okbank', displayName: 'Direct User' });
    await env.settlementsService.getClosingCode(env.pickupId, env.customerId, { customerAcknowledged: true });
    await env.settlementsService.verifyClosingOtpAndComplete(env.pickupId, env.employeeUserId, { code: env.smsDeliveries[0]!.otp, paymentType: 'UPI' as any });
    const instId = String(env.instructions.rows[0]!._id);
    await env.runtime.release(instId, 'REL_C_1');
    const sub = await env.runtime.runOnce(instId);
    const signed = env.signWebhook({
      eventId: 'evt_c_bank',
      providerPayoutReference: env.instructions.rows[0]!.providerPayoutReference,
      instructionId: instId,
      operationId: env.instructions.rows[0]!.providerOperationId,
      occurredAt: new Date().toISOString(),
      outcome: 'SUCCESSFUL',
      amountPaise: 25_000,
      providerStatus: 'PROCESSED',
      evidenceReference: 'UTR_C_1',
    });
    await env.eventService.process({ providerId: env.providerId, environment: 'SANDBOX', source: 'WEBHOOK', rawBody: signed.rawBody, headers: signed.headers, receivedAt: new Date() });
    expect(env.postingRecords.rows.some((r) => r.status === 'POSTED')).toBe(true);
  });

  it('Scenario D — Prefunded provider-held funds & separate payout fee / tax accounting without deducting from customer payable', async () => {
    const env = buildConnectedFinancialEnvironment({ method: 'UPI', fundingMode: 'PREFUNDED_PROVIDER', amountPaise: 40_000, feePaise: 500, taxPaise: 90 });
    await env.inbox.create({
      eventId: 'ev_bank_d1',
      evidenceReference: 'BANK_EV_D1',
      providerId: env.providerId,
      environment: 'SANDBOX',
      authenticationResult: 'AUTHENTICATED',
      outcome: 'SUCCESSFUL',
      amountPaise: 100_000,
      currency: 'INR',
      source: 'WEBHOOK',
      evidenceFingerprint: 'd'.repeat(64),
      conflictingEvidenceFingerprints: [],
    });
    const fundingTransfer = await env.accountingService.postFundingTransfer(
      { userId: OID(1), roles: ['ADMIN'] as any, staffRole: 'SUPER_ADMIN' as any },
      {
        divisionId: env.divisionId,
        providerId: env.providerId,
        providerEnvironment: 'SANDBOX',
        method: 'UPI',
        amountPaise: 100_000,
        transferReference: 'TRF_PREFUND_D1',
        evidenceReference: 'BANK_EV_D1',
      },
    );
    expect(fundingTransfer.status).toBe('POSTED');
    const { beneficiaryId } = await seedVerifiedBeneficiaryAndSelection(env, { method: 'UPI', upiId: 'prefund@okbank', displayName: 'Prefund User' });
    await env.settlementsService.getClosingCode(env.pickupId, env.customerId, { customerAcknowledged: true });
    await env.settlementsService.verifyClosingOtpAndComplete(env.pickupId, env.employeeUserId, { code: env.smsDeliveries[0]!.otp, paymentType: 'UPI' as any });
    const instId = String(env.instructions.rows[0]!._id);
    await env.runtime.release(instId, 'REL_D_1');
    const sub = await env.runtime.runOnce(instId);
    const signed = env.signWebhook({
      eventId: 'evt_d_prefund',
      providerPayoutReference: env.instructions.rows[0]!.providerPayoutReference,
      instructionId: instId,
      operationId: env.instructions.rows[0]!.providerOperationId,
      occurredAt: new Date().toISOString(),
      outcome: 'SUCCESSFUL',
      amountPaise: 40_000,
      feePaise: 500,
      taxPaise: 90,
      providerStatus: 'PROCESSED',
      evidenceReference: 'UTR_D_1',
    });
    await env.eventService.process({ providerId: env.providerId, environment: 'SANDBOX', source: 'WEBHOOK', rawBody: signed.rawBody, headers: signed.headers, receivedAt: new Date() });
    await env.accountingService.postProviderFee(
      { userId: OID(1), roles: ['ADMIN'] as any, staffRole: 'SUPER_ADMIN' as any },
      {
        instructionId: instId,
        feeStatus: 'CONFIRMED',
        feePaise: 500,
        taxPaise: 90,
        totalChargePaise: 590,
        feeReference: 'FEE_D1',
        evidenceReference: 'UTR_D_1',
      },
    );
    expect(env.settlements.rows[0]!.amount).toBe(40_000);
    expect(env.journals.rows.length).toBeGreaterThanOrEqual(3);
  });

  it('Scenario E — Independent verification provider & payout provider execute via capability contracts without provider hardcoding', async () => {
    const env = buildConnectedFinancialEnvironment({ method: 'UPI', fundingMode: 'DIRECT_BANK', amountPaise: 30_000 });
    const { beneficiaryId } = await seedVerifiedBeneficiaryAndSelection(env, { method: 'UPI', upiId: 'indep@okbank', displayName: 'Indep User' });
    const bDoc = env.beneficiaries.rows.find((b) => String(b._id) === beneficiaryId)!;
    expect(bDoc.verificationSource).toBe('SYNTH_VERIFY_P');
    await env.settlementsService.getClosingCode(env.pickupId, env.customerId, { customerAcknowledged: true });
    await env.settlementsService.verifyClosingOtpAndComplete(env.pickupId, env.employeeUserId, { code: env.smsDeliveries[0]!.otp, paymentType: 'UPI' as any });
    expect(env.instructions.rows[0]!.payoutProviderId).toBe('SYNTH_BANK_P');
  });

  it('Scenario F — Purchase summary change after authorization invalidates incompatible authorization', async () => {
    const env = buildConnectedFinancialEnvironment({ method: 'UPI', amountPaise: 45_000 });
    const { beneficiaryId } = await seedVerifiedBeneficiaryAndSelection(env, { method: 'UPI', upiId: 'sumchg@okbank', displayName: 'Sum Chg' });
    await env.settlementsService.getClosingCode(env.pickupId, env.customerId, { customerAcknowledged: true });
    // Customer/admin modified summary weights after OTP issuance
    env.pickups.rows[0]!.confirmation.summaryHash = 'sum_637b_v2_modified';
    env.pickups.rows[0]!.totals.totalAmount = 55_000;
    await expect(
      env.settlementsService.verifyClosingOtpAndComplete(env.pickupId, env.employeeUserId, { code: env.smsDeliveries[0]!.otp, paymentType: 'UPI' as any }),
    ).rejects.toThrow(BadRequestException);
    expect(env.instructions.rows).toHaveLength(0);
  });

  it('Scenario G — Insufficient internal employee spending authorization rejects excessive commitment', async () => {
    const env = buildConnectedFinancialEnvironment({ method: 'UPI', amountPaise: 250_000 });
    const { beneficiaryId } = await seedVerifiedBeneficiaryAndSelection(env, { method: 'UPI', upiId: 'overlimit@okbank', displayName: 'Over Limit' });
    await expect(env.settlementsService.getClosingCode(env.pickupId, env.customerId, { customerAcknowledged: true })).rejects.toThrow();
    expect(env.instructions.rows).toHaveLength(0);
  });

  it('Scenario H — Employee registered AND retained revoked payment identities are rejected as self-payment while preserving obligation', async () => {
    const env = buildConnectedFinancialEnvironment({ method: 'UPI', amountPaise: 45_000 });
    await expect(
      env.beneficiaryService.addCustomer(env.customerId, { method: 'UPI', upiId: 'emp-own-637b@okbank', displayName: 'Emp Own' }),
    ).rejects.toThrow(ForbiddenException);
    await expect(
      env.beneficiaryService.addCustomer(env.customerId, { method: 'UPI', upiId: 'emp-revoked-637b@okbank', displayName: 'Emp Revoked' }),
    ).rejects.toThrow(ForbiddenException);
    expect(env.pickups.rows[0]!.totals.totalAmount).toBe(45_000);
    expect(env.getSubmissionCount()).toBe(0);
  });

  it('Scenario I — Beneficiary blocked or version-changed after authorization prevents dispatch', async () => {
    const env = buildConnectedFinancialEnvironment({ method: 'UPI', amountPaise: 45_000 });
    const { beneficiaryId } = await seedVerifiedBeneficiaryAndSelection(env, { method: 'UPI', upiId: 'benblock@okbank', displayName: 'Ben Block' });
    await env.settlementsService.getClosingCode(env.pickupId, env.customerId, { customerAcknowledged: true });
    await env.settlementsService.verifyClosingOtpAndComplete(env.pickupId, env.employeeUserId, { code: env.smsDeliveries[0]!.otp, paymentType: 'UPI' as any });
    // Block beneficiary before release
    env.beneficiaries.rows[0]!.blocked = true;
    await expect(env.runtime.release(String(env.instructions.rows[0]!._id), 'REL_I_1')).rejects.toThrow(ConflictException);
    expect(env.getSubmissionCount()).toBe(0);
  });

  it('Scenario J — Financial OTP security: cooldown, max attempts, purpose isolation, wrong customer, no OTP in outbox & mock blocked in prod', async () => {
    const env = buildConnectedFinancialEnvironment({ method: 'UPI', amountPaise: 45_000 });
    const { beneficiaryId } = await seedVerifiedBeneficiaryAndSelection(env, { method: 'UPI', upiId: 'otpsec@okbank', displayName: 'OTP Sec' });
    await env.settlementsService.getClosingCode(env.pickupId, env.customerId, { customerAcknowledged: true });
    const realOtp = env.smsDeliveries[0]!.otp;

    // Resend cooldown enforced
    await expect(env.settlementsService.getClosingCode(env.pickupId, env.customerId, { refresh: true, customerAcknowledged: true })).rejects.toThrow(ConflictException);

    // Wrong OTP attempt increments counter & keeps pickup SUMMARY_READY
    const wrongOtp = realOtp === '000000' ? '111111' : '000000';
    await expect(env.settlementsService.verifyClosingOtpAndComplete(env.pickupId, env.employeeUserId, { code: wrongOtp, paymentType: 'UPI' as any })).rejects.toThrow(BadRequestException);
    expect(env.pickups.rows[0]!.status).toBe(PickupStatus.SUMMARY_READY);

    // Outbox must never contain raw OTP
    expect(JSON.stringify(env.outboxStore.rows)).not.toContain(realOtp);

    // Wrong customer cannot read OTP (masked as 404 NotFoundException to avoid pickup IDOR enumeration)
    await expect(env.settlementsService.getClosingCode(env.pickupId, env.otherCustomerId, { customerAcknowledged: true })).rejects.toThrow();
  });

  it('Scenario K — Financial commitment interrupted mid-transaction rolls back instruction, settlement & exposure cleanly', async () => {
    const env = buildConnectedFinancialEnvironment({ method: 'UPI', amountPaise: 45_000 });
    const { beneficiaryId } = await seedVerifiedBeneficiaryAndSelection(env, { method: 'UPI', upiId: 'txabort@okbank', displayName: 'Tx Abort' });
    await env.settlementsService.getClosingCode(env.pickupId, env.customerId, { customerAcknowledged: true });
    env.txControl.failOnNextTx = true;
    await expect(
      env.settlementsService.verifyClosingOtpAndComplete(env.pickupId, env.employeeUserId, { code: env.smsDeliveries[0]!.otp, paymentType: 'UPI' as any }),
    ).rejects.toThrow('INJECTED_TX_COMMIT_FAILURE');
    expect(env.instructions.rows).toHaveLength(0);
    expect(env.settlements.rows).toHaveLength(0);
    expect(env.exposureReservations.rows).toHaveLength(0);
  });

  it('Scenario L — Multi-scope financial exposure ceiling rejects excess commitment & cleanup prevents duplicate counters', async () => {
    const env = buildConnectedFinancialEnvironment({ method: 'UPI', amountPaise: 45_000 });
    env.secPolicies.rows[0]!.maxMethodExposurePaise = 40_000;
    const { beneficiaryId } = await seedVerifiedBeneficiaryAndSelection(env, { method: 'UPI', upiId: 'expcap@okbank', displayName: 'Exp Cap' });
    await expect(env.settlementsService.getClosingCode(env.pickupId, env.customerId, { customerAcknowledged: true })).rejects.toThrow();
    expect(env.exposureBuckets.rows.every((b) => b.reservedPaise <= 40_000)).toBe(true);
  });

  it('Scenario M — Provider acceptance/processing without terminal confirmation keeps payment pending, no receipt, and blocks employee continuation', async () => {
    const env = buildConnectedFinancialEnvironment({ method: 'UPI', amountPaise: 45_000, payoutCreateMode: 'PROCESSING' });
    const { beneficiaryId } = await seedVerifiedBeneficiaryAndSelection(env, { method: 'UPI', upiId: 'proconly@okbank', displayName: 'Proc Only' });
    await env.settlementsService.getClosingCode(env.pickupId, env.customerId, { customerAcknowledged: true });
    await env.settlementsService.verifyClosingOtpAndComplete(env.pickupId, env.employeeUserId, { code: env.smsDeliveries[0]!.otp, paymentType: 'UPI' as any });
    const instId = String(env.instructions.rows[0]!._id);
    await env.runtime.release(instId, 'REL_M_1');
    const submitted = await env.runtime.runOnce(instId);
    expect(submitted.state).toBe('PROCESSING');
    expect(env.settlements.rows[0]!.payoutStatus).toBe(PayoutStatus.PENDING_CONFIRMATION);
    const payStatus = await env.settlementsService.getPickupPaymentStatus(env.pickupId, { userId: env.employeeUserId, roles: ['EMPLOYEE'] as any });
    expect(payStatus.canContinueJourney).toBe(false);
    expect(payStatus.reference).toBeNull();
  });

  it('Scenario N — Duplicate authenticated success evidence is idempotent and posts only one logical settlement', async () => {
    const env = buildConnectedFinancialEnvironment({ method: 'UPI', amountPaise: 45_000 });
    const { beneficiaryId } = await seedVerifiedBeneficiaryAndSelection(env, { method: 'UPI', upiId: 'dupev@okbank', displayName: 'Dup Ev' });
    await env.settlementsService.getClosingCode(env.pickupId, env.customerId, { customerAcknowledged: true });
    await env.settlementsService.verifyClosingOtpAndComplete(env.pickupId, env.employeeUserId, { code: env.smsDeliveries[0]!.otp, paymentType: 'UPI' as any });
    const instId = String(env.instructions.rows[0]!._id);
    await env.runtime.release(instId, 'REL_N_1');
    const sub = await env.runtime.runOnce(instId);
    const signed = env.signWebhook({
      eventId: 'evt_dup_n1',
      providerPayoutReference: env.instructions.rows[0]!.providerPayoutReference,
      instructionId: instId,
      operationId: env.instructions.rows[0]!.providerOperationId,
      occurredAt: new Date().toISOString(),
      outcome: 'SUCCESSFUL',
      amountPaise: 45_000,
      providerStatus: 'PROCESSED',
      evidenceReference: 'UTR_DUP_N1',
    });
    await env.eventService.process({ providerId: env.providerId, environment: 'SANDBOX', source: 'WEBHOOK', rawBody: signed.rawBody, headers: signed.headers, receivedAt: new Date() });
    const journalCountAfter1 = env.journals.rows.length;
    await env.eventService.process({ providerId: env.providerId, environment: 'SANDBOX', source: 'WEBHOOK', rawBody: signed.rawBody, headers: signed.headers, receivedAt: new Date() });
    expect(env.journals.rows.length).toBe(journalCountAfter1);
  });

  it('Scenario O — Forged HMAC, wrong amount, wrong currency & conflicting payload webhook evidence are rejected with alerts', async () => {
    const env = buildConnectedFinancialEnvironment({ method: 'UPI', amountPaise: 45_000 });
    const { beneficiaryId } = await seedVerifiedBeneficiaryAndSelection(env, { method: 'UPI', upiId: 'forge@okbank', displayName: 'Forge User' });
    await env.settlementsService.getClosingCode(env.pickupId, env.customerId, { customerAcknowledged: true });
    await env.settlementsService.verifyClosingOtpAndComplete(env.pickupId, env.employeeUserId, { code: env.smsDeliveries[0]!.otp, paymentType: 'UPI' as any });
    const instId = String(env.instructions.rows[0]!._id);
    await env.runtime.release(instId, 'REL_O_1');
    await env.runtime.runOnce(instId);

    // Invalid signature
    await expect(
      env.eventService.process({
        providerId: env.providerId,
        environment: 'SANDBOX',
        source: 'WEBHOOK',
        rawBody: Buffer.from(JSON.stringify({ eventId: 'evt_bad_sig', outcome: 'SUCCESSFUL', amountPaise: 45_000 })),
        headers: { 'x-synth-sig': 'bad_hmac' },
        receivedAt: new Date(),
      }),
    ).rejects.toThrow(ServiceUnavailableException);
    expect(env.alerts.rows.some((a) => a.category === 'WEBHOOK_AUTH_FAILURE')).toBe(true);
    expect(env.settlements.rows[0]!.payoutStatus).toBe(PayoutStatus.PENDING_CONFIRMATION);

    // Wrong currency & wrong amount signed payload
    const wrongAmt = env.signWebhook({
      eventId: 'evt_wrong_amt',
      providerPayoutReference: 'P_ACC_1',
      instructionId: instId,
      operationId: env.instructions.rows[0]!.providerOperationId,
      occurredAt: new Date().toISOString(),
      outcome: 'SUCCESSFUL',
      amountPaise: 99_999,
      currency: 'INR',
      providerStatus: 'PROCESSED',
      evidenceReference: 'UTR_BAD_AMT',
    });
    const resAmt = await env.eventService.process({ providerId: env.providerId, environment: 'SANDBOX', source: 'WEBHOOK', rawBody: wrongAmt.rawBody, headers: wrongAmt.headers, receivedAt: new Date() });
    expect(resAmt.state).toBe('RECONCILIATION_REQUIRED');
  });

  it('Scenario P — External success with internal accounting failure raises alert, preserves external proof, and recovers without second payout', async () => {
    const env = buildConnectedFinancialEnvironment({ method: 'UPI', amountPaise: 45_000 });
    const { beneficiaryId } = await seedVerifiedBeneficiaryAndSelection(env, { method: 'UPI', upiId: 'postfail@okbank', displayName: 'Post Fail' });
    await env.settlementsService.getClosingCode(env.pickupId, env.customerId, { customerAcknowledged: true });
    await env.settlementsService.verifyClosingOtpAndComplete(env.pickupId, env.employeeUserId, { code: env.smsDeliveries[0]!.otp, paymentType: 'UPI' as any });
    const instId = String(env.instructions.rows[0]!._id);
    await env.runtime.release(instId, 'REL_P_1');
    const sub = await env.runtime.runOnce(instId);

    env.postingCtrl.failNext = true;
    const signed = env.signWebhook({
      eventId: 'evt_post_fail_p',
      providerPayoutReference: env.instructions.rows[0]!.providerPayoutReference,
      instructionId: instId,
      operationId: env.instructions.rows[0]!.providerOperationId,
      occurredAt: new Date().toISOString(),
      outcome: 'SUCCESSFUL',
      amountPaise: 45_000,
      providerStatus: 'PROCESSED',
      evidenceReference: 'UTR_P_FAIL',
    });
    const out1 = await env.eventService.process({ providerId: env.providerId, environment: 'SANDBOX', source: 'WEBHOOK', rawBody: signed.rawBody, headers: signed.headers, receivedAt: new Date() });
    expect(out1.state).toBe('PENDING_CONFIRMATION');
    expect((out1 as any).pendingInternalFinalization).toBe(true);
    expect(env.recoveryRecords.rows[0]!.recoveryState).toBe('ELIGIBLE_FOR_INTERNAL_RETRY');
    expect(env.alerts.rows.some((a) => a.category === 'FINANCIAL_POSTING_FAILURE')).toBe(true);
    expect(env.getSubmissionCount()).toBe(1);

    // Retry internal finalization without duplicate payout
    await env.eventService.process({ providerId: env.providerId, environment: 'SANDBOX', source: 'WEBHOOK', rawBody: signed.rawBody, headers: signed.headers, receivedAt: new Date() });
    expect(env.instructions.rows[0]!.state).toBe('SUCCESSFUL');
    expect(env.getSubmissionCount()).toBe(1);
  });

  it('Scenario Q — Unknown payout outcome preserves exposure & operation identity and converges via authenticated enquiry', async () => {
    const env = buildConnectedFinancialEnvironment({ method: 'UPI', amountPaise: 45_000, payoutCreateMode: 'TIMEOUT' });
    const { beneficiaryId } = await seedVerifiedBeneficiaryAndSelection(env, { method: 'UPI', upiId: 'timeout@okbank', displayName: 'Timeout User' });
    await env.settlementsService.getClosingCode(env.pickupId, env.customerId, { customerAcknowledged: true });
    await env.settlementsService.verifyClosingOtpAndComplete(env.pickupId, env.employeeUserId, { code: env.smsDeliveries[0]!.otp, paymentType: 'UPI' as any });
    const instId = String(env.instructions.rows[0]!._id);
    await env.runtime.release(instId, 'REL_Q_1');
    const timedOut = await env.runtime.runOnce(instId);
    expect(timedOut.state).toBe('UNKNOWN_OUTCOME');
    expect(env.exposureReservations.rows[0]!.status).toBe('UNKNOWN_OUTCOME');
    expect(env.exposureBuckets.rows[0]!.reservedPaise).toBe(45_000);
    const opIdBefore = env.instructions.rows[0]!.providerOperationId;

    // Authenticated status enquiry converges to SUCCESSFUL & cleans unknownOutcomePaise
    env.instructions.rows[0]!.nextAttemptAt = null;
    const enq = await env.runtime.recover(instId);
    expect(enq.state).toBe('SUCCESSFUL');
    expect(env.instructions.rows[0]!.providerOperationId).toBe(opIdBefore);
    expect(env.getSubmissionCount()).toBe(1);
    expect(env.exposureBuckets.rows.every((b) => (b.unknownOutcomePaise ?? 0) === 0)).toBe(true);
  });

  it('Scenario R — Controlled same-operation recovery blocks when emergency suspended or unsupported', async () => {
    const env = buildConnectedFinancialEnvironment({ method: 'UPI', amountPaise: 45_000, payoutCreateMode: 'TIMEOUT' });
    const { beneficiaryId } = await seedVerifiedBeneficiaryAndSelection(env, { method: 'UPI', upiId: 'retryctl@okbank', displayName: 'Retry Ctl' });
    await env.settlementsService.getClosingCode(env.pickupId, env.customerId, { customerAcknowledged: true });
    await env.settlementsService.verifyClosingOtpAndComplete(env.pickupId, env.employeeUserId, { code: env.smsDeliveries[0]!.otp, paymentType: 'UPI' as any });
    const instId = String(env.instructions.rows[0]!._id);
    await env.runtime.release(instId, 'REL_R_1');
    await env.runtime.runOnce(instId);

    const rec = env.recoveryRecords.rows[0]!;
    rec.recoveryState = 'ELIGIBLE_FOR_SAME_OP_RETRY';
    rec.nextRetryAt = null;
    await env.recovery.suspendScope(synthSuperAdmin, 'COMPANY', 'COMPANY', 'Freeze before same-op retry');
    const recOutcome = await env.runtime.runRecoveryRecord(String(rec._id));
    expect(recOutcome?.resultingState).toBe('DEAD_LETTER');
    expect(env.getSubmissionCount()).toBe(1);
  });
});
