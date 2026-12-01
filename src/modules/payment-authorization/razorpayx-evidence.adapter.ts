import { ServiceUnavailableException } from '@nestjs/common';
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import type {
  AuthenticatedPayoutEvent,
  PayoutEvidenceEnvelope,
  PayoutOutcome,
} from './payout-execution.js';
import type { ProviderPayoutEvidenceAdapter } from './payout-evidence-verifier.js';

export interface RazorpayXEvidenceAdapterOptions {
  environment: 'SANDBOX' | 'PRODUCTION';
  /** Active webhook secret(s); multiple entries support zero-downtime secret rotation. */
  webhookSecrets: readonly string[];
  /** Configured RazorpayX merchant/account context (e.g. business account number / funding source). */
  fundingContextId: string;
  /** Optional Razorpay merchant account_id expected in webhook envelope when present. */
  expectedMerchantAccountId?: string;
  /** True only when authenticated server-to-server API credentials are configured for status enquiry. */
  providerApiAuthenticated?: boolean;
}

const RAZORPAYX_STATUS_MAP: Record<string, PayoutOutcome> = {
  queued: 'ACCEPTED',
  pending: 'ACCEPTED',
  processing: 'PROCESSING',
  processed: 'SUCCESSFUL',
  reversed: 'REVERSED',
  rejected: 'DEFINITIVELY_FAILED',
  cancelled: 'DEFINITIVELY_FAILED',
  failed: 'DEFINITIVELY_FAILED',
};

function headerValue(
  headers: Readonly<Record<string, string | string[] | undefined>>,
  name: string,
): string | undefined {
  const lower = name.toLowerCase();
  for (const [k, v] of Object.entries(headers || {})) {
    if (k.toLowerCase() === lower) {
      if (Array.isArray(v)) return v[0]?.trim();
      if (typeof v === 'string') return v.trim();
    }
  }
  return undefined;
}

function asObject(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new ServiceUnavailableException('RazorpayX evidence payload is malformed.');
  }
  return value as Record<string, unknown>;
}

/**
 * Optional RazorpayX authenticated evidence adapter.
 * Deliberately NOT registered in PaymentAuthorizationModule by default.
 */
export class RazorpayXPayoutEvidenceAdapter implements ProviderPayoutEvidenceAdapter {
  readonly providerId = 'RAZORPAYX';
  readonly environment: 'SANDBOX' | 'PRODUCTION';
  readonly capabilities: {
    authenticatedWebhooks: boolean;
    authenticatedStatusEnquiry: boolean;
    authenticatedSubmissionResponse?: boolean;
  };
  readonly security: {
    webhookAuthentication: 'DOCUMENTED_CRYPTO' | 'MUTUAL_TLS' | 'UNSUPPORTED';
    replayProtection: boolean;
    merchantContextValidation: boolean;
    providerApiAuthentication: boolean;
  };

  constructor(private readonly options: RazorpayXEvidenceAdapterOptions) {
    this.environment = options.environment;
    const hasSecrets =
      Array.isArray(options.webhookSecrets) &&
      options.webhookSecrets.some((s) => typeof s === 'string' && s.trim().length > 0);
    const hasFundingContext = Boolean(options.fundingContextId?.trim());
    const apiAuth = Boolean(options.providerApiAuthenticated && hasFundingContext);
    this.capabilities = {
      authenticatedWebhooks: hasSecrets && hasFundingContext,
      authenticatedStatusEnquiry: apiAuth,
      authenticatedSubmissionResponse: false,
    };
    this.security = {
      webhookAuthentication: hasSecrets ? 'DOCUMENTED_CRYPTO' : 'UNSUPPORTED',
      replayProtection: hasSecrets,
      merchantContextValidation: hasFundingContext,
      providerApiAuthentication: apiAuth,
    };
  }

  async verifyAndNormalize(envelope: PayoutEvidenceEnvelope): Promise<AuthenticatedPayoutEvent> {
    if (envelope.providerId !== this.providerId || envelope.environment !== this.environment) {
      throw new ServiceUnavailableException('RazorpayX evidence adapter context mismatch.');
    }
    if (!Buffer.isBuffer(envelope.rawBody) || envelope.rawBody.length === 0) {
      throw new ServiceUnavailableException('RazorpayX evidence raw body is required.');
    }

    const fingerprint = createHash('sha256').update(envelope.rawBody).digest('hex');

    if (envelope.source === 'WEBHOOK') {
      return this.verifyWebhook(envelope, fingerprint);
    }
    if (envelope.source === 'STATUS_ENQUIRY') {
      return this.verifyStatusEnquiry(envelope, fingerprint);
    }
    throw new ServiceUnavailableException('Unsupported RazorpayX evidence source.');
  }

