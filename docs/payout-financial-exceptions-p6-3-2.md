# ASLI KAATA — P6.3.2 Financial Exceptions, Compensation & Controlled Repayment

## 1. Financial Exception Lifecycle & Classification
`PayoutFinancialException` (`payoutfinancialexceptions`) + `PayoutFinancialExceptionEvent` (`payoutfinancialexceptionevents`) track 20 exception categories across:
- **Statuses**: `OPEN`, `UNDER_INVESTIGATION`, `AWAITING_AUTHORITATIVE_EVIDENCE`, `AWAITING_ACCOUNTING_REVIEW`, `AWAITING_APPROVAL`, `APPROVED_FOR_INTERNAL_CORRECTION`, `INTERNAL_CORRECTION_PENDING`, `INTERNAL_CORRECTION_COMPLETED`, `APPROVED_FOR_CONTROLLED_REPAYMENT`, `REPAYMENT_PENDING`, `RECONCILIATION_REQUIRED`, `RESOLVED`, `REJECTED`.
- **Severity**: `INFORMATIONAL`, `REVIEW_REQUIRED`, `HIGH_PRIORITY`, `CRITICAL_FINANCIAL_RISK`.
- **Deduplication**: Enforced via unique `exceptionKey`; material conflicts increment `conflictingEvidenceCount` and append to `evidenceReferences` without overwriting prior evidence.

## 2. Reversal Compensation vs. Independent Funds Return
- **Customer Obligation Restoration**: Recorded via `PayoutAccountingService.postAuthenticatedReversalCompensation` (`PAYOUT_REVERSAL_FULL` / `PAYOUT_REVERSAL_PARTIAL`), preserving original confirmed journals.
- **Company Funds Return**: Recorded separately via `PayoutFinancialExceptionService.recordFundsReturn` (`Debit: BANK | PROVIDER_HELD_FUNDS`, `Credit: REVERSAL_CLEARING`), preventing fabricated bank credits and enforcing `fundsReturnedPaise <= confirmedReversedPaise`.

## 3. Controlled Compensation & Fee Refund Ceilings
- **Maker-Checker Compensation**: `proposeCompensation` → `approveAndPostCompensation` requires `proposedBy !== actor.userId` and posts compensating journals via `FinancialPostingService` (never editing finalized journals).
- **Fee Refund Ceiling**: `PayoutAccountingService.postProviderFeeRefund` enforces `cumulativeRefundedPaise + refundPaise <= original.amountPaise`.

## 4. Controlled Repayment & Replacement Lineage
- **Eligibility**: Blocked for uncertain outcomes (`EXTERNAL_PAYMENT_OUTCOME_UNKNOWN`), unresolved conflicts (`conflictingEvidenceCount > 0`), or incomplete reversal compensation.
- **Obligation Calculation**: `maxAllowed = amountPaise - effectivePaidPaise - previouslyReplacedPaise` (integer paise).
- **Maker-Checker & Single-Use Consumption**: `requestControlledRepayment` → `approveControlledRepayment` (`Super Admin`, `repaymentRequestedBy !== actor.userId`) → `consumeRepaymentApprovalAndCreateInstruction` atomically consumes approval and creates an immutable `PaymentInstruction` (`COMMITTED_NOT_DISPATCHABLE`) for `PayoutRuntimeService`.

## 5. Role & Service Location Restrictions & External Dependencies
- `SUPER_ADMIN` (company-wide), `ACCOUNTANT` (scoped `divisionId`), `DISPATCHER` (read-only exception visibility; prohibited from posting journals or approving repayments).
- **External Dependencies**: Live MongoDB ReplicaSet acceptance (`test/integration/payout-database-acceptance-p6-2-7.spec.ts`, NOT PERFORMED), commercial banking/provider onboarding, and P6.3.3 frontend integration remain separate.
