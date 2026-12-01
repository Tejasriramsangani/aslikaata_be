import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { FundAuthorizationModule } from '../fund-authorization/fund-authorization.module.js';
import { FinancialLedgerModule } from '../finance/financial-ledger.module.js';
import { OutboxModule } from '../outbox/outbox.module.js';
import { DatabaseModule } from '../../common/database/database.module.js';
import { Settlement, SettlementSchema } from '../settlements/schemas/settlement.schema.js';
import { Pickup, PickupSchema } from '../pickups/schemas/pickup.schema.js';
import { EmployeeProfile, EmployeeProfileSchema } from '../employees/schemas/employee-profile.schema.js';
import { User, UserSchema } from '../identity/schemas/user.schema.js';
import { Division, DivisionSchema } from '../routing/schemas/division.schema.js';
import { Beneficiary, BeneficiarySchema, BeneficiaryEvent, BeneficiaryEventSchema, PickupBeneficiarySelection, PickupBeneficiarySelectionSchema } from '../beneficiaries/beneficiary.schema.js';
import { FundPolicy, FundPolicySchema, FundReservation, FundReservationSchema } from '../fund-authorization/schemas/fund-authorization.schema.js';
import { AdminCredential, AdminCredentialSchema } from '../identity/schemas/admin-credential.schema.js';
import { PaymentInstruction, PaymentInstructionSchema, TransactionAuthorization, TransactionAuthorizationSchema, PaymentAuthorizationEvent, PaymentAuthorizationEventSchema, PayoutProviderEvent, PayoutProviderEventSchema, PayoutRuntimeEvent, PayoutRuntimeEventSchema, PayoutEvidenceInbox, PayoutEvidenceInboxSchema } from './payment-authorization.schema.js';
import { VerificationChargeAuthorization, VerificationChargeAuthorizationSchema, VerificationEntitlementPolicy, VerificationEntitlementPolicySchema, VerificationPolicyEvent, VerificationPolicyEventSchema } from './verification-entitlement.schema.js';
import { FundingEvidence, FundingEvidenceSchema, FundingPolicy, FundingPolicySchema } from './funding-evidence.schema.js';
import { VerificationEntitlementService } from './verification-entitlement.service.js';
import { FundingEvidenceService } from './funding-evidence.service.js';
import {
  PayoutRecoveryEvent,
  PayoutRecoveryEventSchema,
  PayoutRecoveryRecord,
  PayoutRecoveryRecordSchema,
  PayoutRetryPolicy,
  PayoutRetryPolicySchema,
  PayoutSuspensionScope,
  PayoutSuspensionScopeSchema,
} from './payout-recovery.schema.js';
import { PayoutRecoveryService } from './payout-recovery.service.js';
import { PayoutAcceptanceService } from './payout-acceptance.service.js';
import {
  PayoutAccountingPolicy,
  PayoutAccountingPolicySchema,
  PayoutFinancialPostingRecord,
  PayoutFinancialPostingRecordSchema,
} from './payout-accounting.schema.js';
import { PayoutAccountingService } from './payout-accounting.service.js';
import {
  PayoutFinancialException,
  PayoutFinancialExceptionEvent,
  PayoutFinancialExceptionEventSchema,
  PayoutFinancialExceptionSchema,
} from './payout-exception.schema.js';
import { PayoutFinancialExceptionService } from './payout-exception.service.js';
import {
  ReconciliationMatch,
  ReconciliationMatchSchema,
  ReconciliationPeriodClosure,
  ReconciliationPeriodClosureSchema,
  ReconciliationRun,
  ReconciliationRunSchema,
  StatementImportBatch,
  StatementImportBatchSchema,
  StatementSource,
  StatementSourceSchema,
  StatementTransaction,
  StatementTransactionSchema,
} from './statement-reconciliation.schema.js';
import { StatementReconciliationService } from './statement-reconciliation.service.js';
import { AdminStatementReconciliationController } from './statement-reconciliation.controller.js';
import {
  FinancialExposureBucket,
  FinancialExposureBucketSchema,
  FinancialExposureReservation,
  FinancialExposureReservationSchema,
  FinancialRiskDecisionRecord,
  FinancialRiskDecisionRecordSchema,
  FinancialSecurityPolicy,
  FinancialSecurityPolicySchema,
  SecurityAuditRecord,
  SecurityAuditRecordSchema,
  SecurityOperationalAlert,
  SecurityOperationalAlertSchema,
} from './financial-security.schema.js';
import { FinancialSecurityService } from './financial-security.service.js';
import { AdminFinancialSecurityController } from './financial-security.controller.js';
import {
  PAYOUT_PROVIDER_OVERRIDES,
  type PayoutProviderOverrides,
  resolveBeneficiaryVerificationProvider,
  resolveEvidenceAdapters,
  resolveFundingConnectivityProvider,
  resolvePayoutProvider,
  resolveStatementReconciliationProvider,
} from './payout-provider-registry.js';
import { PAYOUT_EVIDENCE_VERIFIER, PayoutEventService } from './payout-event.service.js';
import { PayoutClaimService } from './payout-claim.service.js';
import { PayoutBeneficiaryLink, PayoutBeneficiaryLinkSchema } from './payout-beneficiary-link.schema.js';
import { PayoutBeneficiaryLinkService } from './payout-beneficiary-link.service.js';
import { BENEFICIARY_VERIFICATION_PROVIDER, PAYOUT_FUNDING_CONNECTIVITY, PAYOUT_PROVIDER, PAYOUT_RECIPIENT_SAFETY, PAYOUT_STATEMENT_RECONCILIATION_PROVIDER } from './provider.tokens.js';
import { PayoutRuntimeService } from './payout-runtime.service.js';
import { PaymentAuthorizationService } from './payment-authorization.service.js';
import { OperationsModule } from '../operations/operations.module.js';
import { CustomerTransactionAuthorizationController, EmployeeTransactionAuthorizationController, AdminTransactionAuthorizationController } from './payment-authorization.controller.js';
import { BeneficiaryValidationService } from './beneficiary-validation.service.js';
import { CustomerBeneficiaryValidationController } from './beneficiary-validation.controller.js';
import { RecipientSafetyService, EmployeePaymentIdentityEvent, EmployeePaymentIdentityEventSchema } from './recipient-safety.service.js';
import { RecipientSafetyController, RecipientSafetyReviewController } from './recipient-safety.controller.js';
import { AdminPayoutEnquiryController, PayoutEvidenceWebhookController } from './payout-evidence.controller.js';
import { PAYOUT_EVIDENCE_ADAPTERS, ProviderPayoutEvidenceVerifier } from './payout-evidence-verifier.js';

