import { describe, expect, it, vi } from 'vitest';
import { RazorpayXPayoutProvider, razorpayXOptionsFromEnvironment,
  type RazorpayXTransport } from '../src/modules/payment-authorization/razorpayx-payout.provider.js';

const options = { environment: 'SANDBOX' as const, keyId: 'rzp_test_example', keySecret: 'test-secret',
  fundingAccountNumber: '7878780080316316', bankMode: 'IMPS' as const,
  timeoutMs: 2_000, maxBalanceAgeMs: 300_000 };
const operation = '1234567890abcdef1234567890abcdef';
const payout = (overrides: Record<string, unknown> = {}) => ({ id: 'pout_abc123', entity: 'payout',
  fund_account_id: 'fa_abc123', amount: 12_345, currency: 'INR', mode: 'UPI',
  reference_id: operation, status: 'queued', ...overrides });
const reply = (body: unknown, status = 200, headers?: HeadersInit) => new Response(JSON.stringify(body), { status, headers });
const adapter = (transport: RazorpayXTransport, changes = {}) => new RazorpayXPayoutProvider({ ...options, transport, ...changes });
const submission = { instructionId: 'instruction-1', idempotencyKey: operation, amountPaise: 12_345,
  currency: 'INR' as const, method: 'UPI' as const, providerRecipientReference: 'fa_abc123',
  encryptedDestinationSnapshot: 'encrypted' };

