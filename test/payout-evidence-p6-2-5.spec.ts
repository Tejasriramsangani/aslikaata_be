import { describe, expect, it, vi } from 'vitest';
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { ProviderPayoutEvidenceVerifier, type ProviderPayoutEvidenceAdapter } from '../src/modules/payment-authorization/payout-evidence-verifier.js';
import { AdminPayoutEnquiryController, PayoutEvidenceWebhookController } from '../src/modules/payment-authorization/payout-evidence.controller.js';
import type { AuthenticatedPayoutEvent, PayoutEvidenceEnvelope } from '../src/modules/payment-authorization/payout-execution.js';

const normalized: AuthenticatedPayoutEvent = {
  eventId: 'evt-1', providerId: 'bank-adapter', providerEnvironment: 'SANDBOX', source: 'WEBHOOK',
  fundingContextId: 'funding-sandbox-1', evidenceFingerprint: createHash('sha256').update(Buffer.from('{"amount":7500}')).digest('hex'), providerStatus: 'COMPLETED',
  instructionId: 'instruction-1', providerPayoutReference: 'pay-1', operationId: 'operation-1',
  paymentMethod: 'UPI', authenticationMethod: 'DOCUMENTED_SIGNATURE', outcome: 'SUCCESSFUL',
  amountPaise: 7500, currency: 'INR', evidenceReference: 'receipt-1', occurredAt: new Date('2026-02-01T10:00:00Z'),
};
const envelope: PayoutEvidenceEnvelope = {
  providerId: 'bank-adapter', environment: 'SANDBOX', source: 'WEBHOOK', rawBody: Buffer.from('{"amount":7500}'),
  headers: { 'x-provider-signature': 'secret-signature-not-logged' }, receivedAt: new Date(),
};