@Module({
  imports: [FundAuthorizationModule, FinancialLedgerModule, OutboxModule, DatabaseModule, OperationsModule, MongooseModule.forFeature([
    { name: TransactionAuthorization.name, schema: TransactionAuthorizationSchema },
    { name: PaymentInstruction.name, schema: PaymentInstructionSchema },
    { name: PaymentAuthorizationEvent.name, schema: PaymentAuthorizationEventSchema },
    { name: PayoutProviderEvent.name, schema: PayoutProviderEventSchema },
    { name: PayoutRuntimeEvent.name, schema: PayoutRuntimeEventSchema },
    { name: PayoutEvidenceInbox.name, schema: PayoutEvidenceInboxSchema },
    { name: Settlement.name, schema: SettlementSchema },
    { name: Pickup.name, schema: PickupSchema }, { name: EmployeeProfile.name, schema: EmployeeProfileSchema },
    { name: User.name, schema: UserSchema }, { name: Division.name, schema: DivisionSchema },
    { name: Beneficiary.name, schema: BeneficiarySchema },
    { name: BeneficiaryEvent.name, schema: BeneficiaryEventSchema },
    { name: PickupBeneficiarySelection.name, schema: PickupBeneficiarySelectionSchema },
    { name: PayoutBeneficiaryLink.name, schema: PayoutBeneficiaryLinkSchema },
    { name: EmployeePaymentIdentityEvent.name, schema: EmployeePaymentIdentityEventSchema },
    { name: FundReservation.name, schema: FundReservationSchema },
    { name: FundPolicy.name, schema: FundPolicySchema },
    { name: AdminCredential.name, schema: AdminCredentialSchema },
    { name: VerificationEntitlementPolicy.name, schema: VerificationEntitlementPolicySchema },
    { name: VerificationChargeAuthorization.name, schema: VerificationChargeAuthorizationSchema },
    { name: VerificationPolicyEvent.name, schema: VerificationPolicyEventSchema },
    { name: FundingPolicy.name, schema: FundingPolicySchema },
    { name: FundingEvidence.name, schema: FundingEvidenceSchema },
    { name: PayoutRetryPolicy.name, schema: PayoutRetryPolicySchema },
    { name: PayoutRecoveryRecord.name, schema: PayoutRecoveryRecordSchema },
    { name: PayoutSuspensionScope.name, schema: PayoutSuspensionScopeSchema },
    { name: PayoutRecoveryEvent.name, schema: PayoutRecoveryEventSchema },
    { name: PayoutAccountingPolicy.name, schema: PayoutAccountingPolicySchema },
    { name: PayoutFinancialPostingRecord.name, schema: PayoutFinancialPostingRecordSchema },
    { name: PayoutFinancialException.name, schema: PayoutFinancialExceptionSchema },
    { name: PayoutFinancialExceptionEvent.name, schema: PayoutFinancialExceptionEventSchema },
    { name: StatementSource.name, schema: StatementSourceSchema },
    { name: StatementImportBatch.name, schema: StatementImportBatchSchema },
    { name: StatementTransaction.name, schema: StatementTransactionSchema },
    { name: ReconciliationRun.name, schema: ReconciliationRunSchema },
    { name: ReconciliationMatch.name, schema: ReconciliationMatchSchema },
    { name: ReconciliationPeriodClosure.name, schema: ReconciliationPeriodClosureSchema },
    { name: FinancialSecurityPolicy.name, schema: FinancialSecurityPolicySchema },
    { name: FinancialRiskDecisionRecord.name, schema: FinancialRiskDecisionRecordSchema },
    { name: SecurityOperationalAlert.name, schema: SecurityOperationalAlertSchema },
    { name: FinancialExposureBucket.name, schema: FinancialExposureBucketSchema },
    { name: FinancialExposureReservation.name, schema: FinancialExposureReservationSchema },
    { name: SecurityAuditRecord.name, schema: SecurityAuditRecordSchema },
  ])],
  controllers: [CustomerTransactionAuthorizationController, EmployeeTransactionAuthorizationController,
    AdminTransactionAuthorizationController, CustomerBeneficiaryValidationController, RecipientSafetyController,
    RecipientSafetyReviewController, PayoutEvidenceWebhookController, AdminPayoutEnquiryController, AdminStatementReconciliationController, AdminFinancialSecurityController],
  providers: [PaymentAuthorizationService, PayoutClaimService, PayoutEventService, PayoutRuntimeService,
    PayoutBeneficiaryLinkService, BeneficiaryValidationService, RecipientSafetyService,
    VerificationEntitlementService, FundingEvidenceService, PayoutRecoveryService, PayoutAcceptanceService, PayoutAccountingService, PayoutFinancialExceptionService, StatementReconciliationService, FinancialSecurityService,
    { provide: PAYOUT_PROVIDER_OVERRIDES, useValue: {} },
    {
      provide: PAYOUT_PROVIDER,
      useFactory: (overrides?: PayoutProviderOverrides) => resolvePayoutProvider(overrides),
      inject: [{ token: PAYOUT_PROVIDER_OVERRIDES, optional: true }],
    },
    {
      provide: BENEFICIARY_VERIFICATION_PROVIDER,
      useFactory: (overrides?: PayoutProviderOverrides) => resolveBeneficiaryVerificationProvider(overrides),
      inject: [{ token: PAYOUT_PROVIDER_OVERRIDES, optional: true }],
    },
    {
      provide: PAYOUT_FUNDING_CONNECTIVITY,
      useFactory: (overrides?: PayoutProviderOverrides) => resolveFundingConnectivityProvider(overrides),
      inject: [{ token: PAYOUT_PROVIDER_OVERRIDES, optional: true }],
    },
    {
      provide: PAYOUT_STATEMENT_RECONCILIATION_PROVIDER,
      useFactory: (overrides?: PayoutProviderOverrides) => resolveStatementReconciliationProvider(overrides),
      inject: [{ token: PAYOUT_PROVIDER_OVERRIDES, optional: true }],
    },
    { provide: PAYOUT_RECIPIENT_SAFETY, useExisting: RecipientSafetyService },
    {
      provide: PAYOUT_EVIDENCE_ADAPTERS,
      useFactory: (overrides?: PayoutProviderOverrides) => resolveEvidenceAdapters(overrides),
      inject: [{ token: PAYOUT_PROVIDER_OVERRIDES, optional: true }],
    },
    { provide: PAYOUT_EVIDENCE_VERIFIER, useClass: ProviderPayoutEvidenceVerifier }],
  exports: [PaymentAuthorizationService, VerificationEntitlementService, FundingEvidenceService, PayoutRuntimeService, PayoutEventService, PayoutRecoveryService, PayoutAcceptanceService, PayoutAccountingService, PayoutFinancialExceptionService, StatementReconciliationService, FinancialSecurityService, PAYOUT_PROVIDER, BENEFICIARY_VERIFICATION_PROVIDER, PAYOUT_FUNDING_CONNECTIVITY],
})
export class PaymentAuthorizationModule {}
