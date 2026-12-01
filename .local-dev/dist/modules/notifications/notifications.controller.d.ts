import { NotificationsService } from './notifications.service.js';
import type { CurrentUserPayload } from '../../common/decorators/current-user.decorator.js';
export declare class NotificationsController {
    private readonly notificationsService;
    constructor(notificationsService: NotificationsService);
    list(user: CurrentUserPayload, limit?: string, unreadOnly?: string): Promise<{
        items: {
            id: string;
            type: import("./schemas/notification.schema.js").NotificationType;
            title: string;
            body: string;
            data: Record<string, any>;
            readAt: Date | null;
            createdAt: Date;
        }[];
        unreadCount: number;
    }>;
    unreadCount(user: CurrentUserPayload): Promise<{
        unreadCount: number;
    }>;
    readAll(user: CurrentUserPayload): Promise<{
        unreadCount: number;
    }>;
    read(user: CurrentUserPayload, id: string): Promise<{
        unreadCount: number;
    }>;
}
