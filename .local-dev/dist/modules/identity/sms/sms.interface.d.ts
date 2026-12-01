export type TextTemplateKey = 'PICKER_APPROVED' | 'PICKER_REJECTED' | 'PICKUP_REQUEST_RECEIVED' | 'PICKUP_CONFIRMED' | 'EMPLOYEE_ASSIGNED' | 'PICKUP_CANCELLED' | 'PICKUP_COMPLETED_PAYMENT';
export interface WhatsAppDeliveryResult {
    accepted: boolean;
    requestId?: string;
    httpStatus?: number;
    errorCode?: 'CONFIGURATION' | 'VALIDATION' | 'AUTHORIZATION' | 'RATE_LIMIT' | 'PROVIDER' | 'TIMEOUT' | 'NETWORK';
    ambiguous?: boolean;
}
export interface TextTemplate {
    key: TextTemplateKey;
    variables: string[];
    correlationId?: string;
}
export interface ISmsService {
    sendOtp(mobile: string, otp: string, purpose: string): Promise<boolean>;
    sendText(mobile: string, message: string, template?: TextTemplate): Promise<boolean>;
    sendTemplate?(mobile: string, template: TextTemplate): Promise<WhatsAppDeliveryResult>;
}
export declare const SMS_SERVICE = "SMS_SERVICE";
