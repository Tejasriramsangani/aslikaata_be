export interface ScrapEvidenceOwnerContext {
  pickupId: string;
  assignedEmployeeId: string;
  lineItemId: string;
  productId: string;
  pickupStatus: string;
  finalized: boolean;
}

/** Pure ownership/lifecycle guard shared by persistence methods and focused tests. */
export function assertScrapEvidenceOwnership(
  context: ScrapEvidenceOwnerContext,
  requested: { pickupId: string; lineItemId: string; productId: string; employeeId: string },
  action: 'CREATE' | 'MUTATE' | 'FINALIZE',
): void {
  if (context.pickupId !== requested.pickupId || context.lineItemId !== requested.lineItemId || context.productId !== requested.productId) {
    throw new Error('Scrap evidence does not belong to this pickup line item.');
  }
  if (context.assignedEmployeeId !== requested.employeeId) throw new Error('Only the assigned employee may manage scrap evidence.');
  if (context.finalized || ['COMPLETED', 'CANCELLED', 'FAILED'].includes(context.pickupStatus)) {
    throw new Error('Finalized pickup evidence is immutable.');
  }
  if (action === 'CREATE' && !['IN_PROGRESS', 'MEASURED', 'SUMMARY_READY'].includes(context.pickupStatus)) {
    throw new Error('Scrap evidence can only be created during an active collection.');
  }
}