describe('P6.2.5 provider-independent evidence boundary', () => {
  it('passes the exact raw bytes and trusted route context to the selected provider/environment adapter', async () => {
    const verifyAndNormalize = vi.fn().mockResolvedValue(normalized);
    const adapter: ProviderPayoutEvidenceAdapter = { providerId: 'bank-adapter', environment: 'SANDBOX',
      capabilities: { authenticatedWebhooks: true, authenticatedStatusEnquiry: true },
      security: { webhookAuthentication: 'DOCUMENTED_CRYPTO', replayProtection: true, merchantContextValidation: true, providerApiAuthentication: true }, verifyAndNormalize };
    const verifier = new ProviderPayoutEvidenceVerifier([adapter]);
    await expect(verifier.verify(envelope)).resolves.toEqual(normalized);
    expect(verifyAndNormalize).toHaveBeenCalledWith(envelope);
    expect(verifyAndNormalize.mock.calls[0][0].rawBody).toBe(envelope.rawBody);
  });

  it('fails closed when no provider-specific verifier is configured', async () => {
    await expect(new ProviderPayoutEvidenceVerifier([]).verify(envelope)).rejects.toThrow('No authenticated evidence adapter');
  });

  it('rejects an adapter response bound to another provider or environment', async () => {
    const adapter: ProviderPayoutEvidenceAdapter = { providerId: 'bank-adapter', environment: 'SANDBOX',
      capabilities: { authenticatedWebhooks: true, authenticatedStatusEnquiry: true },
      security: { webhookAuthentication: 'DOCUMENTED_CRYPTO', replayProtection: true, merchantContextValidation: true, providerApiAuthentication: true },
      verifyAndNormalize: async () => ({ ...normalized, providerEnvironment: 'PRODUCTION' }) };
    await expect(new ProviderPayoutEvidenceVerifier([adapter]).verify(envelope)).rejects.toThrow('route context');
  });

  it('keeps sandbox and production verifier configuration independently bound', async () => {
    const sandboxOnly: ProviderPayoutEvidenceAdapter = { providerId: 'bank-adapter', environment: 'SANDBOX',
      capabilities: { authenticatedWebhooks: true, authenticatedStatusEnquiry: true },
      security: { webhookAuthentication: 'DOCUMENTED_CRYPTO', replayProtection: true, merchantContextValidation: true, providerApiAuthentication: true },
      verifyAndNormalize: async () => normalized };
    await expect(new ProviderPayoutEvidenceVerifier([sandboxOnly]).verify({ ...envelope, environment: 'PRODUCTION' }))
      .rejects.toThrow('No authenticated evidence adapter');
  });

  it('fails closed when the source capability is unsupported', async () => {
    const adapter: ProviderPayoutEvidenceAdapter = { providerId: 'bank-adapter', environment: 'SANDBOX',
      capabilities: { authenticatedWebhooks: false, authenticatedStatusEnquiry: true },
      security: { webhookAuthentication: 'DOCUMENTED_CRYPTO', replayProtection: true, merchantContextValidation: true, providerApiAuthentication: true },
      verifyAndNormalize: async () => normalized };
    await expect(new ProviderPayoutEvidenceVerifier([adapter]).verify(envelope)).rejects.toThrow('capability is not enabled');
  });

  it('requires an explicit submission-response authentication capability', async () => {
    const submissionEnvelope = { ...envelope, source: 'SUBMISSION_RESPONSE' as const };
    const adapter: ProviderPayoutEvidenceAdapter = { providerId: 'bank-adapter', environment: 'SANDBOX',
      capabilities: { authenticatedWebhooks: true, authenticatedStatusEnquiry: true },
      security: { webhookAuthentication: 'DOCUMENTED_CRYPTO', replayProtection: true, merchantContextValidation: true, providerApiAuthentication: true },
      verifyAndNormalize: async () => normalized };
    await expect(new ProviderPayoutEvidenceVerifier([adapter]).verify(submissionEnvelope)).rejects.toThrow('capability is not enabled');
  });

  it('propagates provider authentication rejection without normalizing an event', async () => {
    const adapter: ProviderPayoutEvidenceAdapter = { providerId: 'bank-adapter', environment: 'SANDBOX',
      capabilities: { authenticatedWebhooks: true, authenticatedStatusEnquiry: true },
      security: { webhookAuthentication: 'DOCUMENTED_CRYPTO', replayProtection: true, merchantContextValidation: true, providerApiAuthentication: true },
      verifyAndNormalize: async () => { throw new Error('AUTHENTICATION_REJECTED'); } };
    await expect(new ProviderPayoutEvidenceVerifier([adapter]).verify(envelope)).rejects.toThrow('AUTHENTICATION_REJECTED');
  });

  it('rejects normalized evidence whose fingerprint is not for the exact received bytes', async () => {
    const adapter: ProviderPayoutEvidenceAdapter = { providerId: 'bank-adapter', environment: 'SANDBOX',
      capabilities: { authenticatedWebhooks: true, authenticatedStatusEnquiry: true },
      security: { webhookAuthentication: 'DOCUMENTED_CRYPTO', replayProtection: true, merchantContextValidation: true, providerApiAuthentication: true },
      verifyAndNormalize: async () => normalized };
    await expect(new ProviderPayoutEvidenceVerifier([adapter]).verify({ ...envelope, rawBody: Buffer.from('{"amount":7501}') }))
      .rejects.toThrow('route context');
  });

  it('acknowledges webhook delivery only after the durable event service resolves', async () => {
    const process = vi.fn().mockResolvedValue({ instructionId: normalized.instructionId, state: 'SUCCESSFUL' });
    const controller = new PayoutEvidenceWebhookController({ process } as never);
    const rawBody = Buffer.from('exact-body');
    const request = { rawBody, headers: { 'x-signature': 'not-returned' } } as never;
    await expect(controller.receive('bank-adapter', 'SANDBOX', 'application/json', request))
      .resolves.toMatchObject({ state: 'SUCCESSFUL' });
    expect(process).toHaveBeenCalledWith(expect.objectContaining({ rawBody, providerId: 'bank-adapter', source: 'WEBHOOK' }));
    await expect(controller.receive('bank-adapter', 'SANDBOX', 'text/plain', request)).rejects.toBeInstanceOf(BadRequestException);
    await expect(controller.receive('bank-adapter', 'LIVE', 'application/json', request)).rejects.toBeInstanceOf(BadRequestException);
  });

  it('does not expose raw body or signature in the webhook acknowledgement', async () => {
    const controller = new PayoutEvidenceWebhookController({ process: async () => ({ state: 'RECONCILIATION_REQUIRED', evidenceId: 'safe-id' }) } as never);
    const result = await controller.receive('bank-adapter', 'SANDBOX', 'application/json',
      { rawBody: Buffer.from('sensitive'), headers: { 'x-signature': 'secret' } } as never);
    expect(JSON.stringify(result)).not.toContain('sensitive');
    expect(JSON.stringify(result)).not.toContain('secret');
  });

  it('restricts administrative status enquiry to Super Admin without accepting caller-supplied outcomes', async () => {
    const instruction = { _id: 'instruction-1', divisionId: 'location-1', providerId: 'bank-adapter',
      payoutProviderEnvironment: 'SANDBOX', state: 'PROCESSING', providerPayoutReference: 'pay-ref', confirmedAt: null };
    const makeQuery = (value: unknown) => ({ select: () => ({ lean: () => ({ exec: async () => value }) }) });
    const instructions = { findById: vi.fn().mockReturnValue(makeQuery(instruction)) };
    const inbox = { findOne: () => ({ sort: () => ({ select: () => ({ lean: () => ({ exec: async () => ({
      source: 'WEBHOOK', processingStatus: 'PROCESSED', providerStatus: 'processing', conflictingEvidenceFingerprints: [],
    }) }) }) }) }) };
    const runtime = { recover: vi.fn().mockResolvedValue({ instructionId: 'instruction-1', state: 'PROCESSING' }) };
    const controller = new AdminPayoutEnquiryController(runtime as never, instructions as never, inbox as never);
    await expect(controller.enquire('a'.repeat(24), { userId: 'accountant', staffRole: 'ACCOUNTANT' } as never))
      .rejects.toBeInstanceOf(ForbiddenException);
    expect(runtime.recover).not.toHaveBeenCalled();
    await expect(controller.enquire('a'.repeat(24), { userId: 'super-admin', staffRole: 'SUPER_ADMIN' } as never))
      .resolves.toMatchObject({ providerId: 'bank-adapter', paymentState: 'PROCESSING', providerReference: 'pay-ref' });
    expect(runtime.recover).toHaveBeenCalledWith('a'.repeat(24));
  });
});
