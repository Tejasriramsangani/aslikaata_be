# ASLI KAATA — P6.3.6 / P6.3.6A Financial Threat Model, Operational Runbooks & Readiness Matrix

## 1. Practical 23-Threat Financial Threat Model (Prompt Section 7)

| ID | Threat Scenario | Protected Assets | Implemented Primary Controls | Residual Risk & Honest Limitations | Verification Reference |
| :--- | :--- | :--- | :--- | :--- | :--- |
| T1 | Compromised customer account | Customer payout destination, authorization OTP | OTP purpose binding, customer ownership checks (`customerId`), expiry, atomic OTP consumption | SIM swap or unlocked physical customer phone | `payout-security-p6-3-6a-scenarios.spec.ts`, `payout-security-p6-3-6a-connected.spec.ts` |
| T2 | Compromised employee account / device | Pickup payout release, OTP trigger, beneficiary flow | `JwtStrategy` session validation, `EmployeeStatus.ACTIVE/APPROVED` check, session revocation on `SUSPENDED/REJECTED`, assignment & Service Location checks | Active phishing before suspension | `payout-security-p6-3-6a-scenarios.spec.ts`, `employees.service.ts` |
| T3 | Colluding employee attempting self-payment | Company payout funds | `RecipientSafetyService.compareAssignedEmployeeDestination` HMAC fingerprint check across active AND retained revoked employee identities (`SELF_PAYMENT_CONFLICT`), risk decision `REJECTED`, `SecurityOperationalAlert` | Undisclosed unrelated third-party mule account outside known employee destinations | `payout-security-p6-3-6a-connected.spec.ts` (Scenario C), `payout-security-p6-3-6a-scenarios.spec.ts` (Scenario 14) |
| T4 | Compromised or malicious internal admin / staff account | Security policies, risk decisions, repayments, suspensions | `JwtStrategy` (`HS256` allowlist, `UserStatus.ACTIVE` check), `adminLogin` disabled check, `deleteAdminUser` session revocation, `RolesGuard`, Maker-Checker separation | Stolen valid Super Admin token + reauthentication within TTL before manual revocation | `payout-security-p6-3-6a-scenarios.spec.ts` (Scenarios 1–10), `payout-security-p6-3-6a-connected.spec.ts` (Scenario H) |
| T5 | Unauthorized role escalation across staff roles | Finance actions, risk holds, emergency controls | `RolesGuard` & service checks denying `DISPATCHER` / `YARD_MANAGER` from finance/security approvals | Misconfigured DB role assignment requires periodic audit | `payout-security-p6-3-6a-scenarios.spec.ts` (Scenario 7) |
| T6 | Cross-Service-Location unauthorized query / mutation | Location exposure totals, reconciliation batches, enquiries, notifications | `AdminCredential.divisionId` validation against requested `divisionId` for `ACCOUNTANT`; `divisionId` required for non-Super-Admin | Multi-division accountant delegation model not supported without explicit reassignment | `payout-security-p6-3-6a-scenarios.spec.ts` (Scenarios 8–9), `payout-security-p6-3-6a-connected.spec.ts` (Scenario H) |
| T7 | Customer destination tampering between weighing & authorization | Approved UPI VPA / bank account & summary hash | Versioned `Beneficiary` (`version`), `PickupBeneficiarySelection` (`summaryHash`, `amountPaise`), `TransactionAuthorization` immutable snapshot | Customer must still review masked summary & OTP before disclosing code | `payment-authorization.service.ts`, `payout-security-p6-3-6a-connected.spec.ts` (Scenarios A–B) |
| T8 | Beneficiary verification bypass or stale verification | Verified destination integrity | `BENEFICIARY_NAME_POLICY_*`, expiry check (`verificationExpiresAt`), fingerprint match (`verificationFingerprint`), pre-dispatch `assertSourceReady` | Commercial verification provider onboarding pending | `payout-runtime.service.ts` (`assertSourceReady`), `beneficiary-validation.service.ts` |
| T9 | Repeated beneficiary changes & shared destination mule rings | Fraudulent destination swapping | `FinancialSecurityService.evaluateExposureAndRisk` signal checks (daily change velocity, shared destination fingerprint across unrelated customers, recent failed payout -> `REVIEW_REQUIRED` + alerts) | Unlinked synthetic customer accounts with unique phones/destinations | `financial-security.service.ts`, `beneficiary.service.ts` |
| T10 | OTP interception, brute-force, or wrong-purpose OTP replay | Transaction authorization completion | Purpose separation (`LOGIN_OTP` vs `ONLINE_TRANSACTION_AUTHORIZATION_OTP` vs `CASH_RECEIPT_ACKNOWLEDGMENT_OTP`), atomic `findOneAndUpdate` OTP attempt/consume, resend cooldown & max resend cap, `OTP_BRUTE_FORCE_THRESHOLD` alert | Live SMS/WhatsApp provider interception risk | `settlements.service.ts`, `payout-security-p6-3-6a-connected.spec.ts` (Scenario K) |
| T11 | Blind OTP notification retry causing duplicate OTP exposure or outbox leak | Transaction OTP confidentiality | Outbox & `PaymentCommunicationService` exclude raw OTPs (`sanitizeMetadata` allowlist), `hasTemplatesForEnvironment` validation, no blind retry on `UNKNOWN_OUTCOME` delivery | External SMS vendor log retention | `payout-security-p6-3-6.spec.ts`, `payout-security-p6-3-6a-connected.spec.ts` (Scenario K) |
| T12 | Negative, zero, fractional, unsafe integer, or NoSQL-operator-injected request | Ledger & policy integrity | DTO whitelist (`forbidNonWhitelisted`), `Number.isSafeInteger` > 0 checks, key/operator sanitization | MongoDB ReplicaSet transaction integration gated until DB acceptance | `payout-security-p6-3-6a-scenarios.spec.ts` (Scenarios 29–32) |
| T13 | Concurrent financial exposure limit exhaustion (race condition) | Company, location, employee & funding exposure ceilings | `FinancialExposureBucket` conditional `$expr: { $lte: [{ $add: ['$reservedPaise', amount] }, limit] }` atomic updates inside transactions + `FinancialExposureReservation` unique index | Multi-instance concurrent DB test written (`Scenarios 20–25`), awaiting live MongoDB ReplicaSet execution | `financial-security.service.ts`, `payout-security-p6-3-6a-connected.spec.ts` (Scenario E), `payout-database-acceptance-p6-2-7.spec.ts` |
| T14 | Duplicate external payout submission after timeout or worker crash | Company bank balance (double payout) | `PayoutClaimService` fenced claim + durable `submissionIntentAt` + deterministic `providerOperationId`; `UNKNOWN_OUTCOME` retains operation & exposure | Provider side bugs violating idempotency key contract | `payout-runtime.service.ts`, `payout-security-p6-3-6a-connected.spec.ts` (Scenario F) |
| T15 | Forged, replayed, or cross-environment financial webhook | Ledger balances, payout settlement status | Raw-body HMAC/signature verification (`ProviderPayoutEvidenceVerifier`), `PayoutEvidenceInbox` deduplication, `WEBHOOK_AUTH_FAILURE` alert, zero ledger mutation | Webhook secret rotation depends on secret-manager discipline | `payout-event.service.ts`, `payout-security-p6-3-6a-connected.spec.ts` (Scenario I) |
| T16 | Forged or unverified CSV bank statement upload authorizing payout/repayment | Ledger & controlled repayment authorization | `UNVERIFIED_UPLOAD` origin marking, CSV formula neutralization, `STATEMENT_IMPORT` suspension check, rejects statement-driven repayment (`payout-exception.service.ts` / `reconciliation`) | Verified bank API statement adapter pending commercial bank onboarding | `statement-reconciliation.service.ts`, `payout-security-p6-3-6a-connected.spec.ts` (Scenario M) |
| T17 | External payout succeeded but internal accounting posting failed | Financial ledger & exposure reconciliation | Preserves `UNDER_INVESTIGATION` / `EXTERNAL_SUCCESS_INTERNAL_POSTING_PENDING`, triggers `FINANCIAL_POSTING_FAILURE` alert, recovers internal ledger only without double payout | Manual accounting reconciliation still required when accounts mapping changes | `payout-event.service.ts`, `payout-security-p6-3-6a-connected.spec.ts` (Scenario J) |
| T18 | Premature premature payout release vs emergency suspension race | Active outbound disbursement | Re-evaluates `assertNotSuspended` (`EXTERNAL_DISPATCH`) & `evaluateExposureAndRisk` right before `provider.payoutCreation.execute` inside `runOnce` | External network packet already dispatched sub-millisecond before suspension commit | `payout-runtime.service.ts`, `payout-security-p6-3-6a-connected.spec.ts` (Scenario G) |
| T19 | Premature production payout activation with incomplete prerequisites | Real company bank funds | Fail-closed 18-check `evaluateProductionActivationReadiness` across security policy, accounting policy, funding policy, templates, mandatory DI services | Production secrets & commercial approvals outside repo scope | `financial-security.service.ts`, `payout-security-p6-3-6a-connected.spec.ts` (Scenario N) |
| T20 | Communication callback / delivery webhook forging payment success | Settlement & instruction states | `PaymentCommunicationService.processDeliveryCallback` only updates delivery tracking records and fails closed when adapter is unsupported; never touches `PaymentInstruction` / `Settlement` | Delivery tracking accuracy depends on vendor webhook support | `payment-communication.service.ts`, `payout-security-p6-3-6a-scenarios.spec.ts` (Scenarios 88–89) |
| T21 | Raw secret / bank account / UPI handle leakage in API errors, logs, or UI | Confidentiality & PCI/PII hygiene | `GlobalExceptionFilter` Bearer/bank-digit redaction, `sanitizeSecuritySummary`, masked destination strings (`cu***ec@okbank`, `XXXX3456`) | Legacy uncaught stack traces outside Nest HTTP filter if stdout scraped externally | `global-exception.filter.ts`, `payout-security-p6-3-6a-scenarios.spec.ts` (Scenario 42, 99) |
| T22 | Disaster recovery backup restore replaying historical payouts or OTPs | Company bank balance & customer OTP validity | Durable `disasterRecoveryHold` suspension fence (`payout-recovery.service.ts`), OTP challenge expiry + consumption flags, zero auto-replay | Restore pipeline operator must apply DR hold per runbook R16 | `payout-recovery.service.ts`, `payout-security-p6-3-6a-connected.spec.ts` (Scenario L) |
| T23 | Unsafe provider endpoint configuration (HTTP, localhost, SSRF, mock OTP in prod) | Production external transport integrity | `validateEnv` production checks + `assertSafeProviderUrl` (`https:` only, blocks localhost/private IPs/credentials in URL, domain allowlist) | DNS rebinding if infrastructure resolver lacks egress firewall | `validate-env.ts`, `financial-security.service.ts`, `payout-security-p6-3-6a-scenarios.spec.ts` (Scenarios 28, 79) |

