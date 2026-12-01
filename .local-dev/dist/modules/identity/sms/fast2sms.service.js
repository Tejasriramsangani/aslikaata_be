var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __metadata = (this && this.__metadata) || function (k, v) {
    if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
};
var Fast2SmsService_1;
import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
const FAST2SMS_URL = 'https://www.fast2sms.com/dev/bulkV2';
const REQUEST_TIMEOUT_MS = 10_000;
const SINGLE_SMS_LENGTH = 160;
export function toSmsSafeText(text) {
    return text
        .replace(/[‘’‚′]/g, "'")
        .replace(/[“”„″]/g, '"')
        .replace(/[–—−]/g, '-')
        .replace(/…/g, '...')
        .replace(/₹/g, 'Rs.')
        .replace(/[^\x20-\x7E\n]/g, '')
        .replace(/[ \t]+/g, ' ')
        .trim();
}
export function fitSingleSms(text) {
    const safe = toSmsSafeText(text);
    return safe.length <= SINGLE_SMS_LENGTH ? safe : `${safe.slice(0, SINGLE_SMS_LENGTH - 3).trimEnd()}...`;
}
export function buildOtpMessage(otp, purpose) {
    if (purpose === 'PICKUP_COMPLETION') {
        return `${otp} is your ASLI KAATA pickup completion code. Share it with the picker only after you receive your payment. Valid for 5 minutes.`;
    }
    return `${otp} is your ASLI KAATA login code. Valid for 5 minutes. Do not share it with anyone.`;
}
let Fast2SmsService = Fast2SmsService_1 = class Fast2SmsService {
    configService;
    logger = new Logger(Fast2SmsService_1.name);
    apiKey;
    route;
    constructor(configService) {
        this.configService = configService;
        this.apiKey = this.configService.get('FAST2SMS_API_KEY') || '';
        this.route = this.configService.get('FAST2SMS_ROUTE', 'q') === 'otp' ? 'otp' : 'q';
    }
    async sendOtp(mobile, otp, purpose) {
        const payload = this.route === 'otp'
            ? { route: 'otp', variables_values: otp }
            : { route: 'q', message: fitSingleSms(buildOtpMessage(otp, purpose)) };
        const ok = await this.dispatch(mobile, payload, `OTP (${purpose})`);
        if (!ok && process.env.NODE_ENV !== 'production') {
            this.logger.warn('[Fast2SMS] Delivery failed; no development OTP fallback is enabled for this provider.');
        }
        return ok;
    }
    async sendText(mobile, message) {
        return this.dispatch(mobile, { route: 'q', message: fitSingleSms(message) }, 'text');
    }
    cleanMobile(mobile) {
        return mobile.replace(/\D/g, '').slice(-10);
    }
    async dispatch(mobile, payload, label) {
        const numbers = this.cleanMobile(mobile);
        const masked = `${numbers.slice(0, 2)}XXXXXX${numbers.slice(-2)}`;
        if (!this.apiKey) {
            this.logger.warn(`FAST2SMS_API_KEY not configured. ${label} SMS to ${masked} not sent.`);
            return false;
        }
        if (numbers.length !== 10) {
            this.logger.error(`[Fast2SMS] Invalid mobile number for ${label} SMS: "${mobile}"`);
            return false;
        }
        try {
            const response = await fetch(FAST2SMS_URL, {
                method: 'POST',
                headers: { authorization: this.apiKey, 'Content-Type': 'application/json' },
                body: JSON.stringify({ ...payload, numbers }),
                signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
            });
            const data = await response.json().catch(() => null);
            if (response.status >= 200 && response.status < 300 && data?.return === true) {
                this.logger.log(`[Fast2SMS] ${label} SMS sent to ${masked} (route ${payload.route}, request ${data.request_id})`);
                return true;
            }
            const reason = Array.isArray(data?.message) ? data.message.join(', ') : data?.message;
            this.logger.error(`[Fast2SMS] ${label} SMS to ${masked} rejected (HTTP ${response.status}, code ${data?.status_code ?? '-'}): ${reason ?? 'no details'}`);
            return false;
        }
        catch (err) {
            const why = err?.name === 'TimeoutError' ? `timed out after ${REQUEST_TIMEOUT_MS / 1000}s` : err?.message;
            this.logger.error(`[Fast2SMS] ${label} SMS to ${masked} failed: ${why}`);
            return false;
        }
    }
};
Fast2SmsService = Fast2SmsService_1 = __decorate([
    Injectable(),
    __metadata("design:paramtypes", [ConfigService])
], Fast2SmsService);
export { Fast2SmsService };
//# sourceMappingURL=fast2sms.service.js.map