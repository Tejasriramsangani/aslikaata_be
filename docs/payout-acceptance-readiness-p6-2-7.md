# ASLI KAATA — P6.2.7 Provider Acceptance & Operational Readiness Guide

## 1. Acceptance Level Separation
ASLI KAATA strictly separates acceptance into five independent levels:
- **LEVEL 1 — Source Implementation**: TypeScript modules, NestJS DI wiring, Mongoose schemas, and fail-closed guards (`npm run build`, `oxlint`).
- **LEVEL 2 — Isolated Functional Testing**: Synthetic fixtures and isolated adapters (`test/payout-acceptance-p6-2-7.spec.ts`, `test/payout-recovery-p6-2-6*.spec.ts`, `test/payout-evidence-closure-p6-2-5a.spec.ts`, `test/payout-closure-p6-2-4a.spec.ts`). Does **not** prove MongoDB concurrency or external bank acceptance.
- **LEVEL 3 — Actual MongoDB ReplicaSet Acceptance**: Transactional OTP consumption, unique index enforcement, fenced `claimVersion` concurrency, and outbox/inbox atomicity (`test/integration/payout-database-acceptance-p6-2-7.spec.ts`, currently **NOT PERFORMED** pending dedicated ReplicaSet authorization).
- **LEVEL 4 — External Provider Sandbox Acceptance**: Authorized sandbox credentials, webhook HMAC/mTLS verification, status enquiry, idempotency retention, and reversal behavior for the selected commercial provider (**NOT PERFORMED** until banking partner selection and sandbox onboarding).
- **LEVEL 5 — Controlled Production Activation & Real-Money Acceptance**: Explicitly blocked (`NODE_ENV=production` / `DISABLED` bindings) until Levels 1–4 pass and formal commercial & accounting sign-off (P6.3.1–P6.3.2) is complete.

## 2. Provider Selection & Capability Mapping
ASLI KAATA has not finalized its commercial banking or payout provider. All core workflows are provider-independent across:
- Payout Execution (`PAYOUT_PROVIDER`)
- UPI & Bank Beneficiary Verification (`BENEFICIARY_VERIFICATION_PROVIDER`)
- Funding Connectivity (`PAYOUT_FUNDING_CONNECTIVITY`)
- Authenticated Evidence Verification (`PAYOUT_EVIDENCE_ADAPTERS`)
- Statement Reconciliation (`PAYOUT_STATEMENT_RECONCILIATION_PROVIDER`)

Inspect live readiness and capability matrix via `GET /api/v1/admin/payout-instructions/provider-readiness` and `GET /api/v1/admin/payout-instructions/acceptance-matrix`.

## 3. Commercial Banking Readiness (Scrap Trading Model)
ASLI KAATA purchases household scrap directly and resells collected materials to dealers/businesses (non-marketplace, sole proprietorship, non-GST status). Inspect `GET /api/v1/admin/payout-instructions/commercial-readiness` for the blocking onboarding checklist:
- Sole proprietorship eligibility & business current account confirmation
- Written scrap-trading use-case approval & KYC / non-GST acceptance
- Explicit merchant entitlements for payout APIs and beneficiary verification
- Verified fee schedule, transaction/daily limits, funding & settlement SLA, and escalation contacts

## 4. Actual Database Acceptance Prerequisites (Level 3)
- **Implementation Status**: All 11 executable MongoDB ReplicaSet integration test bodies are implemented in `test/integration/payout-database-acceptance-p6-2-7.spec.ts` (0 TODOs remaining).
- **Execution Status**: **NOT PERFORMED** (skipped by default; actual transaction and index acceptance pending dedicated ReplicaSet authorization).

Run only against a dedicated, isolated MongoDB ReplicaSet (never staging/production):
- Set `RUN_REPLICA_SET_ACCEPTANCE=true`, `ISOLATED_TEST_DB=true`, and `MONGODB_REPLICA_SET_URI=<isolated-uri>` (URIs containing `prod`, `production`, `staging`, or `mongodb+srv` are rejected)
- Verify unique indexes (`PaymentInstruction.pickupId`, `PaymentInstruction.authorizationId`, `PayoutEvidenceInbox.(providerId, environment, eventId)`, `PayoutRecoveryRecord.instructionId`)
- Execute `test/integration/payout-database-acceptance-p6-2-7.spec.ts`

## 5. External Sandbox Acceptance Procedure (Level 4)
1. Configure isolated sandbox adapter credentials and webhook secret in an approved sandbox environment.
2. Verify merchant context, funding source balance observation, and beneficiary verification entitlements.
3. Execute UPI and Bank Transfer test payouts with synthetic test destinations and compare observed vs expected outcomes.
4. Exercise webhook signature verification, duplicate webhook delivery, status enquiry, idempotency retention window, timeout recovery, and documented reversal events.
5. Record any unsupported sandbox capabilities (e.g., partial reversals or instant reversals) accurately in the capability matrix without substituting mocked evidence.

## 6. Operational Controls & Escalation
- **Failure Investigation**: `POST /api/v1/admin/payout-instructions/recovery/:recoveryId/investigate`
- **Emergency Suspension / Resumption**: `POST /api/v1/admin/payout-instructions/suspensions` & `.../suspensions/resume` across `COMPANY`, `PROVIDER`, `FUNDING_SOURCE`, `PAYMENT_METHOD`, `SERVICE_LOCATION`, and `EMPLOYEE` scopes.
- **Controlled Replacement**: Requires authenticated `DEFINITIVELY_FAILED` evidence in `PayoutEvidenceInbox` (`request-replacement` → `approve-replacement`).
- **Disaster Recovery Clearance**: Requires authenticated reconciliation evidence in `PayoutEvidenceInbox` (`clear-dr-hold`).
- **Production Activation Restriction**: Production execution remains disabled by default and fails closed if any provider, funding, recovery, or accounting mapping guard is missing.