---

## 2. Structured Operational Runbooks (All 18 Scenarios — Prompt Section 63)

### R1. Unknown Payout Outcome (`UNKNOWN_OUTCOME`)
- **Trigger**: Timeout, network error, or ambiguous provider response after `submissionIntentAt` recorded.
- **Responsible Roles**: Super Admin, Senior Finance Accountant.
- **Permitted Safe Actions**: Inspect `PayoutEvidenceInbox` and risk alerts; verify `providerOperationId` matches; execute authenticated read-only `POST /admin/payout-instructions/:id/status-enquiry` (Super Admin); await verified webhook or enquiry proof; keep customer status `UNDER_INVESTIGATION`.
- **Prohibited Actions**: Do NOT issue a duplicate payout; do NOT release exposure reservation early; do NOT pay via employee personal funds or manual cash fallback.
- **Required Evidence**: `providerOperationId`, provider request correlation ID, `PayoutRuntimeEvent` submission audit, authenticated enquiry response or webhook raw signature log.

### R2. External Payout Provider Outage
- **Trigger**: Repeated `PROVIDER_OUTAGE` / `SUBMISSION_TIMEOUT` / `RATE_LIMITED` failures or provider status page incident.
- **Responsible Roles**: Super Admin, On-call Operations Lead.
- **Permitted Safe Actions**: Place `PayoutSuspensionScope` (`COMPANY` or `PROVIDER`, plus `EXTERNAL_DISPATCH` / `NEW_COMMITMENT`) via Admin UI; leave status enquiry active for in-flight items; monitor `SecurityOperationalAlert` feed.
- **Prohibited Actions**: Do NOT switch unapproved providers on the fly in env vars; do NOT convert pending online pickups into cash settlements automatically.
- **Required Evidence**: Suspension record reason, timestamped provider incident notice, list of paused `PaymentInstruction` IDs.

