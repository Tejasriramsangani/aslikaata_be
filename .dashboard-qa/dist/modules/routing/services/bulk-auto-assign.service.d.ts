import { Model } from 'mongoose';
import { PickupDocument } from '../../pickups/schemas/pickup.schema.js';
import { PickupEventDocument } from '../../pickups/schemas/pickup-event.schema.js';
import { EmployeeProfileDocument } from '../../employees/schemas/employee-profile.schema.js';
import { EmployeeDocumentDocument } from '../../employees/schemas/employee-document.schema.js';
import { AppSettingsService } from './app-settings.service.js';
import { RealtimeGateway } from '../../realtime/realtime.gateway.js';
export declare class BulkAutoAssignService {
    private readonly pickupModel;
    private readonly eventModel;
    private readonly employeeProfileModel;
    private readonly employeeDocModel;
    private readonly appSettingsService;
    private readonly realtimeGateway?;
    private readonly logger;
    constructor(pickupModel: Model<PickupDocument>, eventModel: Model<PickupEventDocument>, employeeProfileModel: Model<EmployeeProfileDocument>, employeeDocModel: Model<EmployeeDocumentDocument>, appSettingsService: AppSettingsService, realtimeGateway?: RealtimeGateway | undefined);
    tryAutoAssign(pickup: PickupDocument): Promise<{
        assigned: boolean;
        employee?: EmployeeProfileDocument;
    }>;
    private handleNoCandidates;
    retryUnassignedPickups(): Promise<{
        retried: number;
        assignedCount: number;
    }>;
}
