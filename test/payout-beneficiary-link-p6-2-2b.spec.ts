import { describe, expect, it, vi } from 'vitest';
import { PayoutBeneficiaryLinkService } from '../src/modules/payment-authorization/payout-beneficiary-link.service.js';
import { disabledBeneficiaryVerificationProvider, disabledPayoutProvider, type BeneficiaryVerificationProvider,
  type PayoutProvider } from '../src/modules/payment-authorization/payout-execution.js';

const beneficiaryId = 'aaaaaaaaaaaaaaaaaaaaaaaa';
const customerId = 'bbbbbbbbbbbbbbbbbbbbbbbb';

function setup(verificationProvider: BeneficiaryVerificationProvider = disabledBeneficiaryVerificationProvider) {
  const beneficiary = { _id: beneficiaryId, customerId, version: 2, active: true, blocked: false,
    approvalStatus: 'APPROVED', method: 'UPI', displayName: 'Test Customer',
    encryptedDestination: 'encrypted', keyVersion: 1, maskedDestination: 'te***@bank', fingerprint: 'fingerprint-v2' };
  const reference = { providerId: 'RAZORPAYX', environment: 'SANDBOX' as const,
    beneficiaryId, beneficiaryVersion: 2, contactReference: 'cont_abc123', recipientReference: 'fa_abc123' };
  let stored: Record<string, unknown> | null = null;
  const beneficiaries = { findById: vi.fn(() => ({ select: () => ({ exec: async () => beneficiary }),
    exec: async () => beneficiary })) };
  const links = { findOne: vi.fn(() => ({ select: () => ({ exec: async () => stored }), exec: async () => stored })),
    create: vi.fn(async ([row]: Array<Record<string, unknown>>) => {
      stored = { _id: 'registration-intent-1', ...row };
      return [row];
    }), updateOne: vi.fn((filter: { registrationStatus?: string }, update: { $set: Record<string, unknown> }) => ({
      exec: async () => {
        if (!stored || (filter.registrationStatus && stored.registrationStatus !== filter.registrationStatus)) return { modifiedCount: 0 };
        Object.assign(stored, update.$set); return { modifiedCount: 1 };
      },
    })) };
  const users = { findById: vi.fn(() => ({ exec: async () => ({ status: 'ACTIVE' }) })) };
  const events = { create: vi.fn(async () => [{}]) };
  const register = vi.fn(async () => reference);
  const provider: PayoutProvider = { ...disabledPayoutProvider, id: 'RAZORPAYX', environment: 'SANDBOX',
    configurationReady: true, requiresBeneficiaryRegistration: true,
    capabilities: { ...disabledPayoutProvider.capabilities, beneficiaryRegistration: true },
    beneficiaryRegistration: { supported: true, execute: register } };
  const service = new PayoutBeneficiaryLinkService(beneficiaries as never, links as never, events as never, users as never,
    provider, verificationProvider);
  return { service, beneficiary, reference, links, users, register, provider, events,
    setStored: (value: Record<string, unknown> | null) => { stored = value; } };
}