describe('P6.2.2B RazorpayX HTTP adapter, isolated transport', () => {
  it('selects separate environment credentials without activating the provider', () => {
    const env = { RAZORPAYX_APPROVED_BANK_MODE: 'IMPS',
      RAZORPAYX_TEST_KEY_ID: 'rzp_test_example', RAZORPAYX_TEST_KEY_SECRET: 'sandbox-secret',
      RAZORPAYX_TEST_FUNDING_ACCOUNT_NUMBER: '7878780080316316',
      RAZORPAYX_LIVE_KEY_ID: 'rzp_live_example', RAZORPAYX_LIVE_KEY_SECRET: 'live-secret',
      RAZORPAYX_LIVE_FUNDING_ACCOUNT_NUMBER: '7878780080316317' };
    expect(razorpayXOptionsFromEnvironment('SANDBOX', env).keySecret).toBe('sandbox-secret');
    expect(razorpayXOptionsFromEnvironment('PRODUCTION', env).fundingAccountNumber).toBe('7878780080316317');
    expect(() => razorpayXOptionsFromEnvironment('SANDBOX', {
      ...env, RAZORPAYX_TEST_KEY_ID: env.RAZORPAYX_LIVE_KEY_ID })).toThrow('RAZORPAYX_CONFIGURATION_INVALID');
  });
  it('never becomes the registered default provider and fails configuration closed', async () => {
    const transport = vi.fn(async () => reply(payout()));
    const provider = adapter(transport, { keyId: 'rzp_live_wrong_environment' });
    expect(provider.configurationReady).toBe(false);
    await expect(provider.payoutCreation.execute(submission)).rejects.toThrow('RAZORPAYX_CONFIGURATION_INVALID');
    expect(transport).not.toHaveBeenCalled();
    expect(adapter(transport, { keySecret: '   ' }).configurationReady).toBe(false);
    expect(adapter(transport, { maxBalanceAgeMs: 86_400_000 }).configurationReady).toBe(false);
  });

  it('constructs an exact UPI payout with Basic auth and a stable idempotency key', async () => {
    const transport = vi.fn(async () => reply(payout()));
    const provider = adapter(transport);
    const result = await provider.payoutCreation.execute(submission);
    expect(result.outcome).toBe('ACCEPTED');
    expect(result.providerPayoutReference).toBe('pout_abc123');
    expect(result.rawEvidence).toBeUndefined();
    const [url, init] = transport.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.razorpay.com/v1/payouts');
    expect(init.method).toBe('POST');
    expect(init.headers).toMatchObject({ 'X-Payout-Idempotency': operation,
      Authorization: `Basic ${Buffer.from('rzp_test_example:test-secret').toString('base64')}` });
    expect(JSON.parse(init.body as string)).toEqual({ account_number: options.fundingAccountNumber,
      fund_account_id: 'fa_abc123', amount: 12_345, currency: 'INR', mode: 'UPI',
      purpose: 'payout', queue_if_low_balance: false, reference_id: operation });
  });

  it('uses the configured documented bank mode and rejects an unsupported mode', async () => {
    const transport = vi.fn(async () => reply(payout({ mode: 'IMPS' })));
    const provider = adapter(transport);
    await provider.payoutCreation.execute({ ...submission, method: 'BANK_TRANSFER' });
    expect(JSON.parse((transport.mock.calls[0] as unknown as [string, RequestInit])[1].body as string).mode).toBe('IMPS');
    const invalid = adapter(transport, { bankMode: 'IFT' });
    expect(invalid.configurationReady).toBe(false);
  });

  it('rejects missing fund account, invalid amount, changed response or unsafe reference', async () => {
    const transport = vi.fn(async () => reply(payout({ amount: 99 })));
    const provider = adapter(transport);
    await expect(provider.payoutCreation.execute(submission)).rejects.toThrow('RAZORPAYX_PAYOUT_MISMATCH');
    await expect(provider.payoutCreation.execute({ ...submission, providerRecipientReference: undefined })).rejects.toThrow('RAZORPAYX_PAYOUT_INPUT_INVALID');
    await expect(provider.payoutCreation.execute({ ...submission, amountPaise: 99 })).rejects.toThrow('RAZORPAYX_PAYOUT_INPUT_INVALID');
    await expect(provider.payoutCreation.execute({ ...submission, idempotencyKey: 'bad/key' })).rejects.toThrow('RAZORPAYX_PAYOUT_INPUT_INVALID');
    expect(transport).toHaveBeenCalledTimes(1);
  });

  it('treats provider processed as unconfirmed until authenticated evidence exists', async () => {
    const provider = adapter(async () => reply(payout({ status: 'processed' })));
    const result = await provider.payoutCreation.execute(submission);
    expect(result.outcome).toBe('PROCESSING');
    expect(result.rawEvidence).toBeUndefined();
  });

  it('fetches fresh available funds for only the configured account', async () => {
    const transport = vi.fn(async () => reply({ items: [{ account_number: options.fundingAccountNumber,
      available_amount: 55_000, refreshed_at: Math.floor(Date.now() / 1000), currency: 'INR' }] }));
    expect(await adapter(transport).fundingEnquiry.execute()).toBe(55_000);
    expect(transport.mock.calls[0][0]).toBe('https://api.razorpay.com/v1/banking_balances');
  });

  it('rejects stale, absent or duplicate provider balance evidence', async () => {
    const stale = adapter(async () => reply({ items: [{ account_number: options.fundingAccountNumber,
      available_amount: 55_000, refreshed_at: 1, currency: 'INR' }] }));
    await expect(stale.fundingEnquiry.execute()).rejects.toThrow('RAZORPAYX_BALANCE_STALE');
    const future = adapter(async () => reply({ items: [{ account_number: options.fundingAccountNumber,
      available_amount: 55_000, refreshed_at: Math.floor(Date.now() / 1000) + 120, currency: 'INR' }] }));
    await expect(future.fundingEnquiry.execute()).rejects.toThrow('RAZORPAYX_BALANCE_STALE');
    const missing = adapter(async () => reply({ items: [] }));
    await expect(missing.fundingEnquiry.execute()).rejects.toThrow('RAZORPAYX_BALANCE_UNAVAILABLE');
    const duplicate = adapter(async () => reply({ items: [{ account_number: options.fundingAccountNumber },
      { account_number: options.fundingAccountNumber }] }));
    await expect(duplicate.fundingEnquiry.execute()).rejects.toThrow('RAZORPAYX_BALANCE_UNAVAILABLE');
  });

  it('registers a UPI contact and fund account using the existing beneficiary identity', async () => {
    const transport = vi.fn(async (url: string) => url.endsWith('/contacts')
      ? reply({ id: 'cont_abc123', name: 'Test Customer', reference_id: 'bbbbbbbbbbbbbbbbbbbbbbbb', active: true })
      : reply({ id: 'fa_abc123', contact_id: 'cont_abc123', account_type: 'vpa', active: true,
        vpa: { address: 'testuser@okbank' } }));
    const provider = adapter(transport, { decrypt: () => 'testuser@okbank' });
    const result = await provider.beneficiaryRegistration.execute({ beneficiaryId: 'aaaaaaaaaaaaaaaaaaaaaaaa',
      beneficiaryVersion: 2, customerId: 'bbbbbbbbbbbbbbbbbbbbbbbb', method: 'UPI',
      displayName: 'Test Customer', encryptedDestination: 'encrypted', keyVersion: 1 });
    expect(result).toMatchObject({ providerId: 'RAZORPAYX', environment: 'SANDBOX',
      beneficiaryVersion: 2, contactReference: 'cont_abc123', recipientReference: 'fa_abc123' });
    const contact = JSON.parse((transport.mock.calls[0] as unknown as [string, RequestInit])[1].body as string);
    const account = JSON.parse((transport.mock.calls[1] as unknown as [string, RequestInit])[1].body as string);
    expect(contact).toEqual({ name: 'Test Customer', type: 'customer', reference_id: 'bbbbbbbbbbbbbbbbbbbbbbbb' });
    expect(account).toEqual({ account_type: 'vpa', vpa: { address: 'testuser@okbank' }, contact_id: 'cont_abc123' });
  });

  it('registers a bank fund account without logging or returning the account number', async () => {
    const transport = vi.fn(async (url: string) => url.endsWith('/contacts')
      ? reply({ id: 'cont_abc123', name: 'Test Customer', reference_id: 'bbbbbbbbbbbbbbbbbbbbbbbb', active: true })
      : reply({ id: 'fa_abc123', contact_id: 'cont_abc123', account_type: 'bank_account', active: true,
        bank_account: { name: 'Test Customer', ifsc: 'HDFC0000053', account_number: '123456789012' } }));
    const provider = adapter(transport, { decrypt: () => 'HDFC0000053:123456789012' });
    const result = await provider.beneficiaryRegistration.execute({ beneficiaryId: 'aaaaaaaaaaaaaaaaaaaaaaaa',
      beneficiaryVersion: 1, customerId: 'bbbbbbbbbbbbbbbbbbbbbbbb', method: 'BANK_TRANSFER',
      displayName: 'Test Customer', encryptedDestination: 'encrypted', keyVersion: 1 });
    expect(result).not.toHaveProperty('accountNumber');
    const account = JSON.parse((transport.mock.calls[1] as unknown as [string, RequestInit])[1].body as string);
    expect(account.bank_account).toEqual({ name: 'Test Customer', ifsc: 'HDFC0000053', account_number: '123456789012' });
  });

  it('rejects a provider registration response for a different destination', async () => {
    const transport = vi.fn(async (url: string) => url.endsWith('/contacts')
      ? reply({ id: 'cont_abc123', name: 'Test Customer', reference_id: 'bbbbbbbbbbbbbbbbbbbbbbbb', active: true })
      : reply({ id: 'fa_abc123', contact_id: 'cont_abc123', account_type: 'vpa', active: true,
        vpa: { address: 'other@okbank' } }));
    const provider = adapter(transport, { decrypt: () => 'testuser@okbank' });
    await expect(provider.beneficiaryRegistration.execute({ beneficiaryId: 'aaaaaaaaaaaaaaaaaaaaaaaa',
      beneficiaryVersion: 1, customerId: 'bbbbbbbbbbbbbbbbbbbbbbbb', method: 'UPI',
      displayName: 'Test Customer', encryptedDestination: 'encrypted', keyVersion: 1 }))
      .rejects.toThrow('RAZORPAYX_FUND_ACCOUNT_MISMATCH');
  });

  it('enquires by stable reference then fetches the exact payout without declaring success', async () => {
    const transport = vi.fn(async (url: string) => url.includes('?')
      ? reply({ items: [payout({ status: 'processing' })] }) : reply(payout({ status: 'processed' })));
    const result = await adapter(transport).statusEnquiry.execute(operation);
    expect(result.outcome).toBe('PROCESSING');
    expect(result.rawEvidence).toBeUndefined();
    expect(transport.mock.calls[0][0]).toContain(`reference_id=${operation}`);
    expect(transport.mock.calls[1][0]).toBe('https://api.razorpay.com/v1/payouts/pout_abc123');
  });

  it('preserves unknown and ambiguous enquiry outcomes', async () => {
    expect((await adapter(async () => reply({ items: [] })).statusEnquiry.execute(operation)).outcome).toBe('UNKNOWN');
    expect((await adapter(async () => reply({ items: [payout(), payout({ id: 'pout_other' })] }))
      .statusEnquiry.execute(operation)).outcome).toBe('RECONCILIATION_REQUIRED');
  });

  it('rejects a payout detail that disagrees with its reference lookup', async () => {
    const provider = adapter(async (url: string) => url.includes('?')
      ? reply({ items: [payout()] }) : reply(payout({ amount: 12_346 })));
    await expect(provider.statusEnquiry.execute(operation)).rejects.toThrow('RAZORPAYX_PAYOUT_MISMATCH');
  });

  it('normalizes rate limits and does not leak provider error bodies or credentials', async () => {
    const provider = adapter(async () => reply({ error: { description: 'sensitive account detail' } }, 429,
      { 'retry-after': '7' }));
    let caught: unknown;
    try { await provider.payoutCreation.execute(submission); } catch (error) { caught = error; }
    expect(String(caught)).not.toContain('sensitive account detail');
    expect(String(caught)).not.toContain(options.keySecret);
    expect(await provider.errorNormalization.execute(caught)).toMatchObject({ code: 'RATE_LIMITED',
      retryAfterMs: 7_000, submissionMayHaveOccurred: false });
  });

  it('keeps webhook and verification capabilities unavailable in this phase', () => {
    const provider = adapter(async () => reply({}));
    expect(provider.webhookAuthentication.supported).toBe(false);
    expect(provider.upiVerification.supported).toBe(false);
    expect(provider.bankVerification.supported).toBe(false);
  });
});
