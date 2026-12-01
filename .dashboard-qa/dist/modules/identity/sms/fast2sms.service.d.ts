import { ConfigService } from '@nestjs/config';
import { ISmsService } from './sms.interface.js';
export declare function toSmsSafeText(text: string): string;
export declare function fitSingleSms(text: string): string;
export declare function buildOtpMessage(otp: string, purpose: string): string;
export declare class Fast2SmsService implements ISmsService {
    private readonly configService;
    private readonly logger;
    private readonly apiKey;
    private readonly route;
    constructor(configService: ConfigService);
    sendOtp(mobile: string, otp: string, purpose: string): Promise<boolean>;
    sendText(mobile: string, message: string): Promise<boolean>;
    private cleanMobile;
    private dispatch;
}
