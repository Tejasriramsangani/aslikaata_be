# ASLI KAATA — P6.3.7 Phased Acceptance Execution Plan (P6.3.7B–P6.3.7F)

> **Current Gate**: **P6.3.7B (Connected Financial Backend Acceptance) PASSED** (`33/33` tests covering all `35` scenarios `A–AI`, full `aslikaata_be` regression green, production execution remains disabled). **STOP before P6.3.7C** until explicit user & isolated MongoDB ReplicaSet environment approval is granted.

---

## Subphase P6.3.7B — Connected Financial Backend Acceptance (**PASSED — P6.3.7B**)
- **Scope**: End-to-end isolated HTTP/NestJS application controller -> guard -> pipe -> service -> outbox -> synthetic provider acceptance covering full operational & financial flows (`P0–P7.4`), DTO validation, RBAC/division isolation, step-up reauthentication, and error redaction using isolated in-memory/local harnesses (zero external network or live DB).
- **Evidence**: `test/payout-connected-p6-3-7b-part1.spec.ts` (`18/18` passed), `test/payout-connected-p6-3-7b-part2.spec.ts` (`15/15` passed covering `S–AI`), `docs/p6-3-7b-connected-acceptance-matrix.md`, `docs/p6-3-7b-confirmed-defects-and-corrections.md`.
- **Exit Gate**: **PASSED** (all 35 scenarios `A–AI` verified; `BANK_TRANSFER` completion & OTP `OtpDeliveryContext` DLT gating fixed and verified).

## Subphase P6.3.7C — Actual Isolated MongoDB ReplicaSet Acceptance
- **Scope**: Execute all 31 gated DB integration tests (`payout-database-acceptance-p6-2-7.spec.ts` Scenarios `1–25`, `pickup-atomic-completion.spec.ts`, `pickup-lifecycle.spec.ts`, `pricing-persistence.spec.ts`) against an **explicitly authorized, disposable local/isolated MongoDB ReplicaSet** (`ISOLATED_TEST_DB=true`, `RUN_REPLICA_SET_ACCEPTANCE=true`, `NODE_ENV !== 'production'`).
- **Entry Criteria**:
  1. P6.3.7B green.
  2. Separate explicit database environment approval & isolated ReplicaSet URI (never connecting to QA/staging/prod DBs).
- **Exit Gate**: Zero transaction leaks, zero index collisions, verified `$expr` exposure concurrency under parallel write load, verified atomic rollback & OTP single-use race safety.

## Subphase P6.3.7D — Cross-Application Acceptance (Admin, Employee, Customer)
- **Scope**: Live browser Playwright/E2E acceptance against an isolated test stack across `aslikaata_admin_fe`, `employee_fe`, and `customerApp_fe`: role permissions, WebSocket real-time updates, Admin Security Policy Maker-Checker, Risk Investigation (`allowedActions`), Emergency Suspensions, Employee fail-closed continuation blocking (incl. refresh/offline recovery), Customer beneficiary & payment status clarity.
- **Entry Criteria**:
  1. P6.3.7C green.
  2. Separate authorization for isolated local test servers + browser acceptance environment.
- **Exit Gate**: All cross-app journeys verified visually and functionally without console/500 errors or auth bypasses.

## Subphase P6.3.7E — Security, Concurrency, Recovery & Reliability Acceptance
- **Scope**: Parallel stress tests, crash/restart recovery drills (`UNKNOWN_OUTCOME`, `disasterRecoveryHold`, worker claim expiration), operational alert verification, online CI `npm audit` vulnerability scan across all 4 repos, and sandbox external adapter verification (once commercial provider / DLT / bank sandboxes are separately authorized).
- **Entry Criteria**: P6.3.7D green + internet CI audit access / authorized sandbox credentials.
- **Exit Gate**: Verified clean dependency audit (or triaged remediations), zero double-payouts under fault injection, verified external sandbox webhook/OTP roundtrips.

## Subphase P6.3.7F — Final Technical Readiness Verification
- **Scope**: Physical Android APK verification (`employee_fe`, `customerApp_fe`), CA accounting & legal retention signoff check, verification of all 18 prerequisites in `FinancialSecurityService.evaluateProductionActivationReadiness`, and controlled canary activation checklist.
- **Entry Criteria**: P6.3.7E green + commercial bank, provider, DLT/WhatsApp, accounting, and legal signoffs.
- **Exit Gate**: Formal production go-live authorization (separate from code implementation).
