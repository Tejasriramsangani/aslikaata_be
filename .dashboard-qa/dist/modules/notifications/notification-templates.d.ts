import { NotificationType } from './schemas/notification.schema.js';
export interface PlannedNotification {
    userId: string;
    type: NotificationType;
    title: string;
    body: string;
    data: Record<string, any>;
}
export interface TemplateContext {
    employeeName?: string | null;
}
export declare function formatScheduledDate(ymd: unknown): string;
export declare function planNotifications(eventType: string, payload: Record<string, any>, ctx?: TemplateContext): PlannedNotification[];