### R3. Insufficient Company Funding Account Balance (`FUNDING_INSUFFICIENCY`)
- **Trigger**: `FUNDING_INSUFFICIENT` runtime block or `FUNDING_INSUFFICIENCY` alert.
- **Responsible Roles**: Super Admin, Treasury / Senior Accountant.
- **Permitted Safe Actions**: Freeze `EXTERNAL_DISPATCH` / `COMPANY` payout releases; confirm bank statement & treasury sweep; once topped up, re-observe funding balance and verify fresh `FundingEvidence` (`VALID`) before resuming.
- **Prohibited Actions**: Do NOT bypass funding check (`FundingEvidenceService`); do NOT settle obligations out of employee pockets.
- **Required Evidence**: Fresh `FundingEvidence` observation record, bank funding transfer UTR, audit log of suspension & resumption.

### R4. Suspected Employee Self-Payment (`SELF_PAYMENT_CONFLICT`)
- **Trigger**: `RecipientSafetyService` block (`EMPLOYEE_SELF_PAYMENT_MATCH`), `FinancialRiskDecisionRecord` `REJECTED`, or `SELF_PAYMENT_SUSPICION` alert.
- **Responsible Roles**: Super Admin, Risk Investigator / Internal Audit.
- **Permitted Safe Actions**: Freeze pickup payout & open Risk Investigation (`assignRiskInvestigator`); preserve legitimate customer payable obligation; audit employee payment identity fingerprints & past pickups; reassign pickup or suspend employee if collusion verified.
- **Prohibited Actions**: Do NOT force-release payment to the flagged destination; do NOT erase revoked employee identity fingerprints; do NOT mark customer pickup paid.
- **Required Evidence**: Risk decision `decisionId`, matched destination fingerprint reference, employee assignment record, customer beneficiary KYC verification.

