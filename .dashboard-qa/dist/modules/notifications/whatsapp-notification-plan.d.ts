import type { TextTemplateKey } from '../identity/sms/sms.interface.js';
export type CustomerWhatsappKey = Exclude<TextTemplateKey, 'PICKER_APPROVED' | 'PICKER_REJECTED'>;
export declare function whatsappKeysForEvent(type: string, payload: Record<string, unknown>): CustomerWhatsappKey[];
export declare function whatsappVariables(key: CustomerWhatsappKey, pickup: any, name: string, settlement?: any): string[] | null;