describe('P6.2.2B provider beneficiary reference binding', () => {
  it('rejects registration while the default provider is disabled', async () => {
    const h = setup();
    const service = new PayoutBeneficiaryLinkService({} as never, {} as never, {} as never, {} as never,
      disabledPayoutProvider, disabledBeneficiaryVerificationProvider);
    await expect(service.register(beneficiaryId)).rejects.toThrow('Payout beneficiary registration is disabled');
    expect(h.register).not.toHaveBeenCalled();
  });

  it('stores the versioned sandbox registration without marking the beneficiary verified', async () => {
    const h = setup();
    expect(await h.service.register(beneficiaryId)).toEqual(h.reference);
    expect(h.register).toHaveBeenCalledWith(expect.objectContaining({ beneficiaryId, beneficiaryVersion: 2, customerId,
      method: 'UPI', displayName: 'Test Customer', encryptedDestination: 'encrypted', keyVersion: 1,
      registrationOperationId: expect.stringMatching(/^[a-f0-9]{40}$/) }));
    expect(h.links.create).toHaveBeenCalledTimes(1);
    expect(h.events.create).toHaveBeenCalledWith([expect.objectContaining({ action: 'RECIPIENT_REGISTRATION_INTENT' })], { ordered: true });
    expect(h.beneficiary).not.toHaveProperty('verificationStatus');
  });

  it('registers with a separate verification organization using a generic recipient reference', async () => {
    const verificationRegister = vi.fn(async () => ({ providerId: 'VERIFIER_CO', environment: 'PRODUCTION' as const,
      beneficiaryId, beneficiaryVersion: 2, recipientReference: 'verify-ref-1' }));
    const verifier: BeneficiaryVerificationProvider = {
      id: 'VERIFIER_CO', environment: 'PRODUCTION', configurationReady: true,
      requiresBeneficiaryRegistration: true,
      verificationCapabilities: { upiVerification: true, bankAccountVerification: true,
        recipientNameEvidence: true, beneficiaryRegistration: true },
      beneficiaryRegistration: { supported: true, execute: verificationRegister },
      upiVerification: { supported: true, execute: vi.fn(async () => ({} as never)) },
      bankVerification: { supported: true, execute: vi.fn(async () => ({} as never)) },
    };
    const h = setup(verifier);
    const reference = await h.service.registerForVerification(beneficiaryId);
    expect(reference).toMatchObject({ providerId: 'VERIFIER_CO', recipientReference: 'verify-ref-1' });
    expect(h.register).not.toHaveBeenCalled();
    expect(h.links.create).toHaveBeenCalledWith([expect.objectContaining({
      providerId: 'VERIFIER_CO', registrationStatus: 'REQUESTED',
      registrationOperationId: expect.stringMatching(/^[a-f0-9]{40}$/), contactReference: null,
    })], { ordered: true });
  });

  it('reuses an existing exact reference without another provider registration', async () => {
    const h = setup();
    h.setStored({ ...h.reference, customerId, maskedDestination: h.beneficiary.maskedDestination,
      destinationFingerprint: h.beneficiary.fingerprint });
    expect(await h.service.register(beneficiaryId)).toEqual(h.reference);
    expect(h.register).not.toHaveBeenCalled();
    expect(h.links.create).not.toHaveBeenCalled();
  });

  it('rejects a stale or conflicting destination link', async () => {
    const h = setup();
    h.setStored({ ...h.reference, customerId, maskedDestination: 'other***@bank' });
    await expect(h.service.register(beneficiaryId)).rejects.toThrow('does not match');
    expect(h.register).not.toHaveBeenCalled();
  });

  it('does not persist a mapping if the beneficiary changes during the external call', async () => {
    const h = setup();
    h.register.mockImplementation(async () => { h.beneficiary.active = false; return h.reference; });
    await expect(h.service.register(beneficiaryId)).rejects.toThrow('changed during provider registration');
    expect(h.links.create).toHaveBeenCalledTimes(1);
    expect(h.events.create).toHaveBeenCalledWith([expect.objectContaining({ action: 'RECIPIENT_REGISTRATION_UNKNOWN' })], { ordered: true });
  });

  it('does not register an unapproved beneficiary or inactive customer', async () => {
    const h = setup();
    h.beneficiary.approvalStatus = 'PENDING';
    await expect(h.service.register(beneficiaryId)).rejects.toThrow('Approved beneficiary is unavailable');
    h.beneficiary.approvalStatus = 'APPROVED';
    h.users.findById.mockImplementation(() => ({ exec: async () => ({ status: 'SUSPENDED' }) }));
    await expect(h.service.register(beneficiaryId)).rejects.toThrow('Customer account is unavailable');
    expect(h.register).not.toHaveBeenCalled();
  });

  it('rejects a conflicting concurrent registration rather than binding the wrong account', async () => {
    const h = setup();
    h.links.create.mockImplementation(async () => {
      h.setStored({ ...h.reference, customerId, maskedDestination: h.beneficiary.maskedDestination,
        destinationFingerprint: h.beneficiary.fingerprint,
        recipientReference: 'fa_other' });
      throw { code: 11000 };
    });
    await expect(h.service.register(beneficiaryId)).rejects.toThrow('claimed concurrently or is unresolved');
  });

  it('persists an uncertain registration and never automatically submits a replacement registration', async () => {
    const h = setup(); h.register.mockRejectedValue(new Error('response lost'));
    await expect(h.service.register(beneficiaryId)).rejects.toThrow('outcome is unknown');
    await expect(h.service.register(beneficiaryId)).rejects.toThrow('unresolved outcome');
    expect(h.register).toHaveBeenCalledTimes(1);
    expect(h.events.create).toHaveBeenCalledWith([expect.objectContaining({ action: 'RECIPIENT_REGISTRATION_UNKNOWN' })], { ordered: true });
  });
});
