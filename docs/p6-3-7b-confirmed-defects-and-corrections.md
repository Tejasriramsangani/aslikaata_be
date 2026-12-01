# ASLI KAATA — P6.3.7B Confirmed Defects and Corrections

## 1. Confirmed Source Defects Found & Fixed During P6.3.7B

### DEF-637B-01: `BANK_TRANSFER` Authorization Rejected at OTP Completion (`HIGH`)
- **Location**: `src/modules/settlements/settlements.service.ts` lines 847–853 (`verifyClosingOtpAndComplete`).
- **Root Cause**: Authorization-to-settlement method mapping used a binary ternary (`authorization.method === 'CASH' ? SettlementType.CASH : SettlementType.UPI`), classifying `BANK_TRANSFER` authorizations as `SettlementType.UPI` and rejecting every `BANK_TRANSFER` completion with `ConflictException('Payment method changed...')`.
- **Correction**: Updated mapping to handle `CASH -> SettlementType.CASH`, `BANK_TRANSFER -> SettlementType.BANK_TRANSFER`, and `UPI -> SettlementType.UPI`.
- **Verification**: Scenario B (`payout-connected-p6-3-7b-part1.spec.ts`) executes a full `BANK_TRANSFER` pickup journey through OTP verification, commitment, dispatch, webhook finalization, and balanced journal posting.

### DEF-637B-02: Financial Transaction OTP Transport Lacked Validated DLT Template Context (`MEDIUM-HIGH`)
- **Locations**:
  - `src/modules/identity/sms/sms.interface.ts`
  - `src/modules/identity/sms/fast2sms.service.ts`
  - `src/modules/settlements/settlements.service.ts` lines 538–588 (`getClosingCode`).
- **Root Cause**: `SettlementsService.getClosingCode` validated the approved template via `PaymentCommunicationService.validateTemplateForDelivery`, but `ISmsService.sendOtp(mobile, otp, purpose)` dropped template metadata before transport, and `Fast2SmsService` only supported generic `route: 'otp'` without DLT template enforcement.
- **Correction**:
  - Added optional `OtpDeliveryContext` (`communicationPurpose`, `templateId`, `externalTemplateRef`, `authorizationId`, `expiresAt`, `variables`) to `ISmsService.sendOtp`.
  - Updated `SettlementsService.getClosingCode` to forward the validated template context (`ONLINE_TRANSACTION_AUTHORIZATION_OTP` / `CASH_RECEIPT_ACKNOWLEDGMENT_OTP`).
  - Updated `Fast2SmsService.sendOtp` to fail closed on financial transaction OTPs missing approved `externalTemplateRef` when `route: 'otp'` or `NODE_ENV === 'production'` is active, and wired `route: 'dlt'` payload support (`sender_id`, `message: externalTemplateRef`, `variables_values`).
- **Verification**: Scenarios A, B, and J verify `OtpDeliveryContext` propagation and production mock-SMS blocking.

## 2. Harness / Test-Expectation Issues Resolved During P6.3.7B Execution
- Corrected webhook test fixtures in `part1.spec.ts` / `part2.spec.ts` to read `providerPayoutReference` from the persisted `PaymentInstruction` rather than `PayoutRuntimeService.runOnce` return object.
- Aligned `p6-3-7b-connected-harness.ts` `accountingPolicies`, `reconSources` (`fundingContextId`, `sourceVersion`), P7 physical cash env stubs, and `verifyAndNormalize` `reversalAmountPaise` mapping with real Mongoose schema fields.
- Fixed `createIsolatedNestHttpApp` `OUTBOX_SERVICE` provider override so NestJS DI compiles cleanly alongside `IdentityModule` and `FundAuthorizationModule`.
