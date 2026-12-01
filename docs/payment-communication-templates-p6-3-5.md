# ASLI KAATA — P6.3.5 Payment Communication Templates & Compliance Catalog

> **Compliance Notice**: Existing Fast2SMS templates (`PICKUP_REQUEST_RECEIVED`, `PICKUP_CONFIRMED`, `EMPLOYEE_ASSIGNED`, `PICKUP_CANCELLED`, `PICKUP_COMPLETED_PAYMENT`, `PICKER_APPROVED`, `PICKER_REJECTED`) are preserved. All new payment communication templates below are **DRAFT / APPROVAL_UNVERIFIED** and have **NOT** been submitted for external DLT or WhatsApp Business approval.

| # | Purpose | Channel(s) | Required Variables | External Approval Status | Suppression / Safety Rule |
| :--- | :--- | :--- | :--- | :--- | :--- |
| 1 | `LOGIN_OTP` | SMS | `otp`, `validity` | Existing `CONFIGURED` | Never usable for financial authorization |
| 2 | `ONLINE_TRANSACTION_AUTHORIZATION_OTP` | SMS / WHATSAPP | `amount`, `pickupReference`, `maskedDestination`, `otp`, `validity` | `APPROVAL_UNVERIFIED` (DLT + WA required) | Fails closed if unapproved; raw OTP never logged |
| 3 | `CASH_RECEIPT_ACKNOWLEDGMENT_OTP` | SMS / WHATSAPP | `amount`, `pickupReference`, `otp`, `validity` | `APPROVAL_UNVERIFIED` | Bound to cash handover only |
| 4 | `PURCHASE_SUMMARY_READY` | IN_APP / WHATSAPP | `pickupReference`, `amount` | `DRAFT` | Suppressed if summary changes or payment succeeds |
| 5 | `BENEFICIARY_APPROVAL_REQUIRED` | IN_APP | `pickupReference`, `maskedDestination` | `CONFIGURED` (In-App) | Customer-only ownership |
| 6 | `PAYMENT_PROCESSING` | IN_APP / WHATSAPP | `amount`, `pickupReference` | `DRAFT` | Suppressed if already `SUCCESSFUL` |
| 7 | `PAYMENT_PENDING_CONFIRMATION` | IN_APP / WHATSAPP | `amount`, `pickupReference` | `DRAFT` | Suppressed if already `SUCCESSFUL` |
| 8 | `PAYMENT_SUCCESSFUL` | IN_APP / WHATSAPP / SMS | `amount`, `paymentMethod`, `maskedDestination`, `paymentReference` | `PICKUP_COMPLETED_PAYMENT` (existing) / `DRAFT` | Triggered ONLY on authoritative confirmation |
| 9 | `PAYMENT_UNSUCCESSFUL` | IN_APP / WHATSAPP | `amount`, `pickupReference` | `DRAFT` | Requires authoritative definitive failure |
| 10 | `PAYMENT_UNDER_INVESTIGATION` | IN_APP | `pickupReference` | `CONFIGURED` (In-App) | Excludes internal error/investigation notes |
| 11 | `PAYMENT_PARTIAL_REVERSAL` | IN_APP / WHATSAPP | `originalAmount`, `reversedAmount`, `effectiveAmount`, `outstandingAmount`, `pickupReference` | `DRAFT` | Preserves original payment history |
| 12 | `PAYMENT_FULL_REVERSAL` | IN_APP / WHATSAPP | `amount`, `pickupReference` | `DRAFT` | Never infers returned company funds |
| 13 | `REPAYMENT_PROCESSING` | IN_APP | `amount`, `pickupReference` | `CONFIGURED` (In-App) | Never claims repayment success before confirmation |
| 14 | `REPAYMENT_CONFIRMED` | IN_APP / WHATSAPP | `amount`, `paymentMethod`, `maskedDestination`, `paymentReference`, `pickupReference` | `DRAFT` | Triggered only on replacement payout confirmation |
| 15 | `RECEIPT_AVAILABLE` | IN_APP | `pickupReference`, `receiptReference` | `CONFIGURED` (In-App) | Never labels pending receipt as paid |

## Sample Draft Texts
- **Online Transaction Authorization OTP**: `ASLI KAATA: Your authorization code for receiving Rs. {{amount}} for pickup {{pickupReference}} through {{maskedDestination}} is {{otp}}. Valid for {{validity}} minutes. Use this code only to authorize the displayed scrap payment.`
- **Payment Successful**: `Payment successful! ASLI KAATA has confirmed your scrap payment of Rs. {{amount}} through {{paymentMethod}} to {{maskedDestination}}. Reference: {{paymentReference}}. Thank you for choosing ASLI KAATA.`
- **Payment Unsuccessful**: `Your ASLI KAATA scrap payment of Rs. {{amount}} for pickup {{pickupReference}} was unsuccessful. The outstanding payment remains under resolution. Please check the app for updates.`
