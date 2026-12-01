import { IdentityService } from './identity.service.js';
export declare class AdminUsersController {
    private readonly identityService;
    constructor(identityService: IdentityService);
    getAdminUsers(): Promise<any[]>;
    createAdminUser(dto: {
        name: string;
        email: string;
        mobile: string;
        role: string;
        password?: string;
        assignedDivision?: string;
    }): Promise<any>;
    deleteAdminUser(id: string): Promise<{
        success: boolean;
        message: string;
    }>;
}
