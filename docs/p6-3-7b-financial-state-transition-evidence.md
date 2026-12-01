# ASLI KAATA — P6.3.7B Financial State Transition Evidence

> Observed transitions verified in `test/payout-connected-p6-3-7b-part1.spec.ts` and `test/payout-connected-p6-3-7b-part2.spec.ts`.

1. **Pickup Lifecycle (`PickupStateMachineService`)**:
   - `SUMMARY_READY` -> `CUSTOMER_CONFIRMED` -> `SETTLED` -> `OTP_VERIFIED` -> `INVOICED` -> `COMPLETED` (verified in Scenarios A, B, C, D, M, N, O, P, Q, R, S, T, U, V, W, X, AC, AD, AH).
   - `PickupsService.startJourney` blocks `EmployeeStatus.SUSPENDED` and blocks employees holding unresolved active `PaymentInstruction` records (Scenario AB).
2. **Transaction Authorization & Reservation (`PaymentAuthorizationService`, `FundAuthorizationService`)**:
   - `FundReservation`: `RESERVED` -> `COMMITTED` atomically with `TransactionAuthorization` (`COMMITTED`) and `PaymentInstruction` (`COMMITTED_NOT_DISPATCHABLE`).
   - Summary hash change invalidates prior authorization (Scenario F).
   - Mid-transaction failure (`INJECTED_TX_COMMIT_FAILURE`) rolls back instruction, settlement, exposure, and pickup state (Scenario K).
3. **Payout Instruction Lifecycle (`PayoutRuntimeService`, `PayoutEventService`)**:
   - `COMMITTED_NOT_DISPATCHABLE` -> `DISPATCH_ELIGIBLE` -> `DISPATCH_CLAIMED` -> `SUBMISSION_IN_PROGRESS` -> `PROVIDER_ACCEPTED` -> `SUCCESSFUL` (Scenarios A–D, N, X, AH).
   - Timeout path: `SUBMISSION_IN_PROGRESS` -> `UNKNOWN_OUTCOME` -> (authenticated `STATUS_ENQUIRY`, same `providerOperationId`, 0 duplicate submissions) -> `SUCCESSFUL` (Scenario Q).
   - Definitive failure path: `PROVIDER_ACCEPTED` / `SUBMISSION_IN_PROGRESS` -> `DEFINITIVELY_FAILED` -> opens `PayoutFinancialException` (Scenario S).
   - Conflicting / forged / amount-mismatched webhook evidence: transitions inbox to `RECONCILIATION_REQUIRED` and raises `SecurityOperationalAlert` without finalizing settlement (Scenario O).
   - Internal posting failure after external success: returns `PENDING_CONFIRMATION` (`pendingInternalFinalization: true`), creates `ELIGIBLE_FOR_INTERNAL_RETRY` recovery record + `FINANCIAL_POSTING_FAILURE` alert, and completes on retry with 0 duplicate external payouts (Scenario P).
4. **Settlement & Customer Continuation (`SettlementsService`)**:
   - Online completion (`UPI` or `BANK_TRANSFER`): `SettlementStatus.COMPLETED` with `PayoutStatus.PENDING_CONFIRMATION`, `canContinueJourney=false` until authoritative `SUCCESSFUL` confirmation sets `PayoutStatus.CONFIRMED` and `canContinueJourney=true` (Scenarios A, B, M, AH).
   - Unknown online payout cannot be overwritten to `CASH` via re-calling `verifyClosingOtpAndComplete` (Scenario AF).
5. **Recovery, Exceptions, Reversals & Controlled Repayment (`PayoutRecoveryService`, `PayoutFinancialExceptionService`)**:
   - Emergency `COMPANY` suspension blocks `ELIGIBLE_FOR_SAME_OP_RETRY` (`DEAD_LETTER` deferral, 0 submissions) and pre-submission `release`, while authenticated `recover` enquiry remains allowed (Scenarios R, AC).
   - Partial reversal (15,000p) updates `confirmedReversalPaise=15000`; full reversal marks `REVERSED`, retains exposure, and releases exposure only upon `recognizeFundsReturn` (Scenarios T, U).
   - Controlled repayment enforces maker-checker (`AWAITING_APPROVAL` -> `APPROVED_FOR_CONTROLLED_REPAYMENT`), obligates within unpaid ceiling, and consumes approval atomically once (`REPAYMENT_PENDING`, Scenario S, V).
6. **Financial Exposure & Journals (`FinancialSecurityService`, `FinancialPostingService`)**:
   - Every committed journal satisfies `SUM(debitPaise) === SUM(creditPaise)`.
   - Multi-scope exposure `$expr` ceiling enforces max thresholds and releases `reservedPaise` / `unknownOutcomePaise` on non-dispatch cleanup or final confirmation (Scenarios L, Q).