### R5. Compromised Employee Account
- **Trigger**: Suspicious device/login activity or lost employee phone.
- **Responsible Roles**: Super Admin, Ops Manager.
- **Permitted Safe Actions**: Transition employee status to `SUSPENDED` via `EmployeesService.setEmployeeStatus` (immediately revokes all `Session` docs and emits `employee.status_changed`); suspend `EMPLOYEE` payout scope if active pickups are in flight; rotate device push tokens.
- **Prohibited Actions**: Do NOT delete historical audit/pickup records; do NOT allow continued payout release for the suspended employee.
- **Required Evidence**: Employee suspension audit log, session revocation count, audit of recent pickups/beneficiary selections under that employee.

### R6. Compromised Admin Account
- **Trigger**: Unauthorized policy proposal/approval, anomalous login IP, or credential leak suspicion.
- **Responsible Roles**: Super Admin (independent peer).
- **Permitted Safe Actions**: Disable/delete compromised admin user (`IdentityService.deleteAdminUser` revokes all active admin sessions); immediately trigger `COMPANY` emergency suspension; audit `SecurityAuditRecord` and `FinancialSecurityPolicy` changes; rotate JWT secrets if signing key exposure suspected.
- **Prohibited Actions**: Same admin must NEVER investigate or lift controls they touched.
- **Required Evidence**: Revoked session IDs, recent `SecurityAuditRecord` dump, policy diff check.

### R7. Conflicting Financial Evidence (`CONFLICTING_FINANCIAL_EVIDENCE`)
- **Trigger**: Provider webhook / enquiry / statement conflicts on amount, method, currency, destination, or state (`PaymentInstruction` vs `PayoutFinancialPostingRecord`).
- **Responsible Roles**: Super Admin, Finance Controller.
- **Permitted Safe Actions**: Instruction enters `RECONCILIATION_REQUIRED`; open `PayoutFinancialException` (`INVESTIGATING`); retain exposure lock; inspect raw verified payloads in `PayoutEvidenceInbox`.
- **Prohibited Actions**: Do NOT coerce settlement to `CONFIRMED`; do NOT overwrite existing posted journal entries in place (only append offsetting adjustment entries).
- **Required Evidence**: Conflicting provider reference(s), bank statement line item, `PayoutFinancialException` ID.

### R8. External Provider Success with Internal Ledger Posting Failure (`FINANCIAL_POSTING_FAILURE`)
- **Trigger**: `PayoutEventService` receives verified `CONFIRMED` evidence while `PayoutAccountingService` / `FinancialLedgerService` throws.
- **Responsible Roles**: Super Admin, Finance Controller.
- **Permitted Safe Actions**: System keeps instruction in `RECONCILIATION_REQUIRED` / customer `UNDER_INVESTIGATION` and raises `FINANCIAL_POSTING_FAILURE` alert; fix ledger account mapping / DB issue and invoke internal posting recovery ONLY (`PayoutRecoveryService` / exception internal recovery).
- **Prohibited Actions**: NEVER re-submit an external payout request; NEVER edit historical balances directly without double-entry `FinancialJournal`.
- **Required Evidence**: Verified external provider UTR/reference, failed posting error reference, recovery journal ID.

### R9. Duplicate Payout Suspicion
- **Trigger**: Two instructions, bank debit lines, or provider references associated with one pickup / settlement / repayment.
- **Responsible Roles**: Super Admin, Finance Controller.
- **Permitted Safe Actions**: Place immediate `COMPANY` or `PICKUP` suspension; inspect `PaymentInstruction.idempotencyKey`, `providerOperationId`, and `StatementTransaction` matches; open `PayoutFinancialException` and initiate recovery/reversal tracking.
- **Prohibited Actions**: Do NOT suppress statement mismatch or alter `idempotencyKey` uniqueness constraints.
- **Required Evidence**: Bank statement debits, `PaymentInstruction` IDs, `ReconciliationMatch` IDs, duplicate alert record.

### R10. Partial or Full Payout Reversal
- **Trigger**: Verified reversal webhook or statement return (`REVERSED` / `PARTIAL_REVERSAL`).
- **Responsible Roles**: Accountant (location-scoped) & Super Admin.
- **Permitted Safe Actions**: `FinancialSecurityService.transitionExposureState('REVERSED' / 'RETURNED_FUNDS_RELEASED')` keeps unreturned exposure locked; inspect customer bank/UPI failure reason (`beneficiary` status); if genuine recoverable failure, obtain controlled repayment authorization (`approveControlledRepayment` with recent reauth & approved destination).
- **Prohibited Actions**: Do NOT authorize repayment on stale/unverified/self-payment-flagged destination; do NOT reuse an expired `PaymentInstruction`.
- **Required Evidence**: Reversal event ID, ledger reversal journal ID, verified updated beneficiary evidence, controlled repayment approval audit.

