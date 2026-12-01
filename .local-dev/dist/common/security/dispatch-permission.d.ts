export type DispatchAction = 'assignment' | 'unassignment' | 'reassignment';
export interface DispatchContext {
    pickupId: string;
    adminUserId: string;
    employeeProfileId?: string;
}
export declare abstract class DispatchPermission {
    abstract assertAllowed(action: DispatchAction, context: DispatchContext): void | Promise<void>;
    abstract capabilities(): Record<DispatchAction, boolean>;
}
export declare class ProductionDispatchPermission extends DispatchPermission {
    capabilities(): {
        assignment: boolean;
        unassignment: boolean;
        reassignment: boolean;
    };
    assertAllowed(action: DispatchAction, _context: DispatchContext): void;
}
