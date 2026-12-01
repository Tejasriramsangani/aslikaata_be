import { Model } from 'mongoose';
import { NotificationDocument, NotificationType } from './schemas/notification.schema.js';
import { RealtimeGateway } from '../realtime/realtime.gateway.js';
import { PushService } from './push.service.js';
export interface NewNotification {
    userId: string;
    type: NotificationType;
    title: string;
    body: string;
    data?: Record<string, any>;
}
export declare class NotificationsService {
    private readonly notificationModel;
    private readonly realtimeGateway;
    private readonly pushService;
    private readonly logger;
    constructor(notificationModel: Model<NotificationDocument>, realtimeGateway: RealtimeGateway, pushService: PushService);
    private toView;
    notify(input: NewNotification): Promise<{
        id: string;
        type: NotificationType;
        title: string;
        body: string;
        data: Record<string, any>;
        readAt: Date | null;
        createdAt: Date;
    } | null>;
    list(userId: string, opts?: {
        limit?: number;
        unreadOnly?: boolean;
    }): Promise<{
        items: {
            id: string;
            type: NotificationType;
            title: string;
            body: string;
            data: Record<string, any>;
            readAt: Date | null;
            createdAt: Date;
        }[];
        unreadCount: number;
    }>;
    unreadCount(userId: string): Promise<{
        unreadCount: number;
    }>;
    markRead(userId: string, id: string): Promise<{
        unreadCount: number;
    }>;
    markAllRead(userId: string): Promise<{
        unreadCount: number;
    }>;
}
