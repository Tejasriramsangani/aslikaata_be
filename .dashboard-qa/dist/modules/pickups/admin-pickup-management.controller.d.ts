import type { Connection } from 'mongoose';
import { type CurrentUserPayload } from '../../common/decorators/current-user.decorator.js';
export declare class AdminPickupManagementController {
    private readonly connection;
    constructor(connection: Connection);
    list(user: CurrentUserPayload, q: Record<string, string>): Promise<{
        items: any;
        total: any;
        page: number;
        limit: number;
        summary: import("bson").Document;
        location: string;
    }>;
}
