# ASLI KAATA — P6.3.4 Statement Reconciliation & Financial Matching Architecture

## 1. Provider-Independent Design
Statement reconciliation is decoupled from any specific commercial bank or payout aggregator (`RazorpayX`, `ICICI`, `Axis`, `Cashfree`, etc.). Each source is registered via `StatementSource` with versioned `sourceId`, `sourceType`, `providerId`, `environment`, `merchantContext`, `fundingContextId`, `maskedAccountRef`, and explicit `capabilities` maturity (`DOCUMENTED`, `IMPLEMENTED`, `CONFIGURED`, `MERCHANT_ENTITLED`, `EXTERNALLY_ACCEPTED`, `UNSUPPORTED`, `UNVERIFIED`). Production statement sources start in `DRAFT` and never auto-activate.

## 2. Canonical CSV Format
Required header columns:
`externalTransactionId,transactionAt,direction,amount,currency,classification`
Optional correlation columns:
`originalTransactionRef,providerPayoutRef,bankTransactionRef,utrOrRrn,relatedOriginalRef,reversalRef,fee,tax`
- `amount`, `fee`, and `tax` accept positive decimal INR strings with at most 2 decimal places (`parseDecimalRupeesToPaise`), stored strictly as integer paise.
- Exported CSV reports escape leading `=`, `+`, `-`, `@`, `\t`, `\r` characters (`sanitizeCsvCell`) to prevent spreadsheet formula injection.

## 3. Provenance, Deduplication & Coverage
- Uploaded CSV files default to `UNVERIFIED_UPLOAD` (`verificationStatus: 'UNVERIFIED'`) and require independent maker-checker verification (`verifyImportBatch`, `importedBy !== actor.userId`).
- Repeated identical imports are idempotent by `importKey`; overlapping rows are deduplicated by `rowFingerprint`; conflicting financial payloads for the same `externalTransactionId` are preserved in `conflictingPayloads` and raise `PROVIDER_EVIDENCE_CONFLICT`.
- Incomplete pagination or period gaps mark `coverageStatus: 'INCOMPLETE'` and block full period closure.
- Opening/closing balance checks verify `closingBalancePaise === openingBalancePaise + confirmedCredits - confirmedDebits` in integer paise, or report `UNAVAILABLE` when balances are absent.

## 4. Matching, Exceptions, Manual Approval & Scheduling
- Automatic matching requires exact reference + amount + currency + provider + environment + funding context correlation; amount-only matches produce `MATCH_CANDIDATE` only.
- Unmatched or conflicting items create/update `PayoutFinancialException` records; missing internal journals trigger `EXTERNAL_SUCCESS_INTERNAL_POSTING_PENDING` without initiating a second external payout.
- Manual matching enforces `proposeManualMatch` -> `approveManualMatch` / `rejectManualMatch` maker-checker separation, `proposalHash` validation, and aggregate `allocatedPaise <= amountPaise` ceilings.
- Scheduled reconciliation (`runScheduledReconciliationBatch`) remains disabled in production and awaits MongoDB ReplicaSet + commercial bank acceptance.
