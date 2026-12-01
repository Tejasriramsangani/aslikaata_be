import { RouteRunsService } from '../services/route-runs.service.js';
import { Model } from 'mongoose';
import { EmployeeProfileDocument } from '../../employees/schemas/employee-profile.schema.js';
export declare class EmployeeRouteController {
    private readonly routeRunsService;
    private readonly employeeProfileModel;
    constructor(routeRunsService: RouteRunsService, employeeProfileModel: Model<EmployeeProfileDocument>);
    getTodayRoute(user: any, dateQuery?: string): Promise<any>;
}