### R11. Statement Authenticity Dispute
- **Trigger**: Discrepancy or suspected tampering on `UNVERIFIED_UPLOAD` CSV statement vs bank portal / API.
- **Responsible Roles**: Super Admin, Finance Audit.
- **Permitted Safe Actions**: Place `STATEMENT_IMPORT` suspension; verify against signed bank portal PDF/official SFTP or bank API feed; block any repayment authorizations or exception closures linked to the batch (`unverifiedUpload` blocks repayment confirmation).
- **Prohibited Actions**: NEVER mark payouts `CONFIRMED` or approve controlled repayments solely from `UNVERIFIED_UPLOAD` CSV files.
- **Required Evidence**: Batch SHA-256 checksum, official bank statement download, discrepancy report.

### R12. Communication Provider Outage (SMS / WhatsApp / Push)
- **Trigger**: Communication adapter failures, rate limits, or `COMMUNICATION_DELIVERY_FAILURE` alerts.
- **Responsible Roles**: Operations Engineer, Super Admin.
- **Permitted Safe Actions**: Suspend `COMMUNICATION_DELIVERY` scope if vendor degrades globally; verify in-app status endpoints still reflect honest payment state; monitor bounded delivery retries without duplicating already-unknown OTP deliveries.
- **Prohibited Actions**: NEVER return raw OTPs in fallback push/admin/employee UI endpoints or logs.
- **Required Evidence**: `PaymentNotificationDelivery` failure categories, provider HTTP status logs (redacted).

### R13. Missing Approved Communication Template
- **Trigger**: `Template` missing or not `EXTERNALLY_APPROVED` in target environment (`ONLINE_TRANSACTION_AUTHORIZATION_OTP` / payment notifications).
- **Responsible Roles**: Compliance / Admin Ops.
- **Permitted Safe Actions**: Fail closed (online OTP generation & production readiness readiness check block automatically); register template DLT/WABA approval evidence and approve with maker-checker + recent auth.
- **Prohibited Actions**: NEVER fall back to generic login OTP templates or unapproved free-form text for transaction authorization.
- **Required Evidence**: DLT Principal Entity & template ID approval screenshot/certificate, WhatsApp Meta approval payload.

### R14. Emergency Company-Wide Suspension
- **Trigger**: Active fraud event, critical ledger mismatch, compromised signing key, or regulator/bank directive.
- **Responsible Roles**: Super Admin.
- **Permitted Safe Actions**: Trigger `POST /admin/payout-instructions/suspensions` with scope `COMPANY` (or `NEW_COMMITMENT` + `EXTERNAL_DISPATCH` + `COMMUNICATION_DELIVERY`); verify runtime stops claiming/submitting immediately; notify field & finance leads.
- **Prohibited Actions**: Do NOT restart workers with bypassed flags (`PAYOUT_EMERGENCY_SUSPENDED` remains enforced in DB + config).
- **Required Evidence**: Incident ticket ID, Admin actor ID, recent auth timestamp, suspension record ID.

### R15. Controlled Suspension Removal
- **Trigger**: Underlying incident resolved & verified.
- **Responsible Roles**: Independent Super Admin (must NOT be the creator of strict/company suspensions where segregation applies) with fresh `< 15 min` step-up authentication.
- **Permitted Safe Actions**: Execute readiness check, confirm no unresolved `CRITICAL` alerts, confirm DR holds inspected; call controlled resume endpoint (`resumeScope`) with documented resolution reason; verify exposure ceilings remain intact and no historical queued failures auto-replay unexpectedly.
- **Prohibited Actions**: Creator self-lifting strict/company holds; lifting suspension without re-validating funding/security policies.
- **Required Evidence**: Independent reviewer ID, recent reauth proof, resolution audit reference, clean readiness snapshot.

### R16. Disaster Recovery & Database Restore (`disasterRecoveryHold`)
- **Trigger**: Restoration of MongoDB snapshot/oplog after infrastructure failure or corruption.
- **Responsible Roles**: Super Admin, Infrastructure Lead.
- **Permitted Safe Actions**: Ensure `PAYOUT_EXECUTION_ENABLED=false` & workers disabled before DB online; apply/verify `disasterRecoveryHold` on restored instructions (`PayoutRecoveryService`); reconcile all `SUBMISSION_IN_PROGRESS` / `UNKNOWN_OUTCOME` rows against provider statements before any future submission; historical OTP challenges expire un-replayed.
- **Prohibited Actions**: NEVER auto-replay restored in-flight instructions or historical OTP challenges after restore.
- **Required Evidence**: Snapshot restore UTC timestamp, provider statement reconciliation diff covering recovery gap, explicit DR clear signoff.

