# P6.2.3A provider independence

The payment module binds separate Nest providers for `PAYOUT_PROVIDER`, `BENEFICIARY_VERIFICATION_PROVIDER`, `PAYOUT_FUNDING_CONNECTIVITY`, `PAYOUT_EVIDENCE_VERIFIER`, and `PAYOUT_STATEMENT_RECONCILIATION_PROVIDER`. Each defaults to a disabled implementation. RazorpayX remains an explicit optional adapter and is not registered by default.

Payout, verification, funding, evidence authentication, and statement reconciliation providers declare their own environment and supported capabilities. Funding connectivity lists compatible payout provider IDs; runtime refuses an unapproved or incompatible source. Beneficiary registration is keyed by provider and environment. A verification or payout provider that declares no registration requirement does not need a recipient link.

Verification evidence is stored against the beneficiary ID, version, destination fingerprint, payment method, verification provider and environment, evidence reference, timestamp, validity and exact-name policy revision. Historical `verificationFundAccountId` and link `contactId`/`fundAccountId` fields remain read-only compatibility mappings for existing RazorpayX records. New shared code uses generic recipient references.

At authorization commitment, an available payout adapter identity, environment and opaque funding-source reference (or a one-way fingerprint for the legacy funding-account setting) are snapshotted on the payment instruction. Submission and recovery require that same identity. An uncertain instruction cannot be claimed or queried through a newly selected provider. Old committed instructions without this binding remain non-dispatchable.

The current Nest bindings keep production execution disabled. The runtime is test-only; this change makes no provider API calls and does not select a production bank, payout, verification, evidence or statement provider.
