import { OnModuleInit } from '@nestjs/common';
import { Model } from 'mongoose';
import { Vehicle, VehicleDocument } from '../schemas/vehicle.schema.js';
export declare class VehicleService implements OnModuleInit {
    private readonly vehicleModel;
    private readonly logger;
    constructor(vehicleModel: Model<VehicleDocument>);
    onModuleInit(): Promise<void>;
    create(data: {
        registrationNumber: string;
        name: string;
        vehicleType: string;
        capacityKg: number;
        maxStops: number;
        status?: any;
        defaultEmployeeId?: string;
    }): Promise<VehicleDocument>;
    findAll(): Promise<VehicleDocument[]>;
    findById(id: string): Promise<VehicleDocument>;
    update(id: string, data: Partial<Vehicle>): Promise<VehicleDocument>;
    delete(id: string): Promise<{
        success: boolean;
    }>;
}
