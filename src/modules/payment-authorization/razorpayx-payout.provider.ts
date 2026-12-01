import { decryptDestination } from '../beneficiaries/beneficiary-data.js';
import { validUpiId } from '../beneficiaries/beneficiary-data.js';
import type { BeneficiaryVerificationProvider, FundingConnectivityProvider, PayoutProvider, PayoutProviderFailure, PayoutResult, PayoutSubmission,
  ProviderBeneficiaryReference, ProviderBeneficiaryRegistration, ProviderValidationRequest,
  ProviderValidationResult } from './payout-execution.js';

// RazorpayX normal payout APIs use the same HTTPS host for test and live keys.
// This adapter is deliberately not registered in PaymentAuthorizationModule.
const API = 'https://api.razorpay.com/v1';
type JsonObject = Record<string, unknown>;
export type RazorpayXTransport = (url: string, init: RequestInit) => Promise<Response>;

export interface RazorpayXOptions {
  environment: 'SANDBOX' | 'PRODUCTION';
  keyId: string;
  keySecret: string;
  fundingAccountNumber: string;
  bankMode: 'IMPS' | 'NEFT';
  timeoutMs: number;
  maxBalanceAgeMs: number;
  transport?: RazorpayXTransport;
  decrypt?: typeof decryptDestination;
  /** Requires separately confirmed RazorpayX Lite validation entitlement; never inferred from payout access. */
  validationEntitled?: boolean;
  /** Separate business approval for documented ₹1 bank validation and possible provider fees. */
  bankValidationChargeApproved?: boolean;
  /** When true, statusEnquiry attaches exact original response bytes as rawEvidence for P6.2.5 verifier. */
  preserveRawStatusEvidence?: boolean;
}

/** Explicit construction only; this does not bind the adapter into NestJS. */
export function razorpayXOptionsFromEnvironment(environment: 'SANDBOX' | 'PRODUCTION',
  env: NodeJS.ProcessEnv = process.env): RazorpayXOptions {
  const prefix = environment === 'SANDBOX' ? 'RAZORPAYX_TEST' : 'RAZORPAYX_LIVE';
  const bankMode = env.RAZORPAYX_APPROVED_BANK_MODE;
  if (bankMode !== 'IMPS' && bankMode !== 'NEFT') throw new Error('RAZORPAYX_CONFIGURATION_INVALID');
  const options: RazorpayXOptions = {
    environment, keyId: env[`${prefix}_KEY_ID`] || '', keySecret: env[`${prefix}_KEY_SECRET`] || '',
    fundingAccountNumber: env[`${prefix}_FUNDING_ACCOUNT_NUMBER`] || '', bankMode,
    timeoutMs: Number(env.RAZORPAYX_REQUEST_TIMEOUT_MS || '15000'),
    maxBalanceAgeMs: Number(env.RAZORPAYX_MAX_BALANCE_AGE_MS || '300000'),
  };
  if (!new RazorpayXPayoutProvider(options).configurationReady) throw new Error('RAZORPAYX_CONFIGURATION_INVALID');
  return options;
}

class RazorpayXRequestError extends Error {
  constructor(readonly status: number, readonly retryAfterMs?: number) {
    super('RAZORPAYX_REQUEST_FAILED');
  }
}

function object(value: unknown): JsonObject {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('RAZORPAYX_RESPONSE_INVALID');
  return value as JsonObject;
}

function identifier(value: unknown, prefix: string): string {
  if (typeof value !== 'string' || !new RegExp(`^${prefix}_[A-Za-z0-9]+$`).test(value)) {
    throw new Error('RAZORPAYX_RESPONSE_INVALID');
  }
  return value;
}

function payoutResult(payload: unknown, expectedReference: string, expectedAmount?: number,
  expectedFundAccount?: string, expectedMode?: string): PayoutResult {
  const row = object(payload);
  const id = identifier(row.id, 'pout');
  if (row.entity !== 'payout' || row.reference_id !== expectedReference || row.currency !== 'INR'
    || !Number.isSafeInteger(row.amount) || (row.amount as number) < 100
    || typeof row.fund_account_id !== 'string' || !/^fa_[A-Za-z0-9]+$/.test(row.fund_account_id)
    || (row.mode !== 'UPI' && row.mode !== 'IMPS' && row.mode !== 'NEFT' && row.mode !== 'RTGS')
    || (expectedAmount !== undefined && row.amount !== expectedAmount)
    || (expectedFundAccount !== undefined && row.fund_account_id !== expectedFundAccount)
    || (expectedMode !== undefined && row.mode !== expectedMode)) throw new Error('RAZORPAYX_PAYOUT_MISMATCH');
  const status = row.status;
  const outcome = status === 'queued' || status === 'pending' ? 'ACCEPTED'
    : status === 'processing' || status === 'processed' ? 'PROCESSING'
      : status === 'rejected' || status === 'cancelled' || status === 'failed' ? 'DEFINITIVELY_FAILED'
        : status === 'reversed' ? 'REVERSED' : 'UNKNOWN';
  // Even "processed" is not authoritative without the P6.2.3 evidence verifier.
  return { outcome, providerPayoutReference: id, evidenceReference: id, observedAt: new Date() };
}

