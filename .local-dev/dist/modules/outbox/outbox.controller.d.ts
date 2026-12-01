import { Model } from 'mongoose';
import { OutboxService } from './outbox.service.js';
import { RealtimeGateway } from '../realtime/realtime.gateway.js';
import { LocationUpdateDto } from './dto/location-update.dto.js';
import { OutboxStatus } from '../../common/outbox/outbox-event.schema.js';
import { PickupDocument } from '../pickups/schemas/pickup.schema.js';
import { EmployeeProfileDocument } from '../employees/schemas/employee-profile.schema.js';
import type { CurrentUserPayload } from '../../common/decorators/current-user.decorator.js';
export declare class OutboxController {
    private readonly outboxService;
    private readonly realtimeGateway;
    private readonly pickupModel;
    private readonly employeeProfileModel;
    constructor(outboxService: OutboxService, realtimeGateway: RealtimeGateway, pickupModel: Model<PickupDocument>, employeeProfileModel: Model<EmployeeProfileDocument>);
    reportEmployeeLocation(user: CurrentUserPayload, pickupId: string, dto: LocationUpdateDto): Promise<{
        success: boolean;
        message: string;
    }>;
    listOutboxEvents(status?: OutboxStatus): Promise<(import("mongoose").Document<unknown, {}, import("mongoose").Document<unknown, {}, import("../../common/outbox/outbox-event.schema.js").OutboxEvent, {}, import("mongoose").DefaultSchemaOptions> & import("../../common/outbox/outbox-event.schema.js").OutboxEvent & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    } & {
        id: string;
    }, {}, import("mongoose").DefaultSchemaOptions> & import("mongoose").Document<unknown, {}, import("../../common/outbox/outbox-event.schema.js").OutboxEvent, {}, import("mongoose").DefaultSchemaOptions> & import("../../common/outbox/outbox-event.schema.js").OutboxEvent & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    } & {
        id: string;
    } & Required<{
        _id: import("mongoose").Types.ObjectId;
    }>)[]>;
    triggerProcessing(): Promise<{
        processed: number;
        failed: number;
    }>;
}
