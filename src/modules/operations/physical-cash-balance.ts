export type CustodyBucket = 'COMPANY' | 'EMPLOYEE' | 'IN_TRANSIT' | 'CUSTOMER' | 'RECONCILIATION_VARIANCE';
export interface PhysicalCashLedgerRow { amountPaise: number; fromCustody: CustodyBucket; toCustody: CustodyBucket; }
export interface PhysicalCashReservationRow { amountPaise: number; status: 'ACTIVE' | 'HANDOVER_PENDING' | 'CONSUMED' | 'RELEASED' | 'DISPUTED' | 'PENDING_ESTIMATE'; }
export interface PhysicalCashBalance { expectedPaise: number; reservedPaise: number; availablePaise: number; }

export function assertCashIssuanceApproval(input: {
  requestedBy: string;
  approvedBy: string;
  requestStatus: string;
  requestedPaise: number;
  approvedPaise: number;
  companyAvailablePaise: number;
  locationAvailablePaise?: number;
  employeeCustodyPaise: number;
  policy: PhysicalCashPolicyLimits | null | undefined;
}): void {
  assertPhysicalCashPolicy(input.policy);
  const amounts = [input.requestedPaise, input.approvedPaise, input.companyAvailablePaise, input.employeeCustodyPaise];
  if (amounts.some((amount) => !Number.isSafeInteger(amount) || amount < 0)
    || input.requestedPaise < 1 || input.approvedPaise < 1 || input.approvedPaise > input.requestedPaise) throw new Error('INVALID_CASH_ISSUANCE_AMOUNT');
  if (!input.requestedBy || !input.approvedBy || input.requestedBy === input.approvedBy) throw new Error('CASH_ISSUANCE_SELF_APPROVAL');
  if (input.requestStatus !== 'REQUESTED') throw new Error('CASH_ISSUANCE_REQUEST_NOT_PENDING');
  if (input.companyAvailablePaise < input.approvedPaise) throw new Error('INSUFFICIENT_COMPANY_CASH');
  if (input.locationAvailablePaise !== undefined && input.locationAvailablePaise < input.approvedPaise) throw new Error('INSUFFICIENT_LOCATION_CASH');
  if (input.employeeCustodyPaise + input.approvedPaise > input.policy.employeeCustodyLimitPaise) throw new Error('EMPLOYEE_CASH_CUSTODY_LIMIT_EXCEEDED');
  if (input.approvedPaise > input.policy.perPickupLimitPaise) throw new Error('CASH_ISSUANCE_APPROVAL_REQUIRED');
}

export interface PhysicalCashPolicyLimits {
  companyExposureLimitPaise: number;
  locationExposureLimitPaise: number;
  employeeCustodyLimitPaise: number;
  employeeDailySpendLimitPaise: number;
  perPickupLimitPaise: number;
  customerDailyLimitPaise: number;
  maxUnresolvedExposurePaise: number;
}

/** Missing or malformed policy never falls back to an assumed production limit. */
export function assertPhysicalCashPolicy(limits: PhysicalCashPolicyLimits | null | undefined): asserts limits is PhysicalCashPolicyLimits {
  if (!limits || Object.values(limits).some((amount) => !Number.isSafeInteger(amount) || amount <= 0)) throw new Error('PHYSICAL_CASH_POLICY_UNCONFIGURED');
}

export function assertPhysicalCashLimits(input: {
  limits: PhysicalCashPolicyLimits | null | undefined;
  amountPaise: number;
  companyExposurePaise: number;
  locationExposurePaise: number;
  employeeCustodyPaise: number;
  employeeDailySpendPaise: number;
  pickupCashPaise: number;
  customerDailyCashPaise: number;
  unresolvedExposurePaise: number;
}): void {
  assertPhysicalCashPolicy(input.limits);
  const values = [input.amountPaise, input.companyExposurePaise, input.locationExposurePaise, input.employeeCustodyPaise,
    input.employeeDailySpendPaise, input.pickupCashPaise, input.customerDailyCashPaise, input.unresolvedExposurePaise];
  if (values.some((amount) => !Number.isSafeInteger(amount) || amount < 0) || input.amountPaise === 0) throw new Error('INVALID_CASH_POLICY_EXPOSURE');
  const p = input.limits;
  if (input.companyExposurePaise + input.amountPaise > p.companyExposureLimitPaise
    || input.locationExposurePaise + input.amountPaise > p.locationExposureLimitPaise
    || input.employeeCustodyPaise + input.amountPaise > p.employeeCustodyLimitPaise
    || input.employeeDailySpendPaise + input.amountPaise > p.employeeDailySpendLimitPaise
    || input.amountPaise > p.perPickupLimitPaise
    || input.customerDailyCashPaise + input.amountPaise > p.customerDailyLimitPaise
    || input.unresolvedExposurePaise + input.amountPaise > p.maxUnresolvedExposurePaise) throw new Error('PHYSICAL_CASH_LIMIT_EXCEEDED');
}

/** Balances derive solely from acknowledged immutable ledger movements and open reservations. */
export function calculatePhysicalCashBalance(
  movements: readonly PhysicalCashLedgerRow[],
  reservations: readonly PhysicalCashReservationRow[],
  custody: CustodyBucket,
): PhysicalCashBalance {
  let expectedPaise = 0;
  for (const movement of movements) {
    if (!Number.isSafeInteger(movement.amountPaise) || movement.amountPaise <= 0) throw new Error('INVALID_CASH_MOVEMENT_AMOUNT');
    if (movement.fromCustody === custody) expectedPaise -= movement.amountPaise;
    if (movement.toCustody === custody) expectedPaise += movement.amountPaise;
  }
  let reservedPaise = 0;
  for (const reservation of reservations) {
    if (!Number.isSafeInteger(reservation.amountPaise) || reservation.amountPaise <= 0) throw new Error('INVALID_CASH_RESERVATION_AMOUNT');
    // HANDOVER_PENDING remains represented by its reservation, avoiding double counting.
    if (reservation.status === 'ACTIVE' || reservation.status === 'HANDOVER_PENDING' || reservation.status === 'DISPUTED') reservedPaise += reservation.amountPaise;
  }
  if (!Number.isSafeInteger(expectedPaise) || !Number.isSafeInteger(reservedPaise) || !Number.isSafeInteger(expectedPaise - reservedPaise)) throw new Error('CASH_BALANCE_EXCEEDS_SAFE_INTEGER');
  return { expectedPaise, reservedPaise, availablePaise: Math.max(0, expectedPaise - reservedPaise) };
}
