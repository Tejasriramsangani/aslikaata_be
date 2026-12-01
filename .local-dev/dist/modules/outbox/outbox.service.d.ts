import { Model, type ClientSession } from 'mongoose';
import { OutboxEvent, OutboxEventDocument, OutboxStatus } from '../../common/outbox/outbox-event.schema.js';
import { RealtimeGateway } from '../realtime/realtime.gateway.js';
import { PickupDocument } from '../pickups/schemas/pickup.schema.js';
import { EmployeeProfileDocument } from '../employees/schemas/employee-profile.schema.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { WhatsappNotificationsService } from '../notifications/whatsapp-notifications.service.js';
export declare class OutboxService {
    private readonly outboxModel;
    private readonly realtimeGateway;
    private readonly pickupModel;
    private readonly employeeProfileModel;
    private readonly notificationsService;
    private readonly whatsapp?;
    private readonly logger;
    private isProcessing;
    constructor(outboxModel: Model<OutboxEventDocument>, realtimeGateway: RealtimeGateway, pickupModel: Model<PickupDocument>, employeeProfileModel: Model<EmployeeProfileDocument>, notificationsService: NotificationsService, whatsapp?: WhatsappNotificationsService | undefined);
    createEvent(eventType: string, payload: Record<string, any>, session?: ClientSession): Promise<OutboxEventDocument>;
    handleScheduledProcessing(): Promise<void>;
    processPendingEvents(): Promise<{
        processed: number;
        failed: number;
    }>;
    private dispatchEvent;
    private notifyEmployeeOfPickupChange;
    private sendPlannedNotifications;
    listEvents(status?: OutboxStatus, limit?: number): Promise<(import("mongoose").Document<unknown, {}, import("mongoose").Document<unknown, {}, OutboxEvent, {}, import("mongoose").DefaultSchemaOptions> & OutboxEvent & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    } & {
        id: string;
    }, {}, import("mongoose").DefaultSchemaOptions> & import("mongoose").Document<unknown, {}, OutboxEvent, {}, import("mongoose").DefaultSchemaOptions> & OutboxEvent & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    } & {
        id: string;
    } & Required<{
        _id: import("mongoose").Types.ObjectId;
    }>)[]>;
}
