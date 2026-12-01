# ASLI KAATA — P6.3.7A Source Audit Findings, Test Quality & DB Acceptance Plan

## 1. Confirmed Source Defects Identified & Fixed in P6.3.7A

### CRITICAL Findings
- **None remaining in isolated source scope.** All previously identified critical payout, auth, self-payment, exposure, webhook, and production activation controls have real enforcement boundaries.

### HIGH Findings (Identified During P6.3.7A Audit & Fixed in Source)
1. **Employee Active Status Not Enforced at `PickupsService.startJourney` / `markArrived` (`aslikaata_be/src/modules/pickups/pickups.service.ts`)**
   - *Finding*: `PickupsService.startJourney` and `markArrived` loaded `employeeProfileModel.findOne({ userId: employeeUserId })` and checked profile existence, but did NOT verify `employee.status === EmployeeStatus.APPROVED`. A recently suspended employee with an un-expired session could pass the departure profile lookup unless caught by session revocation.
   - *Fix Applied*: Added explicit `if (employee.status && employee.status !== EmployeeStatus.APPROVED)` `ForbiddenException` guards in `startJourney` and `markArrived` plus `status: EmployeeStatus.APPROVED` in the `startJourney` atomic `updateOne` fence.
   - *Verification*: Covered in `test/payout-security-p6-3-6a-scenarios.spec.ts` (`P6.3.7A audit fixes — ... suspended employee startJourney block`).

2. **Exposure Reservation State Transition Concurrency & `unknownOutcomePaise` Cleanup (`aslikaata_be/src/modules/payment-authorization/financial-security.service.ts`)**
   - *Finding*: In `FinancialSecurityService.transitionExposureState`, the non-release branch (`UNKNOWN_OUTCOME`, `CONFIRMED`, `REVERSED`) used `updateOne({ _id }, { $set: { status } })` without atomic `{ status: priorStatus }` fencing, risking duplicate bucket increments under concurrent recovery/webhook events; additionally, transitioning out of `UNKNOWN_OUTCOME` into `CONFIRMED` or `DEFINITIVELY_FAILED_RELEASED` did not decrement `unknownOutcomePaise`.
   - *Fix Applied*: Switched transitions to atomic `findOneAndUpdate({ _id: res._id, status: priorStatus }, ...)` (returning early if concurrently modified) and added `-res.amountPaise` cleanup on `unknownOutcomePaise` when leaving `UNKNOWN_OUTCOME`.
   - *Verification*: Covered in `test/payout-security-p6-3-6a-scenarios.spec.ts` (`P6.3.7A audit fixes — Exposure UNKNOWN->CONFIRMED cleanup idempotency...`).

### MEDIUM Findings (Documented Architectural / External Boundaries)
1. **`Fast2SmsService` DLT Template-ID Routing Pending External DLT Approval (`aslikaata_be/src/modules/identity/sms/fast2sms.service.ts`)**
   - *Observation*: `SettlementsService.getClosingCode` properly enforces `PaymentCommunicationService.validateTemplateForDelivery` (`ONLINE_TRANSACTION_AUTHORIZATION_OTP` / `CASH_RECEIPT_ACKNOWLEDGMENT_OTP`) and fail-closes in `NODE_ENV=production` unless an `EXTERNALLY_APPROVED` template exists. However, `Fast2SmsService.sendOtp` currently supports only Quick SMS (`route: 'q'`) and generic Fast2SMS `route: 'otp'` (`variables_values: otp`) rather than DLT `template_id` parameter binding, because DLT Principal Entity and template IDs are externally pending.
   - *Status*: `BLOCKED BY EXTERNAL DEPENDENCY` (safe in production because `validateTemplateForDelivery` fail-closes).
2. **Pre-existing `customerApp_fe` Trailing Whitespace (`customerApp_fe/src/components/booking/CategoryStep.tsx:108`)**
   - *Observation*: Repository-wide `git diff --check` exits `2` on unrelated S3 booking file `CategoryStep.tsx:108`; preserved untouched per hygiene rules.

### LOW Findings
1. **Test-Mock `no-thenable` Warnings (4 warnings in `oxlint`)**:
   - *Observation*: `test/payout-security-p6-3-6.spec.ts` (2 warnings) and `test/payout-security-p6-3-6a-connected.spec.ts` (2 warnings) intentionally define `.then` on Mongoose query chain test doubles so `await model.findOne(...)` and `await model.findOne(...).exec()` both work in isolated tests. Zero errors/warnings in `src/`.
2. **Original P0–P5.1 Verbatim Prompt Texts Unavailable in Repository `docs/`**:
   - *Observation*: `aslikaata_be/docs/` begins at P6.2.2B/P6.2.3/P6.3.x docs; P0–P5.1 requirements were audited directly against actual module implementations and regression tests.

---

## 2. Test Quality Audit (Real Logic vs Mock Boundaries)

