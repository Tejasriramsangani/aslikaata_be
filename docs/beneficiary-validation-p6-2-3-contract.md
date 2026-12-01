# P6.2.3 beneficiary validation contract (development only)

Official Razorpay references:

- [Account Validation API](https://razorpay.com/docs/api/x/account-validation/): RazorpayX Lite only; **not available in test mode**. Contact and Fund Account creation precede validation but do not prove account validity.
- [Fund Account Validation guide](https://razorpay.com/docs/x/fund-account-validation/): `created` is pending; `completed` only means the check finished. Inspect `results.account_status` and `results.registered_name`.
- [Detailed API examples](https://d6xcmfyh68wv8.cloudfront.net/docs/api/x/account-validation/): `POST /v1/fund_accounts/validations`, `GET /v1/fund_accounts/validations/:id`; bank request includes `amount: 100` paise and `currency: INR`; VPA request omits amount. Bank validation can transfer ₹1 and incur fees. VPA amount validation is unavailable.

The adapter is not registered as the production provider. It requires explicit RazorpayX Lite entitlement, and bank validation additionally requires charge approval. Local tests use an injected HTTP transport only. Merchant entitlement, IP allowlisting, fees and live response behavior are **unverified**. No actual account validation has occurred.

The customer verification API claims an exact beneficiary version and fingerprint before making a provider request. Unknown outcomes are held for review, never blindly retried. A known validation reference can be enquired with GET. A later response cannot validate a replaced beneficiary. Expired or definitively failed evidence requires an explicit new request after the configured cooldown. Repeated enquiry of the same result does not extend expiry.

Only `completed` plus `results.account_status: active`, an exact fund account and destination match, and exact recipient-name evidence can produce `VERIFIED`. Name normalization handles case, whitespace and punctuation. No fuzzy match or employee override exists. The provider name is stored encrypted; customer and employee responses disclose only status and safe guidance. A successful validation establishes destination activity and name evidence, **not legal customer ownership**. Customer approval remains a separate requirement.

The assigned employee's known payment identifiers are recorded as keyed fingerprints after Super Admin review. A match blocks online authorization and dispatch. Missing identifiers or an unapproved screening policy also block. This check cannot detect undisclosed accounts or alternate UPI aliases. Only approved, currently active employee identifiers participate. Enrollment and revocation are audited in the same MongoDB transaction as the profile update; transaction rollback is not yet database tested.

The existing online payout gates remain off. Production onboarding still needs merchant validation entitlement, approved verification validity and retry policies, approved employee payment identity evidence, independent customer ownership policy, authorized review of name mismatches and unknown outcomes, database-backed concurrency tests, provider test evidence where available, and release approval. P6.2.4 should cover controlled provider onboarding and operational verification acceptance, not activate payouts without these prerequisites.
