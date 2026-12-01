export interface WhatsappSetupReport {
    channelOn: boolean;
    otpReady: boolean;
    customerUpdatesOn: boolean;
    missing: string[];
}
export declare const WHATSAPP_TEMPLATE_VARIABLES: Record<string, string>;
export declare function whatsappSetupReport(get: (key: string) => string | undefined): WhatsappSetupReport;
