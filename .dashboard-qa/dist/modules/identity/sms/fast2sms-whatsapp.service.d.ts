import { ConfigService } from '@nestjs/config';
import type { ISmsService, TextTemplate, WhatsAppDeliveryResult } from './sms.interface.js';
export declare function toWhatsappVariable(value: string): string;
export declare class Fast2SmsWhatsappService implements ISmsService {
    private readonly configService;
    private readonly smsFallback?;
    private readonly logger;
    private readonly apiKey;
    private readonly phoneNumberId;
    private readonly otpTemplateId;
    private readonly signupOtpTemplateId;
    private readonly pickupOtpTemplateId;
    private readonly textTemplateIds;
    constructor(configService: ConfigService, smsFallback?: ISmsService | undefined);
    sendOtp(mobile: string, otp: string, purpose: string): Promise<boolean>;
    sendText(mobile: string, message: string, template?: TextTemplate): Promise<boolean>;
    sendTemplate(mobile: string, template: TextTemplate): Promise<WhatsAppDeliveryResult>;
    private cleanMobile;
    private dispatch;
    private dispatchDetailed;
}
