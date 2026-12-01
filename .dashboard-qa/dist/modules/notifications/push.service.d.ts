import { ConfigService } from '@nestjs/config';
import { Model } from 'mongoose';
import { DeviceToken, DeviceTokenDocument } from './schemas/device-token.schema.js';
export declare function normalizePrivateKey(raw: string): string;
export declare const PICKUP_CHANNEL_ID = "pickup_updates";
export interface PushMessage {
    title: string;
    body: string;
    data?: Record<string, unknown>;
}
export declare class PushService {
    private readonly deviceModel;
    private readonly config;
    private readonly logger;
    private messaging;
    constructor(deviceModel: Model<DeviceTokenDocument>, config: ConfigService);
    private getMessaging;
    private initFirebase;
    registerToken(userId: string, input: {
        token: string;
        platform?: DeviceToken['platform'];
        appVersion?: string;
    }): Promise<{
        registered: boolean;
    }>;
    unregisterToken(userId: string, token: string): Promise<{
        unregistered: boolean;
    }>;
    sendToUser(userId: string, message: PushMessage): Promise<void>;
}
