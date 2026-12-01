import { Model } from 'mongoose';
import { RouteSchedule, RouteScheduleDocument } from '../schemas/route-schedule.schema.js';
export declare class RouteScheduleService {
    private readonly scheduleModel;
    constructor(scheduleModel: Model<RouteScheduleDocument>);
    create(data: {
        vehicleId: string;
        divisionId: string;
        weekday: number;
        windowStart?: string;
        windowEnd?: string;
        defaultEmployeeId?: string;
        effectiveFrom?: Date;
        effectiveTo?: Date;
        isActive?: boolean;
    }): Promise<RouteScheduleDocument>;
    findAll(): Promise<RouteScheduleDocument[]>;
    findByDivision(divisionId: string): Promise<RouteScheduleDocument[]>;
    findByVehicle(vehicleId: string): Promise<RouteScheduleDocument[]>;
    findById(id: string): Promise<RouteScheduleDocument>;
    update(id: string, data: Partial<RouteSchedule>): Promise<RouteScheduleDocument>;
    delete(id: string): Promise<{
        success: boolean;
    }>;
}