### R17. Suspected Credential / Signing Key Exposure
- **Trigger**: Secret leak in CI, developer machine, vendor incident, or suspicious HMAC check.
- **Responsible Roles**: Super Admin, Infrastructure Security Lead.
- **Permitted Safe Actions**: Immediate `COMPANY` suspension; rotate `JWT_ACCESS_SECRET` (invalidates sessions), `PAYOUT_CREDENTIAL_REFERENCE`, `PAYOUT_WEBHOOK_SECRET_REFERENCE`, and re-encrypt/re-fingerprint with `BENEFICIARY_KEY_VERSION=2` (`BENEFICIARY_ENCRYPTION_KEY_V2` / `BENEFICIARY_FINGERPRINT_KEY`) if encryption key impacted; re-sync employee identity fingerprints if fingerprint key rotates.
- **Prohibited Actions**: Do NOT delete previous ciphertexts before re-encryption completes; do NOT keep old HMAC secrets active past grace window.
- **Required Evidence**: Key rotation ticket, rotated key version metadata, invalidated session count.

### R18. Production Activation Blocked
- **Trigger**: `GET /admin/financial-security/readiness` returns `eligible: false` with non-empty `blockers`.
- **Responsible Roles**: Super Admin, CTO / Finance Controller.
- **Permitted Safe Actions**: Inspect exact blockers list (e.g., missing active `PRODUCTION` maker-checker `FinancialSecurityPolicy`, missing approved accounting/funding policies, unapproved DLT/WABA templates, missing mandatory DI services, `NODE_ENV=production` execution disabled). Resolve each prerequisite formally and document in P6.3.7 signoff.
- **Prohibited Actions**: NEVER patch/bypass `evaluateProductionActivationReadiness` or toggle prod flags without satisfying all 18 checks.
- **Required Evidence**: Passing JSON snapshot of `evaluateProductionActivationReadiness`, external bank/provider/DLT/DB signoff artifacts.

---

## 3. Data Retention & Privacy Readiness Matrix (Prompt Section 60 — 10 Categories)

| # | Record / Data Category | Schema / Store | Sensitivity | Minimum Verification / Retention Rule | Legal & Accounting Signoff Status |
| :--- | :--- | :--- | :--- | :--- | :--- |
| 1 | Encrypted Beneficiaries & Version History | `Beneficiary`, `BeneficiaryEvent` | High PII / Bank Details | Retain encrypted history & masked destination refs while financial obligations/audits active; **no automated purge** without legal signoff | `PENDING_LEGAL_ACCOUNTING_CONFIRMATION` |
| 2 | Pickup Beneficiary Selections | `PickupBeneficiarySelection` | Financial Binding | Bound to pickup settlement lifecycle; retain immutable audit trail | `PENDING_LEGAL_ACCOUNTING_CONFIRMATION` |
| 3 | Employee Payment Identity Fingerprints | `EmployeeProfile.paymentIdentityFingerprints`, `EmployeePaymentIdentityEvent` | Fraud / Insider Control | Retain **both active AND revoked** keyed HMAC fingerprints permanently or per statutory fraud-retention window (Section 14 rule) | `PENDING_LEGAL_CONFIRMATION` |
| 4 | Transaction Authorizations & Payment Instructions | `TransactionAuthorization`, `PaymentInstruction`, `PaymentAuthorizationEvent` | Core Financial Record | Statutory accounting ledger retention (minimum multi-year Indian tax/company law target; configurable policy, zero auto-delete) | `PENDING_ACCOUNTING_CONFIRMATION` |
| 5 | Financial Ledger, Journals, Postings & Exceptions | `FinancialAccount`, `FinancialJournal`, `FinancialJournalEntry`, `PayoutFinancialPostingRecord`, `PayoutFinancialException` | Core Accounting Record | Append-only immutable accounting ledger; **never purged** automatically | `PENDING_ACCOUNTING_CONFIRMATION` |
| 6 | Bank/Provider Statements & Reconciliation | `StatementSource`, `StatementImportBatch`, `StatementTransaction`, `ReconciliationMatch`, `ReconciliationPeriodClosure` | External Financial Proof | Retain batches, hashes & closure records per statutory audit retention | `PENDING_ACCOUNTING_CONFIRMATION` |
| 7 | OTP Challenges (`OtpChallenge`) | `OtpChallenge` | Auth Secret / High Security | Short expiry (`OTP_TTL_SECONDS`) + atomic single-use marking; **never store raw OTP in notification metadata/outbox/logs**; purge only via approved TTL review | `ENFORCED_IN_SOURCE_TTL_REVIEW_PENDING` |
| 8 | Payment Notification Deliveries | `PaymentNotificationDelivery` | Masked Comms Record | Strict allowlist `sanitizeMetadata` only (masked destination, formatted INR); retain delivery proof for customer dispute resolution | `ENFORCED_IN_SOURCE_RETENTION_PENDING` |
| 9 | Security Risk Decisions, Exposure & Alerts | `FinancialRiskDecisionRecord`, `FinancialExposureBucket`, `FinancialExposureReservation`, `SecurityOperationalAlert` | Security Investigation | Retain all risk holds, investigation notes, release approvals & alert histories for audit traceability | `PENDING_COMPLIANCE_CONFIRMATION` |
| 10 | Immutable Security & General Audit Logs | `SecurityAuditRecord`, `AuditLog` | Compliance / Non-Repudiation | Append-only schema hooks / write-once discipline; no delete endpoint exposed | `PENDING_COMPLIANCE_CONFIRMATION` |