  private verifyWebhook(envelope: PayoutEvidenceEnvelope, fingerprint: string): AuthenticatedPayoutEvent {
    const secrets = this.options.webhookSecrets.filter((s) => typeof s === 'string' && s.trim().length > 0);
    if (secrets.length === 0) {
      throw new ServiceUnavailableException('RazorpayX webhook secret is not configured.');
    }
    const signature = headerValue(envelope.headers, 'x-razorpay-signature');
    if (!signature || !/^[a-f\d]{64}$/i.test(signature)) {
      throw new ServiceUnavailableException('RazorpayX webhook signature is missing or invalid.');
    }
    const sigBuf = Buffer.from(signature.toLowerCase(), 'hex');
    const validSig = secrets.some((secret) => {
      const expected = createHmac('sha256', secret).update(envelope.rawBody).digest();
      return expected.length === sigBuf.length && timingSafeEqual(expected, sigBuf);
    });
    if (!validSig) {
      throw new ServiceUnavailableException('RazorpayX webhook signature verification failed.');
    }

    const eventId = headerValue(envelope.headers, 'x-razorpay-event-id');
    if (!eventId || eventId.length > 160) {
      throw new ServiceUnavailableException('RazorpayX webhook event identity header (X-Razorpay-Event-Id) is required.');
    }

    let parsed: Record<string, unknown>;
    try {
      parsed = asObject(JSON.parse(envelope.rawBody.toString('utf8')));
    } catch {
      throw new ServiceUnavailableException('RazorpayX webhook JSON payload is malformed.');
    }

    if (this.options.expectedMerchantAccountId) {
      if (parsed.account_id !== this.options.expectedMerchantAccountId) {
        throw new ServiceUnavailableException('RazorpayX webhook merchant account context mismatch.');
      }
    }

    const eventName = typeof parsed.event === 'string' ? parsed.event : '';
    if (!eventName.startsWith('payout.')) {
      throw new ServiceUnavailableException('Unsupported RazorpayX webhook event type.');
    }

    const payload = asObject(parsed.payload);
    const payoutWrapper = asObject(payload.payout);
    const entity = asObject(payoutWrapper.entity);
    return this.normalizePayoutEntity(entity, {
      eventId,
      source: 'WEBHOOK',
      authenticationMethod: 'RAZORPAYX_HMAC_SHA256',
      fingerprint,
      fallbackOccurredAt: typeof parsed.created_at === 'number' ? new Date(parsed.created_at * 1000) : envelope.receivedAt,
    });
  }

  private verifyStatusEnquiry(envelope: PayoutEvidenceEnvelope, fingerprint: string): AuthenticatedPayoutEvent {
    if (!this.capabilities.authenticatedStatusEnquiry) {
      throw new ServiceUnavailableException('RazorpayX authenticated status enquiry is not configured.');
    }
    let entity: Record<string, unknown>;
    try {
      entity = asObject(JSON.parse(envelope.rawBody.toString('utf8')));
    } catch {
      throw new ServiceUnavailableException('RazorpayX status enquiry JSON payload is malformed.');
    }
    const payoutId = typeof entity.id === 'string' ? entity.id : '';
    const status = typeof entity.status === 'string' ? entity.status : '';
    if (!payoutId || !status) {
      throw new ServiceUnavailableException('RazorpayX status enquiry response is incomplete.');
    }
    // Deterministic eventId scoped to authenticated status enquiry bytes & payout status.
    const eventId = `rpx_enq:${payoutId}:${status}:${fingerprint.slice(0, 16)}`;
    return this.normalizePayoutEntity(entity, {
      eventId,
      source: 'STATUS_ENQUIRY',
      authenticationMethod: 'RAZORPAYX_API_BASIC_AUTH',
      fingerprint,
      fallbackOccurredAt: envelope.receivedAt,
    });
  }

  private normalizePayoutEntity(
    entity: Record<string, unknown>,
    ctx: {
      eventId: string;
      source: 'WEBHOOK' | 'STATUS_ENQUIRY';
      authenticationMethod: string;
      fingerprint: string;
      fallbackOccurredAt: Date;
    },
  ): AuthenticatedPayoutEvent {
    const payoutId = typeof entity.id === 'string' ? entity.id : '';
    const status = typeof entity.status === 'string' ? entity.status : '';
    const currency = entity.currency;
    const amount = entity.amount;
    const mode = typeof entity.mode === 'string' ? entity.mode : '';
    const referenceId = typeof entity.reference_id === 'string' ? entity.reference_id : '';
    const notes = entity.notes && typeof entity.notes === 'object' && !Array.isArray(entity.notes)
      ? (entity.notes as Record<string, unknown>)
      : {};
    const instructionId = typeof notes.instructionId === 'string' ? notes.instructionId : '';

    if (
      entity.entity !== 'payout' ||
      !/^pout_[A-Za-z0-9]+$/.test(payoutId) ||
      !status ||
      currency !== 'INR' ||
      !Number.isSafeInteger(amount) ||
      (amount as number) <= 0 ||
      !referenceId ||
      !instructionId
    ) {
      throw new ServiceUnavailableException('RazorpayX payout entity is missing mandatory correlation fields.');
    }

    const paymentMethod: 'UPI' | 'BANK_TRANSFER' | null =
      mode === 'UPI' ? 'UPI' : ['IMPS', 'NEFT', 'RTGS'].includes(mode) ? 'BANK_TRANSFER' : null;
    if (!paymentMethod) {
      throw new ServiceUnavailableException('Unsupported RazorpayX payout mode.');
    }

    const outcome: PayoutOutcome = RAZORPAYX_STATUS_MAP[status] ?? 'UNKNOWN';
    const utr = typeof entity.utr === 'string' && entity.utr.trim() ? entity.utr.trim() : payoutId;
    const occurredAt =
      typeof entity.created_at === 'number' && Number.isFinite(entity.created_at)
        ? new Date(entity.created_at * 1000)
        : ctx.fallbackOccurredAt;

    return {
      eventId: ctx.eventId,
      providerId: this.providerId,
      providerPayoutReference: payoutId,
      instructionId,
      occurredAt,
      outcome,
      amountPaise: amount as number,
      currency: 'INR',
      evidenceReference: utr,
      providerEnvironment: this.environment,
      fundingContextId: this.options.fundingContextId,
      evidenceFingerprint: ctx.fingerprint,
      source: ctx.source,
      providerStatus: status,
      paymentMethod,
      operationId: referenceId,
      authenticationMethod: ctx.authenticationMethod,
      ...(outcome === 'REVERSED'
        ? {
            reversalAmountPaise: amount as number,
            reversalMode: 'FULL' as const,
            providerReversalId: payoutId,
            supportsPartialReversals: false,
          }
        : {}),
    };
  }
}
