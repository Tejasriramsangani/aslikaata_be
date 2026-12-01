import { ConfigService } from '@nestjs/config';
import { WhatsappNotificationsService } from './whatsapp-notifications.service.js';
export declare class WhatsappWebhookController {
    private readonly config;
    private readonly whatsapp;
    constructor(config: ConfigService, whatsapp: WhatsappNotificationsService);
    receive(supplied: string | undefined, body: Record<string, unknown>): Promise<{
        received: boolean;
    }>;
}
