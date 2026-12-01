# ASLI KAATA — P6.3.7B Test Boundary and Mock Register

> Distinguishes real production application services executed in P6.3.7B from isolated stateful persistence and synthetic external adapters.

## 1. Real Production Services & NestJS Components Executed (Unmocked Logic)
- **Domain & Financial Services**: `PickupsService`, `PickupStateMachineService`, `SettlementsService`, `BeneficiaryValidationService`, `BeneficiaryService`, `RecipientSafetyService`, `FundAuthorizationService`, `PaymentAuthorizationService`, `PayoutClaimService`, `PayoutAcceptanceService`, `PayoutRuntimeService`, `PayoutEventService`, `ProviderPayoutEvidenceVerifier`, `PayoutAccountingService`, `PayoutFinancialExceptionService`, `PayoutRecoveryService`, `FinancialSecurityService`, `FundingEvidenceService`, `StatementReconciliationService`, `PhysicalCashService`, `FinancialPostingService`, `PaymentCommunicationService`, `OutboxService`, `Fast2SmsService` (tested directly for DLT/production guard behavior).
- **NestJS HTTP Stack (Scenario AI)**: Real `Test.createTestingModule` with `IdentityModule`, `FundAuthorizationModule`, `PaymentAuthorizationModule`, `BeneficiaryModule`, `NotificationsModule`, `ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true })`, `JwtAuthGuard`, `RolesGuard`, `StaffAccessGuard`, `ApiResponseInterceptor`, `GlobalExceptionFilter`, and `supertest`.

## 2. Isolated Persistence & Transaction Boundary
- **`makeStore` (`test/helpers/p6-3-7b-connected-harness.ts`)**: Stateful in-memory Mongoose model double supporting nested dot-paths, `$or`/`$and`/`$in`/`$nin`/`$lt`/`$lte`/`$gt`/`$gte`/`$ne`, `$expr` (`$lte`/`$add`), `$set`/`$inc`/`$push`/`$addToSet`, `findOneAndUpdate`, `countDocuments`, and document `.save()`.
- **`transactions.runInTransaction`**: Snapshots all `makeStore` collections prior to execution and restores every collection on thrown error or injected commit failure (Scenario K).
- *Gap remaining until P6.3.7C*: Real MongoDB WiredTiger locks, unique index collision enforcement, and multi-document ReplicaSet `WriteConflict` retries are deferred to P6.3.7C.

## 3. Synthetic External Dependency Adapters (Zero Live Network Calls)
- **`smsService` (in connected harness)**: Captures OTP deliveries (`smsDeliveries[]`) including `OtpDeliveryContext` (`communicationPurpose`, `templateId`, `externalTemplateRef`, `authorizationId`, `expiresAt`, `variables`). `Fast2SmsService` itself is directly unit/security tested without network calls.
- **`verificationProvider` (`SYNTH_VERIFY_P`)**: Capability-compliant UPI & bank account verifier returning synthetic active names.
- **`payoutProvider` (`SYNTH_BANK_P` / `SYNTH_PREFUND_P`)**: Capability-compliant payout provider supporting configurable `ACCEPTED`, `PROCESSING`, `TIMEOUT`, and `DEFINITIVELY_FAILED` submission modes, plus HMAC-signed webhook and `STATUS_ENQUIRY` raw evidence generation.
- **`fundingConnectivity` (`SYNTH_FUND_BANK`)**: Returns deterministic synthetic balance (`5,000,000` paise) for `observeFunding`.
- **`commAdapter` (`FAST2SMS` synthetic channel adapter)**: Records `PaymentNotificationDelivery` outcomes without outbound SMS/WhatsApp/FCM traffic.
- **`reconSources` (`SYNTH_CSV_SRC`, `SYNTH_BANK_API_SRC`)**: Synthetic CSV statement ingestion fixtures.