/** Transport-backed normal RazorpayX payout adapter. Never instantiated by the live module. */
export class RazorpayXPayoutProvider implements PayoutProvider, BeneficiaryVerificationProvider, FundingConnectivityProvider {
  readonly id = 'RAZORPAYX';
  readonly environment: 'SANDBOX' | 'PRODUCTION';
  readonly configurationReady: boolean;
  readonly fundingAccountIdentity: string | null;
  readonly idempotentSubmission = true;
  readonly requiresBeneficiaryRegistration = true;
  readonly verificationCapabilities = { upiVerification: true, bankAccountVerification: true,
    recipientNameEvidence: true, beneficiaryRegistration: true } as const;
  readonly upiPayouts = true;
  readonly bankPayouts = true;
  readonly sourceId = 'RAZORPAYX_FUNDING_SOURCE';
  readonly compatiblePayoutProviderIds = ['RAZORPAYX'];
  readonly capabilities = { upiPayouts: true, bankPayouts: true, beneficiaryRegistration: true,
    idempotency: true, statusEnquiry: true, authenticatedWebhooks: false,
    reversalHandling: false, statementReconciliation: false, providerManagedFunding: true } as const;
  private readonly transport: RazorpayXTransport;
  private readonly decrypt: typeof decryptDestination;

  constructor(private readonly options: RazorpayXOptions) {
    this.environment = options.environment;
    this.fundingAccountIdentity = options.fundingAccountNumber || null;
    this.configurationReady = options.environment === 'SANDBOX' || options.environment === 'PRODUCTION'
      ? (options.environment === 'SANDBOX' ? /^rzp_test_[A-Za-z0-9]+$/.test(options.keyId)
        : /^rzp_live_[A-Za-z0-9]+$/.test(options.keyId))
        && !!options.keySecret?.trim() && /^\d{9,24}$/.test(options.fundingAccountNumber)
        && (options.bankMode === 'IMPS' || options.bankMode === 'NEFT')
        && Number.isSafeInteger(options.timeoutMs) && options.timeoutMs >= 1_000 && options.timeoutMs <= 60_000
        && Number.isSafeInteger(options.maxBalanceAgeMs) && options.maxBalanceAgeMs > 0
        && options.maxBalanceAgeMs <= 300_000
      : false;
    this.transport = options.transport || fetch;
    this.decrypt = options.decrypt || decryptDestination;
  }

