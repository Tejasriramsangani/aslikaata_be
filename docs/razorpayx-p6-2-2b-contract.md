# P6.2.2B RazorpayX normal payout contract

The adapter uses the **normal RazorpayX Payout API**, not Composite Payout, Route, or Payout Links. Its fixed API host is `https://api.razorpay.com/v1`. Test and live keys use that same HTTPS host; key identity and funding account must be kept separate by environment. The provider remains unregistered in the application module.

| Operation | Documented API | Implementation |
| --- | --- | --- |
| Contact | `POST /contacts` | Customer name and stable internal customer reference. |
| Fund Account | `POST /fund_accounts` | `vpa` or `bank_account`; requires returned Contact ID. Registration is not verification. |
| Funding | `GET /banking_balances` | Exact funding account match, available paise and fresh `refreshed_at` required. |
| Payout | `POST /payouts` | Account number, Fund Account ID, integer paise, INR, UPI or configured IMPS/NEFT, purpose `payout`, `queue_if_low_balance: false`, stable `reference_id` and `X-Payout-Idempotency`. |
| Recovery | `GET /payouts?account_number=...&reference_id=...`, then `GET /payouts/:id` | No second submission. Missing or multiple matches remain unknown or require reconciliation. |

The [payout API](https://razorpay.com/docs/api/x/payouts/) documents the payout fields, modes and lookup routes. The [Contact API](https://razorpay.com/docs/api/x/contacts/) and [Fund Account API](https://razorpay.com/docs/api/x/fund-accounts/) document registration. The [balance API](https://razorpay.com/docs/api/x/account-validation/balance-fetch/) documents available amount and refresh time. The [idempotency contract](https://razorpay.com/docs/api/x/payout-idempotency/) requires the same key and identical body for a retry; its key has limited validity. The runtime deliberately performs status enquiry rather than automatically resubmitting an uncertain transfer.

RazorpayX describes `queued`, `pending`, `processing`, `processed`, `rejected`, `cancelled` and `reversed` states. The adapter does not turn `processed` into ASLI KAATA payment confirmation. An authenticated evidence verifier, webhook handling, beneficiary verification and self-payment checks are still required before that can happen. The [payout webhook documentation](https://razorpay.com/docs/webhooks/payouts) must be validated for the selected account before integration.

The provider requires account activation, supported payout modes, test keys and IP allowlisting. These have not been verified for ASLI KAATA. No real provider requests, beneficiary registrations, payouts or database writes were performed in P6.2.2B tests.