---

## 4. Dependency & Application Security Review (Prompt Section 61)

### 4.1 Offline Vulnerability Scan Observation (Honest Reporting)
- **Attempted Command**: `npm audit --json` in `aslikaata_be`.
- **Actual Observed Result**: Failed with network error `getaddrinfo ENOTFOUND registry.npmjs.org` because this workspace environment has no outbound internet/npm-registry access.
- **Compliance Statement**: No clean vulnerability scan is fabricated or assumed; live `npm audit` against advisory databases must be executed in an internet-enabled CI/staging runner prior to P6.3.7 release.

### 4.2 Manifest & Lockfile Inspection Across All 4 Repositories
- **Existing Lockfiles Preserved**: `package-lock.json` retained untouched across all 4 repositories; **zero dependency upgrades or package installations performed**.
- **`aslikaata_be` (`package.json`)**:
  - Core framework: `@nestjs/common`, `@nestjs/core`, `@nestjs/config`, `@nestjs/platform-express` (`^12.0.1`), `@nestjs/jwt` (`^12.0.2`), `mongoose` (`^9.10.4`), `bcrypt` (`^6.0.0`), `class-validator` (`^0.15.1`), `class-transformer` (`^0.5.1`), `ioredis` (`^6.0.0`), `socket.io` (`^4.8.4`), `firebase-admin` (`^14.5.0`).
  - Usage verified: Native Node `node:crypto` used for AES-256-GCM encryption, HMAC-SHA256 webhook/fingerprint verification, and `timingSafeEqual`; no custom YAML/XML parsers, no `eval`/`Function` constructors, no arbitrary server-side image/PDF shell converters on payment uploads, CSV import strictly parsed in-memory with `UNVERIFIED_UPLOAD` origin separation and formula sanitization (`=`, `+`, `-`, `@`).
- **Frontends (`aslikaata_admin_fe`, `employee_fe`, `customerApp_fe`)**:
  - Frameworks: `next` (`16.3.8`), `react` (`19.2.8`), `react-dom` (`19.2.8`), `socket.io-client` (`^4.8.4`), `@capacitor/core` (`^8.6.0` on mobile apps).
  - Usage verified: Zero dangerous HTML injection (`dangerouslySetInnerHTML`) in payment security screens, no provider API secrets or encryption keys stored in `NEXT_PUBLIC_*` env vars, fail-closed journey continuation gating in Employee App.

---

## 5. Backup & Disaster Recovery Procedure (Prompt Section 62)

1. **Before Restore**: Keep `NODE_ENV=production` with `PAYOUT_EXECUTION_ENABLED=false`, recovery worker disabled, reconciliation worker disabled, communication worker disabled.
2. **Database Restore Execution** (Operational — outside repo): Restore MongoDB ReplicaSet snapshot + oplog to target isolation cluster; verify collection indexes match schema definitions.
3. **Mandatory Post-Restore Holds**:
   - Mark/retain `PayoutRecoveryService` `disasterRecoveryHold` on restored instructions in `SUBMISSION_IN_PROGRESS`, `PROVIDER_ACCEPTED`, `PROCESSING`, `PENDING_CONFIRMATION`, or `UNKNOWN_OUTCOME` AND ensure `COMPANY` emergency suspension is active (`PayoutSuspensionScope`).
   - Verify no historical `OtpChallenge` can be replayed (`expiresAt` past & `usedAt` preserved).
4. **Reconciliation Gate**: Reconcile provider transaction reports/statements from `snapshotTimestamp - overlapWindow` to `now` via `StatementReconciliationService` and `status-enquiry` before clearing DR hold (`clearDisasterRecoveryHold` with Super Admin + recent reauth).

---

## 6. Consolidated 24-Domain Production Readiness Matrix (Prompt Section 72)

