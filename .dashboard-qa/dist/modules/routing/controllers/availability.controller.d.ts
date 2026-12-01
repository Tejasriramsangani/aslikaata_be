import { AvailabilityService } from '../services/availability.service.js';
export declare class AvailabilityController {
    private readonly availabilityService;
    constructor(availabilityService: AvailabilityService);
    getAvailability(addressId: string, weightRangeId: string): Promise<import("../services/availability.service.js").AvailabilityResponse>;
}
