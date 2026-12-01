import { Inject, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import type { AuthenticatedPayoutEvent, PayoutEvidenceEnvelope, PayoutEvidenceVerifier } from './payout-execution.js';

export const PAYOUT_EVIDENCE_ADAPTERS = 'PAYOUT_EVIDENCE_ADAPTERS';

/** Each adapter owns only its documented auth, merchant binding, replay policy and normalization. */
export interface ProviderPayoutEvidenceAdapter {
  readonly providerId: string;
  readonly environment: 'SANDBOX' | 'PRODUCTION';
  readonly capabilities: { authenticatedWebhooks: boolean; authenticatedStatusEnquiry: boolean; authenticatedSubmissionResponse?: boolean };
  readonly security: { webhookAuthentication: 'DOCUMENTED_CRYPTO' | 'MUTUAL_TLS' | 'UNSUPPORTED'; replayProtection: boolean;
    merchantContextValidation: boolean; providerApiAuthentication: boolean };
  verifyAndNormalize(envelope: PayoutEvidenceEnvelope): Promise<AuthenticatedPayoutEvent>;
}

@Injectable()
export class ProviderPayoutEvidenceVerifier implements PayoutEvidenceVerifier {
  constructor(@Inject(PAYOUT_EVIDENCE_ADAPTERS) private readonly adapters: readonly ProviderPayoutEvidenceAdapter[] = []) {}

  async verify(raw: PayoutEvidenceEnvelope | unknown): Promise<AuthenticatedPayoutEvent> {
    if (!raw || typeof raw !== 'object' || !('rawBody' in raw) || !Buffer.isBuffer(raw.rawBody)
      || raw.rawBody.length === 0 || raw.rawBody.length > 100 * 1024
      || !('providerId' in raw) || typeof raw.providerId !== 'string'
      || !('environment' in raw) || (raw.environment !== 'SANDBOX' && raw.environment !== 'PRODUCTION')
      || !('source' in raw) || !(['WEBHOOK', 'STATUS_ENQUIRY', 'SUBMISSION_RESPONSE'] as unknown[]).includes(raw.source)) {
      throw new ServiceUnavailableException('Authenticated payout evidence context is unavailable.');
    }
    const envelope = raw as PayoutEvidenceEnvelope;
    const adapter = this.adapters.find(item => item.providerId === envelope.providerId && item.environment === envelope.environment);
    if (!adapter) throw new ServiceUnavailableException('No authenticated evidence adapter is configured for this provider context.');
    const supported = envelope.source === 'WEBHOOK' ? adapter.capabilities?.authenticatedWebhooks
      : envelope.source === 'STATUS_ENQUIRY' ? adapter.capabilities?.authenticatedStatusEnquiry
        : adapter.capabilities?.authenticatedSubmissionResponse;
    if (!supported) throw new ServiceUnavailableException('Authenticated evidence capability is not enabled for this provider context.');
    if (envelope.source === 'WEBHOOK' && (adapter.security?.webhookAuthentication === 'UNSUPPORTED'
      || !adapter.security?.replayProtection || !adapter.security?.merchantContextValidation)) {
      throw new ServiceUnavailableException('Required webhook authentication, replay or merchant-context controls are unavailable.');
    }
    if (envelope.source !== 'WEBHOOK' && !adapter.security?.providerApiAuthentication) {
      throw new ServiceUnavailableException('Authenticated provider API access is unavailable for this evidence source.');
    }
    const event = await adapter.verifyAndNormalize(envelope);
    const fingerprint = createHash('sha256').update(envelope.rawBody).digest('hex');
    if (!event || event.providerId !== envelope.providerId || event.providerEnvironment !== envelope.environment
      || event.source !== envelope.source || typeof event.evidenceFingerprint !== 'string' || event.evidenceFingerprint.length !== 64
      || !/^[a-f\d]{64}$/i.test(event.evidenceFingerprint) || event.evidenceFingerprint !== fingerprint) {
      throw new ServiceUnavailableException('Provider evidence did not match its authenticated route context.');
    }
    return event;
  }
}
