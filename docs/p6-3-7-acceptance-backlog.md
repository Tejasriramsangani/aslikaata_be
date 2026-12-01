# ASLI KAATA — Consolidated P6.3.7 Acceptance Backlog

> Separated strictly by verification and maturity category per P6.3.7A Section 32. Production execution remains **DISABLED**.

## 1. Verified Source Implementation (P6.3.7A Audited)
- `P0–P2` Pickup booking, Service Location ownership, weighing, integer-paise valuation, operational vs financial separation, plus P6.3.7A fix enforcing `EmployeeStatus.APPROVED` in `PickupsService.startJourney` and `markArrived`.
- `P3` Internal employee spending authorization (`FundAuthorizationService`).
- `P4` Encrypted/fingerprinted beneficiaries, versioning, verification expiry & active/revoked employee self-payment block (`BeneficiaryService`, `RecipientSafetyService`).
- `P5–P5.1` Transaction authorization binding, OTP purpose separation, cooldown/max-resends, atomic `findOneAndUpdate` OTP consumption (`PaymentAuthorizationService`, `SettlementsService`).
- `P6.1–P6.2.7A` Provider-independent runtime, fenced claims, funding evidence, raw-body webhooks, enquiries, retries, DR holds.
- `P6.3.1–P6.3.2A` Double-entry accounting, exceptions, compensation, repayment maker-checker, obligation caps.
- `P6.3.4` Canonical statement normalization, allocation ceilings, formula-safe export, `UNVERIFIED_UPLOAD` origin block.
- `P6.3.5` Template-gated comms, Outbox triggers, stale suppression, allowlisted metadata, fail-closed callbacks.
- `P6.3.6–P6.3.6A` Auth hardening, step-up reauth, `$expr` atomic exposure + P6.3.7A `transitionExposureState` concurrency/cleanup fix, 13-signal risk engine, Risk Investigation UI/API, 11 suspensions, 18 prod gates.
- `P7.1–P7.4` Physical cash custody, issuance, pickup reservation, acknowledgment separation, cash reconciliation.

## 2. Incomplete Source Implementation
- **External Commercial Adapters Only**: Live payout provider HTTP SDK, commercial bank statement API/SFTP adapter, and Fast2SMS DLT `template_id` parameter binding remain intentionally unimplemented/synthetic until P6.3.7E commercial onboarding.

## 3. Isolated Acceptance Passed
- Full `aslikaata_be` Vitest regression including all 35 P6.3.7B connected backend acceptance scenarios `A–AI` (`payout-connected-p6-3-7b-part1.spec.ts` & `payout-connected-p6-3-7b-part2.spec.ts`), HTTP controller + `JwtAuthGuard` + `RolesGuard` + `ValidationPipe` (`Scenario AI`), `npm run build`, targeted `oxlint` (0 errors), `git diff --check`.
- `SettlementsService.verifyClosingOtpAndComplete` `BANK_TRANSFER` completion defect fixed and `ISmsService` / `Fast2SmsService` DLT `OtpDeliveryContext` enforcement verified in isolated harness.
- `aslikaata_admin_fe`, `employee_fe` (`test:s4` 6/6), and `customerApp_fe` (`test:s3` 6/6) `tsc --noEmit`, `npm run build`, and targeted ESLint (unchanged in P6.3.7B).

## 4. Isolated Acceptance Incomplete
- Online `npm audit` vulnerability scan across all 4 repositories (offline sandbox lacks registry DNS).

## 5. Actual Database Acceptance Pending (P6.3.7C Mandatory Gate)
- All **31** gated tests in `aslikaata_be`:
  - `test/integration/payout-database-acceptance-p6-2-7.spec.ts` (**25** payout/security ReplicaSet scenarios `1–25`).
  - `test/integration/pickup-atomic-completion.spec.ts` (**1** test), `pickup-lifecycle.spec.ts` (**1** test), `test/pricing-persistence.spec.ts` (**4** tests).

## 6. External Provider, Commercial Bank & Template Approvals Pending
- Commercial payout/verification aggregator selection, sandbox/production credentials, HMAC/mTLS webhook validation.
- Corporate bank account onboarding, statement API/SFTP feed, CA accounting & 10-category legal retention signoff.
- DLT Principal Entity + SMS/WhatsApp Meta template approvals (`ONLINE_TRANSACTION_AUTHORIZATION_OTP`, `CASH_RECEIPT_ACKNOWLEDGMENT_OTP`, payout/reversal notices).

## 7. Browser & Physical Android Acceptance Pending (P6.3.7D / P6.3.7F)
- Live Playwright/browser journeys across `aslikaata_admin_fe`, `employee_fe`, `customerApp_fe`.
- Physical Capacitor Android APK verification for Employee & Customer apps.

## 8. Controlled Production Acceptance Pending (P6.3.7E–F)
- Load/concurrency/crash-recovery/alerting soak under P6.3.7E, all 18 gates passing in `evaluateProductionActivationReadiness`, and phased canary authorization.