| # | Domain | Code / Test Status | External / Operational Readiness | Overall Production Activation Status |
| :--- | :--- | :--- | :--- | :--- |
| 1 | Admin & Staff Authentication (`HS256`, expiry, active check, step-up reauth) | `IMPLEMENTED AND VERIFIED` | Staging E2E / MFA policy pending | `READY_FOR_STAGING_ACCEPTANCE` |
| 2 | Role-Based Access Control (`RolesGuard`, Finance separation) | `IMPLEMENTED AND VERIFIED` | RBAC audit pending | `READY_FOR_STAGING_ACCEPTANCE` |
| 3 | Service Location Isolation (`AdminCredential.divisionId` scoping) | `IMPLEMENTED AND VERIFIED` | Multi-location DB test pending | `READY_FOR_STAGING_ACCEPTANCE` |
| 4 | Customer Ownership & IDOR Prevention | `IMPLEMENTED AND VERIFIED` | Browser E2E pending | `READY_FOR_STAGING_ACCEPTANCE` |
| 5 | Employee Assignment & Active Status Enforcement | `IMPLEMENTED AND VERIFIED` | Android device check pending | `READY_FOR_STAGING_ACCEPTANCE` |
| 6 | Employee Self-Payment Guard (Active + Revoked Identities) | `IMPLEMENTED AND VERIFIED` | Legal collusion policy pending | `READY_FOR_STAGING_ACCEPTANCE` |
| 7 | Beneficiary Encryption, Versioning & Verification | `IMPLEMENTED AND VERIFIED` | Verification provider onboarding pending | `BLOCKED_EXTERNAL_PROVIDER` |
| 8 | Beneficiary Change Fraud Signals (`REVIEW_REQUIRED`) | `IMPLEMENTED AND VERIFIED` | Threshold calibration pending | `READY_FOR_STAGING_ACCEPTANCE` |
| 9 | Transaction Authorization Binding & OTP Abuse Controls | `IMPLEMENTED AND VERIFIED` | Live DB TX concurrency run pending | `READY_FOR_DB_ACCEPTANCE` |
| 10 | Immutable Payout Instructions & Fenced Claim/Submission | `IMPLEMENTED AND VERIFIED` | Production execution disabled; DB TX pending | `BLOCKED_COMMERCIAL_AND_DB` |
| 11 | Security Policy Maker-Checker Lifecycle | `IMPLEMENTED AND VERIFIED` | Active production policy unapproved | `BLOCKED_POLICY_SIGNOFF` |
| 12 | Atomic Exposure Reservations & Multi-Scope Ceilings | `IMPLEMENTED AND VERIFIED` | MongoDB ReplicaSet atomic run pending | `READY_FOR_DB_ACCEPTANCE` |
| 13 | Deterministic Risk Evaluation (13 Signals, 9+ Boundaries) | `IMPLEMENTED AND VERIFIED` | Limit calibration pending | `READY_FOR_STAGING_ACCEPTANCE` |
| 14 | Persisted Risk Investigation Workflow (`allowedActions` + Maker-Checker) | `IMPLEMENTED AND VERIFIED` | Admin browser E2E pending | `READY_FOR_STAGING_ACCEPTANCE` |
| 15 | Emergency Suspension (11 Scopes + Pre-Dispatch Fence) | `IMPLEMENTED AND VERIFIED` | Ops drill pending | `READY_FOR_STAGING_ACCEPTANCE` |
| 16 | Financial Evidence Webhooks, Status Enquiry & Inbox Dedup | `IMPLEMENTED AND VERIFIED` | Commercial provider webhook secret pending | `BLOCKED_EXTERNAL_PROVIDER` |
| 17 | Accounting Ledger, Exceptions & Controlled Repayment | `IMPLEMENTED AND VERIFIED` | Company accounting signoff & DB pending | `BLOCKED_ACCOUNTING_AND_DB` |
| 18 | Statement Normalization, Reconciliation & CSV Restrictions | `IMPLEMENTED AND VERIFIED` | Bank SFTP/API feed pending | `BLOCKED_COMMERCIAL_BANK` |
| 19 | Payment Communications, Templates & Outbox Wiring | `IMPLEMENTED AND VERIFIED` | DLT & WhatsApp template approval pending | `BLOCKED_TEMPLATE_APPROVAL` |
| 20 | Real-Time WebSocket & API Input/Exception Hardening | `IMPLEMENTED AND VERIFIED` | Redis cluster staging test pending | `READY_FOR_STAGING_ACCEPTANCE` |
| 21 | Fail-Closed Employee Journey & Security UX | `IMPLEMENTED AND VERIFIED` | Physical Android APK check pending | `READY_FOR_DEVICE_ACCEPTANCE` |
| 22 | Customer Clear Payment & Security Messaging | `IMPLEMENTED AND VERIFIED` | Physical Android + Browser check pending | `READY_FOR_DEVICE_ACCEPTANCE` |
| 23 | Admin Financial Security, Investigation & Suspension UI | `IMPLEMENTED AND VERIFIED` | Browser E2E acceptance pending | `READY_FOR_BROWSER_ACCEPTANCE` |
| 24 | Centralized Production Activation Guards, Metrics, Alerts & DR | `IMPLEMENTED AND VERIFIED` | Offline `npm audit` -> online CI scan pending | `PRODUCTION_DISABLED_FAIL_CLOSED` |