  private async requestWithRaw(
    method: 'GET' | 'POST',
    path: string,
    body?: JsonObject,
    operationId?: string,
  ): Promise<{ json: JsonObject; rawBytes: Buffer }> {
    if (!this.configurationReady || !path.startsWith('/') || path.includes('://')) throw new Error('RAZORPAYX_CONFIGURATION_INVALID');
    const headers: Record<string, string> = {
      Authorization: `Basic ${Buffer.from(`${this.options.keyId}:${this.options.keySecret}`).toString('base64')}`,
      Accept: 'application/json',
    };
    if (body) headers['Content-Type'] = 'application/json';
    if (operationId) headers['X-Payout-Idempotency'] = operationId;
    let response: Response;
    try {
      response = await this.transport(`${API}${path}`, { method, headers,
        ...(body ? { body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(this.options.timeoutMs) });
    } catch { throw new Error('RAZORPAYX_NETWORK_UNKNOWN'); }
    if (!response.ok) {
      const retry = Number(response.headers.get('retry-after'));
      throw new RazorpayXRequestError(response.status,
        Number.isFinite(retry) && retry > 0 ? Math.min(retry * 1_000, 3_600_000) : undefined);
    }
    try {
      const rawText = await response.text();
      const rawBytes = Buffer.from(rawText, 'utf8');
      return { json: object(JSON.parse(rawText)), rawBytes };
    } catch { throw new Error('RAZORPAYX_RESPONSE_INVALID'); }
  }

  private async request(method: 'GET' | 'POST', path: string, body?: JsonObject, operationId?: string): Promise<JsonObject> {
    const { json } = await this.requestWithRaw(method, path, body, operationId);
    return json;
  }

  private get validationReady(): boolean {
    // Razorpay documents Account Validation as Lite-only and unavailable in test mode.
    return this.configurationReady && this.environment === 'PRODUCTION' && this.options.validationEntitled === true;
  }

  private validationResult(payload: JsonObject, input: ProviderValidationRequest,
    destination: string, expectedReference?: string): ProviderValidationResult {
    const registration = input.registration;
    if (!registration?.recipientReference || !registration.contactReference) throw new Error('RAZORPAYX_VALIDATION_INPUT_INVALID');
    const reference = identifier(payload.id, 'fav');
    const fund = object(payload.fund_account);
    if (payload.entity !== 'fund_account.validation' || (expectedReference && reference !== expectedReference)
      || fund.id !== registration.recipientReference || fund.contact_id !== registration.contactReference
      || fund.account_type !== (input.method === 'UPI' ? 'vpa' : 'bank_account')) {
      throw new Error('RAZORPAYX_VALIDATION_MISMATCH');
    }
    if (input.method === 'UPI') {
      if (object(fund.vpa).address !== destination) throw new Error('RAZORPAYX_VALIDATION_MISMATCH');
    } else {
      const [ifsc, accountNumber] = destination.split(':');
      const bank = object(fund.bank_account);
      if (bank.ifsc !== ifsc || bank.account_number !== accountNumber) throw new Error('RAZORPAYX_VALIDATION_MISMATCH');
    }
    const status = payload.status;
    const results = payload.results && typeof payload.results === 'object' ? object(payload.results) : {};
    const state = status === 'created' ? 'PENDING' : status === 'failed' ? 'FAILED'
      : status === 'completed' && results.account_status === 'active' && fund.active !== false ? 'ACTIVE'
        : status === 'completed' && (results.account_status === 'inactive' || results.account_status === 'invalid')
          ? 'INACTIVE' : 'UNKNOWN';
    const registeredName = typeof results.registered_name === 'string' && results.registered_name.trim()
      ? results.registered_name.trim() : undefined;
    return { providerId: this.id, environment: this.environment, reference,
      recipientReference: registration.recipientReference, state, registeredName, observedAt: new Date() };
  }

  private validationDestination(input: ProviderValidationRequest): string {
    if (!/^fa_[A-Za-z0-9]+$/.test(input.registration?.recipientReference || '') || !/^cont_[A-Za-z0-9]+$/.test(input.registration?.contactReference || '')
      || !input.encryptedDestination || !Number.isSafeInteger(input.keyVersion)) {
      throw new Error('RAZORPAYX_VALIDATION_INPUT_INVALID');
    }
    const destination = this.decrypt(input.encryptedDestination, input.keyVersion);
    if (input.method === 'UPI' && validUpiId(destination)) return destination;
    if (input.method === 'BANK_TRANSFER' && /^[A-Z]{4}0[A-Z0-9]{6}:\d{9,18}$/.test(destination)) return destination;
    throw new Error('RAZORPAYX_VALIDATION_INPUT_INVALID');
  }

  private async validate(input: ProviderValidationRequest, expectedMethod: 'UPI' | 'BANK_TRANSFER'):
    Promise<ProviderValidationResult> {
    if (!this.validationReady || (expectedMethod === 'BANK_TRANSFER' && !this.options.bankValidationChargeApproved)) {
      throw new Error('RAZORPAYX_VALIDATION_NOT_ENTITLED');
    }
    if (input.method !== expectedMethod) throw new Error('RAZORPAYX_VALIDATION_INPUT_INVALID');
    const destination = this.validationDestination(input);
    const body: JsonObject = { account_number: this.options.fundingAccountNumber,
      fund_account: { id: input.registration!.recipientReference } };
    if (input.method === 'BANK_TRANSFER') {
      // Documented bank validation transfers ₹1 and may incur provider fees.
      body.amount = 100; body.currency = 'INR';
    }
    const result = await this.request('POST', '/fund_accounts/validations', body);
    return this.validationResult(result, input, destination);
  }

  get upiVerification() { return { supported: this.validationReady,
    execute: (input: ProviderValidationRequest) => this.validate(input, 'UPI') }; }
  get bankVerification() { return { supported: this.validationReady && this.options.bankValidationChargeApproved === true,
    execute: (input: ProviderValidationRequest) => this.validate(input, 'BANK_TRANSFER') }; }

  /** Enquire by the stored validation id after timeouts; never repeat a chargeable POST blindly. */
  async enquireValidation(reference: string, input: ProviderValidationRequest): Promise<ProviderValidationResult> {
    if (!this.validationReady) throw new Error('RAZORPAYX_VALIDATION_NOT_ENTITLED');
    identifier(reference, 'fav');
    const destination = this.validationDestination(input);
    const result = await this.request('GET', `/fund_accounts/validations/${reference}`);
    return this.validationResult(result, input, destination, reference);
  }
  get validationEnquiry() { return { supported: this.validationReady,
    execute: ({ reference, input }: { reference: string; input: ProviderValidationRequest }) => this.enquireValidation(reference, input) }; }

  readonly beneficiaryRegistration = { supported: true,
    execute: async (input: ProviderBeneficiaryRegistration): Promise<ProviderBeneficiaryReference> => {
      if (!/^[a-f\d]{24}$/i.test(input.customerId) || !/^[a-f\d]{24}$/i.test(input.beneficiaryId)
        || !Number.isSafeInteger(input.beneficiaryVersion) || input.beneficiaryVersion < 1
        || !input.encryptedDestination || !Number.isSafeInteger(input.keyVersion)) {
        throw new Error('RAZORPAYX_BENEFICIARY_INVALID');
      }
      const name = input.displayName.trim();
      if (!/^[A-Za-z0-9][A-Za-z0-9 ._()/-]{1,48}[A-Za-z0-9.]$/.test(name)) {
        throw new Error('RAZORPAYX_CONTACT_NAME_INVALID');
      }
      const destination = this.decrypt(input.encryptedDestination, input.keyVersion);
      let fundAccountBody: JsonObject;
      if (input.method === 'UPI') {
        if (!validUpiId(destination)) throw new Error('RAZORPAYX_DESTINATION_INVALID');
        fundAccountBody = { account_type: 'vpa', vpa: { address: destination } };
      } else if (input.method === 'BANK_TRANSFER') {
        const [ifsc, accountNumber] = destination.split(':');
        if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(ifsc) || !/^\d{9,18}$/.test(accountNumber)) {
          throw new Error('RAZORPAYX_DESTINATION_INVALID');
        }
        fundAccountBody = { account_type: 'bank_account',
          bank_account: { name, ifsc, account_number: accountNumber } };
      } else throw new Error('RAZORPAYX_DESTINATION_INVALID');
      // The caller must persist the returned mapping before any payout can use it.
      const contact = await this.request('POST', '/contacts',
        { name, type: 'customer', reference_id: input.customerId });
      const contactId = identifier(contact.id, 'cont');
      if (contact.name !== name || contact.reference_id !== input.customerId || contact.active !== true) {
        throw new Error('RAZORPAYX_CONTACT_MISMATCH');
      }
      const fundAccount = await this.request('POST', '/fund_accounts', { ...fundAccountBody, contact_id: contactId });
      const fundAccountId = identifier(fundAccount.id, 'fa');
      if (fundAccount.contact_id !== contactId || fundAccount.active !== true
        || fundAccount.account_type !== fundAccountBody.account_type) throw new Error('RAZORPAYX_FUND_ACCOUNT_MISMATCH');
      if (input.method === 'UPI') {
        if (object(fundAccount.vpa).address !== destination) throw new Error('RAZORPAYX_FUND_ACCOUNT_MISMATCH');
      } else {
        const actual = object(fundAccount.bank_account);
        const expected = object(fundAccountBody.bank_account);
        if (actual.name !== expected.name || actual.ifsc !== expected.ifsc
          || actual.account_number !== expected.account_number) throw new Error('RAZORPAYX_FUND_ACCOUNT_MISMATCH');
      }
      return { providerId: this.id, environment: this.environment, beneficiaryId: input.beneficiaryId,
        beneficiaryVersion: input.beneficiaryVersion, contactReference: contactId, recipientReference: fundAccountId };
    } };

  readonly fundingEnquiry = { supported: true, execute: async (): Promise<number> => {
    const response = await this.request('GET', '/banking_balances');
    if (!Array.isArray(response.items)) throw new Error('RAZORPAYX_BALANCE_INVALID');
    const matching = response.items.map(object).filter(row => row.account_number === this.fundingAccountIdentity);
    if (matching.length !== 1) throw new Error('RAZORPAYX_BALANCE_UNAVAILABLE');
    const balance = matching[0];
    const refreshedAt = (balance.refreshed_at as number) * 1_000;
    if (balance.currency !== 'INR' || !Number.isSafeInteger(balance.available_amount)
      || (balance.available_amount as number) < 0 || !Number.isSafeInteger(balance.refreshed_at)
      || refreshedAt > Date.now() + 30_000 || Date.now() - refreshedAt > this.options.maxBalanceAgeMs) {
      throw new Error('RAZORPAYX_BALANCE_STALE');
    }
    return balance.available_amount as number;
  } };

  get balanceEnquiry() { return this.fundingEnquiry; }

  readonly payoutCreation = { supported: true, execute: async (input: PayoutSubmission): Promise<PayoutResult> => {
    if (!/^[A-Za-z0-9_ -]{4,36}$/.test(input.idempotencyKey) || !input.instructionId
      || !input.encryptedDestinationSnapshot || !/^fa_[A-Za-z0-9]+$/.test(input.providerRecipientReference || '')
      || !Number.isSafeInteger(input.amountPaise) || input.amountPaise < 100 || input.currency !== 'INR'
      || (input.method !== 'UPI' && input.method !== 'BANK_TRANSFER')) throw new Error('RAZORPAYX_PAYOUT_INPUT_INVALID');
    const mode = input.method === 'UPI' ? 'UPI' : this.options.bankMode;
    const response = await this.request('POST', '/payouts', {
      account_number: this.options.fundingAccountNumber, fund_account_id: input.providerRecipientReference,
      amount: input.amountPaise, currency: 'INR', mode, purpose: 'payout',
      queue_if_low_balance: false, reference_id: input.idempotencyKey,
    }, input.idempotencyKey);
    return payoutResult(response, input.idempotencyKey, input.amountPaise, input.providerRecipientReference, mode);
  } };

  readonly statusEnquiry = { supported: true, execute: async (operationId: string): Promise<PayoutResult> => {
    if (!/^[A-Za-z0-9_ -]{4,36}$/.test(operationId)) throw new Error('RAZORPAYX_OPERATION_INVALID');
    const query = new URLSearchParams({ account_number: this.options.fundingAccountNumber,
      reference_id: operationId, count: '2' });
    const list = await this.request('GET', `/payouts?${query}`);
    if (!Array.isArray(list.items)) throw new Error('RAZORPAYX_RESPONSE_INVALID');
    const matches = list.items.map(object).filter(row => row.reference_id === operationId);
    if (matches.length > 1) return { outcome: 'RECONCILIATION_REQUIRED', observedAt: new Date() };
    if (matches.length === 0) return { outcome: 'UNKNOWN', observedAt: new Date() };
    const listed = matches[0];
    const id = identifier(listed.id, 'pout');
    const { json: fetched, rawBytes } = await this.requestWithRaw('GET', `/payouts/${id}`);
    const result = payoutResult(fetched, operationId, listed.amount as number,
      listed.fund_account_id as string, listed.mode as string);
    return this.options.preserveRawStatusEvidence ? { ...result, rawEvidence: rawBytes } : result;
  } };

  readonly errorNormalization = { supported: true, execute: async (error: unknown): Promise<PayoutProviderFailure> => {
    if (error instanceof RazorpayXRequestError) return {
      code: error.status === 429 ? 'RATE_LIMITED' : error.status >= 500 ? 'TEMPORARILY_UNAVAILABLE'
        : error.status >= 400 && error.status < 500 ? 'DEFINITIVELY_REJECTED' : 'UNKNOWN',
      submissionMayHaveOccurred: error.status >= 500, retryAfterMs: error.retryAfterMs,
    };
    return { code: 'UNKNOWN', submissionMayHaveOccurred: true };
  } };

  readonly webhookAuthentication = { supported: false,
    execute: async (): Promise<boolean> => { throw new Error('RAZORPAYX_WEBHOOK_VERIFIER_NOT_CONFIGURED'); } };
  readonly eventNormalization = { supported: false,
    execute: async (): Promise<PayoutResult> => { throw new Error('RAZORPAYX_EVENT_VERIFIER_NOT_CONFIGURED'); } };
  readonly reconciliation = { supported: false,
    execute: async (): Promise<PayoutResult> => { throw new Error('RAZORPAYX_RECONCILIATION_NOT_CONFIGURED'); } };
}