| Suite / Test Group | What Is Exercised for Real | What Is Mocked / Isolated | Assessment |
| :--- | :--- | :--- | :--- |
| `payout-security-p6-3-6a-connected.spec.ts` (15 tests, incl. Section 6.7 NestJS DI) | Real NestJS `Test.createTestingModule` DI wiring + real chained service instances (`PaymentAuthorizationService`, `PayoutRuntimeService`, `PayoutEventService`, `FinancialSecurityService`, `PayoutRecoveryService`, `StatementReconciliationService`, `OutboxService`, `PaymentCommunicationService`) | Stateful `makeStore` replacing Mongoose collections; synthetic `PayoutProvider` & `ProviderPayoutEvidenceAdapter` | **Strong connected business-logic verification** (tests failure, timeout, forged HMAC, rollback, suspensions, STALE suppression). Real MongoDB TX concurrency remains gated for P6.3.7C. |
| `payout-security-p6-3-6a-scenarios.spec.ts` (7 tests) & `payout-security-p6-3-6.spec.ts` (2 tests) | Real `JwtStrategy`, `RolesGuard`, `validateEnv`, `GlobalExceptionFilter`, `FinancialSecurityService`, `PaymentCommunicationService`, `PickupsService`, `compareAssignedEmployeeDestination` | Lightweight model stubs (`findOne`, `findOneAndUpdate`, `create`) | **Strong boundary unit coverage**; strengthened in P6.3.7A for `transitionExposureState` idempotency & `startJourney` suspended-employee guard. |
| `payout-safety-closure-p6-3-2a.spec.ts`, `payout-accounting-p6-3-1.spec.ts`, `payout-reconciliation-p6-3-4.spec.ts`, `payout-p6-3-3-app-integration.spec.ts`, `payout-communications-p6-3-5.spec.ts` | Real service classes, double-entry journal builders, CSV normalizers, obligation math, state transitions | `makeStore` in-memory Mongoose stores; passthrough `runInTransaction` | Validates business logic cleanly; does NOT prove real WiredTiger write-conflict retries or unique index collisions (covered by P6.3.7C). |
| `employee_fe` `test:s4` (6/6) & `customerApp_fe` `test:s3` (6/6) | Real rate formatting, catalog mapping, offline cache rules | Node `--test` scripts without live DOM/browser APIs | Payment security UI (`FinancialSecurityScreen.tsx`, `PickupCompletedScreen.tsx`, `CustomerTransactionAuthorizationStatus.tsx`) verified via `tsc` + Next production build + ESLint; live browser acceptance pending P6.3.7D. |

---

## 3. Gated Database Acceptance Audit (All 31 Skipped Tests)

1. **`test/integration/payout-database-acceptance-p6-2-7.spec.ts` (25 tests | Gated on `MONGODB_REPLICA_SET_URI` + `ISOLATED_TEST_DB=true` + `RUN_REPLICA_SET_ACCEPTANCE=true` + `NODE_ENV!=='production'`)**
   - **Scenarios 1–11 (P6.2.x)**: Real schemas (`TransactionAuthorization`, `FundReservation`, `VerificationChargeAuthorization`, `PaymentInstruction`, `PayoutEvidenceInbox`, `PayoutRecoveryRecord`, `Settlement`) — tests unique index enforcement, `$transaction` rollback preserving inbox, fenced recovery lease contention, single-use replacement consumption.
   - **Scenarios 12–19 (P6.3.1–P6.3.6)**: Real schemas (`PayoutFinancialPostingRecord`, `FinancialJournal`, `PayoutFinancialException`, `PayoutAccountingPolicy`, `StatementTransaction`, `ReconciliationMatch`, `PaymentNotificationDelivery`, `FinancialSecurityPolicy`) — tests balanced postings, concurrent reconciliation allocation ceilings, unique maker-checker policies, notification idempotency.
   - **Scenarios 20–25 (P6.3.6A)**: Real schemas (`FinancialExposureBucket`, `FinancialExposureReservation`, `OtpChallenge`, `PayoutSuspensionScope`, `FinancialRiskDecisionRecord`, `SecurityAuditRecord`, `PaymentInstruction`, `OutboxEvent`) — tests real MongoDB `$expr` ceiling contention, concurrent OTP consumption race, suspension fencing, atomic risk+audit persistence, DR hold + outbox atomicity.
   - **Logic vs DB Primitive Assessment**: Directly validates **actual production Mongoose schemas, unique compound indexes, and MongoDB ReplicaSet transaction semantics** (not generic DB hello-world checks). Cleanup requirement: dedicated disposable ReplicaSet DB dropped after run.
2. **`test/integration/pickup-atomic-completion.spec.ts` (1 test | Gated on `RUN_PERSISTED_LIFECYCLE`)** — Real atomic rollback of settlement, invoice, OTP, and pickup completion on mid-TX failure.
3. **`test/integration/pickup-lifecycle.spec.ts` (1 test | Gated on `RUN_PERSISTED_LIFECYCLE`)** — Real persisted pickup request -> assign -> complete lifecycle.
4. **`test/pricing-persistence.spec.ts` (4 tests | Gated on `PRICING_QA_PERSISTENCE=true`)** — Real MongoDB persistence of scrap catalog models, KG/piece acquisition receipts, and concurrent catalog publishing.

---

## 4. Offline Dependency & Hygiene Summary
- **Dependency Audit**: `npm audit` remains **NOT PERFORMED** in this offline environment (`getaddrinfo ENOTFOUND registry.npmjs.org`); no package upgrades were made and all `package-lock.json` files remain preserved. Do **not** claim vulnerability-free status until online CI `npm audit` executes in P6.3.7E/F.
