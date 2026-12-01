import { OnModuleInit } from '@nestjs/common';
import { Model } from 'mongoose';
import { HolidayDocument, HolidayHandling, HolidayScope } from '../schemas/holiday.schema.js';
import { RouteRunDocument } from '../schemas/route-run.schema.js';
import { PickupDocument } from '../../pickups/schemas/pickup.schema.js';
import { PickupEventDocument } from '../../pickups/schemas/pickup-event.schema.js';
export declare class HolidayService implements OnModuleInit {
    private readonly holidayModel;
    private readonly routeRunModel;
    private readonly pickupModel;
    private readonly eventModel;
    private readonly logger;
    constructor(holidayModel: Model<HolidayDocument>, routeRunModel: Model<RouteRunDocument>, pickupModel: Model<PickupDocument>, eventModel: Model<PickupEventDocument>);
    onModuleInit(): Promise<void>;
    findAll(): Promise<HolidayDocument[]>;
    findByDate(date: string): Promise<HolidayDocument | null>;
    isHoliday(date: string, vehicleId?: string, divisionId?: string): Promise<boolean>;
    previewHoliday(data: {
        date: string;
        scope: HolidayScope;
        vehicleIds?: string[];
        divisionIds?: string[];
        handling: HolidayHandling;
    }): Promise<{
        date: string;
        affectedRunsCount: number;
        affectedPickupsCount: number;
        shiftsToDate: string;
    }>;
    createHoliday(data: {
        date: string;
        name: string;
        scope: HolidayScope;
        vehicleIds?: string[];
        divisionIds?: string[];
        handling: HolidayHandling;
    }, adminUserId?: string): Promise<{
        holiday: HolidayDocument;
        affectedRuns: number;
        affectedPickups: number;
    }>;
    delete(id: string): Promise<{
        success: boolean;
    }>;
}
