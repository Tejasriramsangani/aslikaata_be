import { Injectable, ServiceUnavailableException } from '@nestjs/common';

export type DispatchAction = 'assignment' | 'unassignment' | 'reassignment';
export interface DispatchContext { pickupId: string; adminUserId: string; employeeProfileId?: string }

/** Production and integration bootstraps select a provider; environment flags cannot select test code. */
export abstract class DispatchPermission {
  abstract assertAllowed(action: DispatchAction, context: DispatchContext): void | Promise<void>;
  abstract capabilities(): Record<DispatchAction, boolean>;
}

@Injectable()
export class ProductionDispatchPermission extends DispatchPermission {
  capabilities() {
    return {
      assignment: process.env.ENABLE_VERIFIED_DISPATCH_ASSIGNMENT === 'true',
      unassignment: process.env.ENABLE_VERIFIED_DISPATCH_UNASSIGN === 'true',
      reassignment: process.env.ENABLE_VERIFIED_DISPATCH_REASSIGNMENT === 'true',
    };
  }
  assertAllowed(action: DispatchAction, _context: DispatchContext): void {
    if (!this.capabilities()[action]) {
      const label = { assignment: 'Assignment', unassignment: 'Unassignment', reassignment: 'Reassignment' }[action];
      throw new ServiceUnavailableException(`${label} is disabled pending transaction verification.`);
    }
  }
}
