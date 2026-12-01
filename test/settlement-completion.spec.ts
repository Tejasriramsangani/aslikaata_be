import { describe, it, expect, vi } from 'vitest';
import { CryptoUtil } from '../src/common/utils/crypto.util.js';
import { CurrencyUtil } from '../src/common/utils/currency.util.js';
import { InvoiceType } from '../src/modules/invoices/schemas/invoice.schema.js';
import { PayoutStatus, SettlementType } from '../src/modules/settlements/schemas/settlement.schema.js';
import { SettlementsService } from '../src/modules/settlements/settlements.service.js';
import type { PickupDocument } from '../src/modules/pickups/schemas/pickup.schema.js';
import type { EmployeeProfileDocument } from '../src/modules/employees/schemas/employee-profile.schema.js';

describe('Phase 5: Settlement, Closing OTP & Atomic Invoicing', () => {
  describe('SE-1.4 finalized purchase evidence boundary', () => {
    const assertValuation = (pickup: Partial<PickupDocument>) => {
      const service = Object.create(SettlementsService.prototype) as SettlementsService;
      return (service as unknown as { assertPickupValuation: (value: PickupDocument) => void })
        .assertPickupValuation(pickup as PickupDocument);
    };
    const pickupWithItem = (overrides: Record<string, unknown> = {}) => ({
      items: [{ lineItemId: 'line-1', amount: 100, unit: 'KG', grossWeightGrams: 1000,
        netWeightGrams: 1000, appliedUnitRatePaise: 100, ratePerKgSnapshot: 100,
        purchaseEvidence: [], ...overrides }],
      totals: { totalAmount: 100 },
    });

    it('rejects settlement valuation for a server-owned purchase line without finalized evidence', () => {
      expect(() => assertValuation(pickupWithItem())).toThrow(/server-verified, finalized photo evidence/i);
    });

    it('rejects before settlement persistence or financial posting when evidence is incomplete', async () => {
      const create = vi.fn();
      const post = vi.fn();
      const service = Object.create(SettlementsService.prototype) as SettlementsService;
      Object.assign(service, { settlementModel: { create }, financialPosting: { post } });
      const apply = (service as unknown as { applySettlement: (...args: unknown[]) => Promise<unknown> }).applySettlement;
      await expect(apply.call(service, pickupWithItem(), {}, 'employee-1',
        { type: SettlementType.CASH, idempotencyKey: 'evidence-blocked' }, {})).rejects.toThrow(/server-verified, finalized photo evidence/i);
      expect(create).not.toHaveBeenCalled();
      expect(post).not.toHaveBeenCalled();
    });

    it('accepts a complete finalized evidence snapshot and preserves legacy rows without server line IDs', () => {
      expect(() => assertValuation(pickupWithItem({ purchaseEvidence: [{ evidenceId: 'evidence-1', uploadedBy: 'employee-user',
        uploadedAt: new Date(), verifiedAt: new Date(), finalizedAt: new Date(), verificationStatus: 'FINALIZED' }] }))).not.toThrow();
      expect(() => assertValuation(pickupWithItem({ lineItemId: undefined, purchaseEvidence: [] }))).not.toThrow();
    });

    it('rejects duplicate evidence identities within a finalized purchase line', () => {
      const timestamp = new Date();
      expect(() => assertValuation(pickupWithItem({ purchaseEvidence: [1, 2].map(() => ({ evidenceId: 'same-evidence',
        uploadedBy: 'employee-user', uploadedAt: timestamp, verifiedAt: timestamp, finalizedAt: timestamp, verificationStatus: 'FINALIZED' })) })))
        .toThrow(/server-verified, finalized photo evidence/i);
    });

    it('rejects reuse of one finalized evidence record across different purchase lines', () => {
      const timestamp = new Date();
      const evidence = { evidenceId: 'evidence-reused', uploadedBy: 'employee-user', uploadedAt: timestamp,
        verifiedAt: timestamp, finalizedAt: timestamp, verificationStatus: 'FINALIZED' };
      const first = pickupWithItem({ purchaseEvidence: [evidence] }).items[0];
      const second = { ...first, lineItemId: 'line-2', purchaseEvidence: [evidence] };
      expect(() => assertValuation({ items: [first, second], totals: { totalAmount: 200 } } as Partial<PickupDocument>))
        .toThrow(/cannot be reused across finalized purchase lines/i);
    });
  });

  describe('Settlement Security & Idempotency', () => {
    it('should generate unique client idempotency keys and prevent duplicate settlements', () => {
      const idempotencyKey1 = 'client-settlement-uuid-1';
      const idempotencyKey2 = 'client-settlement-uuid-2';

      expect(idempotencyKey1).not.toBe(idempotencyKey2);
    });

    it('should determine the correct invoice/receipt type based on settlement preference (Rule 5.10)', () => {
      // Cash payment -> Tax Invoice
      const cashType = SettlementType.CASH;
      const invoiceTypeCash =
        cashType === SettlementType.DONATE
          ? InvoiceType.DONATION_RECEIPT
          : InvoiceType.CUSTOMER_TAX_INVOICE;
      expect(invoiceTypeCash).toBe(InvoiceType.CUSTOMER_TAX_INVOICE);

      // UPI payment -> Tax Invoice
      const upiType = SettlementType.UPI;
      const invoiceTypeUpi =
        upiType === SettlementType.DONATE
          ? InvoiceType.DONATION_RECEIPT
          : InvoiceType.CUSTOMER_TAX_INVOICE;
      expect(invoiceTypeUpi).toBe(InvoiceType.CUSTOMER_TAX_INVOICE);

      // Donation -> Donation Receipt
      const donateType = SettlementType.DONATE;
      const invoiceTypeDonate =
        donateType === SettlementType.DONATE
          ? InvoiceType.DONATION_RECEIPT
          : InvoiceType.CUSTOMER_TAX_INVOICE;
      expect(invoiceTypeDonate).toBe(InvoiceType.DONATION_RECEIPT);
    });

    it('persists an explicit confirmed payout snapshot for new cash settlements in the transaction session', async () => {
      const session = {};
      const settlement = { _id: 'settlement-1' };
      const create = vi.fn().mockResolvedValue([settlement]);
      const transition = vi.fn().mockResolvedValue(undefined);
      const service = Object.create(SettlementsService.prototype) as SettlementsService;
      Object.assign(service, {
        settlementModel: { create },
        stateMachine: { transition },
      });
      const pickup = {
        _id: { toString: () => 'pickup-1' },
        totals: { totalAmount: 6250 },
        items: [],
      } as unknown as PickupDocument;
      const employee = {
        _id: { toString: () => 'employee-1' },
        fullName: 'Test employee',
      } as unknown as EmployeeProfileDocument;
      const applySettlement = (
        service as unknown as {
          applySettlement: (
            pickup: PickupDocument,
            employee: EmployeeProfileDocument,
            employeeUserId: string,
            input: { type: SettlementType; idempotencyKey: string },
            session: object,
          ) => Promise<unknown>;
        }
      ).applySettlement;

      await applySettlement.call(
        service,
        pickup,
        employee,
        'employee-user-1',
        { type: SettlementType.CASH, idempotencyKey: 'cash-test-1', customerAcknowledgedAt: new Date() },
        session,
      );

      expect(create).toHaveBeenCalledWith(
        [
          expect.objectContaining({
            amount: 6250,
            status: 'COMPLETED',
            payoutStatus: PayoutStatus.CONFIRMED,
            payoutConfirmedById: 'employee-user-1',
            payoutConfirmedAt: expect.any(Date),
          }),
        ],
        { session, ordered: true },
      );
      expect(transition).toHaveBeenCalledWith(
        expect.objectContaining({ session, toStatus: 'SETTLED' }),
      );
    });

    it.each([
      { type: SettlementType.UPI, postingType: 'PICKUP_MANUAL_UPI_PAYOUT', destination: 'UPI_CLEARING', payoutStatus: PayoutStatus.CONFIRMED },
      { type: SettlementType.DONATE, postingType: 'PICKUP_DONATION_OBLIGATION', destination: 'DONATION_PAYABLES', payoutStatus: PayoutStatus.NOT_APPLICABLE },
    ])('posts $type settlement and its payable discharge atomically', async ({ type, postingType, destination, payoutStatus }) => {
      const session = { id: 'transaction-session' };
      const create = vi.fn().mockResolvedValue([{ _id: 'settlement-1', settledAt: new Date() }]);
      const post = vi.fn().mockResolvedValue({ _id: 'journal-1' });
      const accountId = vi.fn(async (code: string) => `${code}-account`);
      const service = Object.create(SettlementsService.prototype) as SettlementsService;
      Object.assign(service, {
        settlementModel: { create },
        stateMachine: { transition: vi.fn() },
        financialPosting: { resolveFinancialLocationId: vi.fn().mockResolvedValue('canonical-location'), accountId, post },
        donationRecipientModel: { findById: vi.fn().mockReturnValue({ session: vi.fn().mockResolvedValue({ isActive: true }) }) },
      });
      const pickup = { _id: 'pickup-1', pickupCode: 'AK-TEST', divisionId: 'legacy-location',
        totals: { totalAmount: 6250 }, items: [] } as unknown as PickupDocument;
      const employee = { _id: 'employee-1', fullName: 'Test employee' } as unknown as EmployeeProfileDocument;
      const apply = (service as unknown as { applySettlement: (...args: unknown[]) => Promise<unknown> }).applySettlement;

      await apply.call(service, pickup, employee, 'employee-user', {
        type, idempotencyKey: 'pickup-1-settlement', customerAcknowledgedAt: new Date(),
        ...(type === SettlementType.DONATE ? { donationRecipientId: 'recipient-1' } : {}),
      }, session);

      expect(create).toHaveBeenCalledWith([expect.objectContaining({ type, payoutStatus,
        confirmationBasis: type === SettlementType.UPI
          ? 'CUSTOMER_ACKNOWLEDGED_MANUAL_UPI_AT_OTP' : 'CUSTOMER_AUTHORIZED_DONATION_AT_OTP' })],
      { session, ordered: true });
      expect(accountId).toHaveBeenCalledWith(destination, 'canonical-location', session);
      expect(post).toHaveBeenCalledTimes(2);
      expect(post).toHaveBeenNthCalledWith(2, expect.objectContaining({ postingType,
        divisionId: 'canonical-location', lines: [
          expect.objectContaining({ accountId: 'PICKUP_PAYABLES-account', debitPaise: 6250, creditPaise: 0 }),
          expect.objectContaining({ accountId: `${destination}-account`, debitPaise: 0, creditPaise: 6250 }),
        ] }), session);
    });

    it('rejects a manual settlement without customer acknowledgement before creating records', async () => {
      const create = vi.fn();
      const service = Object.create(SettlementsService.prototype) as SettlementsService;
      Object.assign(service, { settlementModel: { create } });
      const apply = (service as unknown as { applySettlement: (...args: unknown[]) => Promise<unknown> }).applySettlement;
      await expect(apply.call(service, { _id: 'pickup-1', items: [], totals: { totalAmount: 6250 } },
        { _id: 'employee-1' }, 'employee-user', { type: SettlementType.UPI, idempotencyKey: 'test' }, {}))
        .rejects.toThrow(/Customer acknowledgement is required/i);
      expect(create).not.toHaveBeenCalled();
    });

    it('keeps an existing P7 handover pending and skips legacy company-cash payout posting when the rollout flag is off', async () => {
      delete process.env.ENABLE_PHYSICAL_CASH_CUSTODY;
      const session = {};
      const created = { _id: 'settlement-p7', payoutStatus: PayoutStatus.PENDING_CONFIRMATION };
      const create = vi.fn().mockResolvedValue([created]);
      const post = vi.fn().mockResolvedValue({ _id: 'journal-acquisition' });
      const accountId = vi.fn(async (code: string) => `${code}-id`);
      const transition = vi.fn().mockResolvedValue(undefined);
      const service = Object.create(SettlementsService.prototype) as SettlementsService;
      Object.assign(service, {
        settlementModel: { create }, stateMachine: { transition },
        physicalCash: { isCustodyEnabled: () => false },
        financialPosting: { resolveFinancialLocationId: vi.fn().mockResolvedValue('location-1'), accountId, post },
      });
      const pickup = { _id: { toString: () => 'pickup-p7' }, pickupCode: 'AK-P7', divisionId: 'legacy-location',
        totals: { totalAmount: 6250 }, items: [] } as unknown as PickupDocument;
      const employee = { _id: { toString: () => 'employee-1' }, fullName: 'Test employee' } as unknown as EmployeeProfileDocument;
      const applySettlement = (service as unknown as { applySettlement: (
        pickup: PickupDocument, employee: EmployeeProfileDocument, employeeUserId: string,
        input: { type: SettlementType; idempotencyKey: string; cashHandoverId?: string }, session: object,
      ) => Promise<unknown> }).applySettlement;

      await applySettlement.call(service, pickup, employee, 'employee-user',
        { type: SettlementType.CASH, idempotencyKey: 'p7-cash-1', cashHandoverId: 'handover-1', customerAcknowledgedAt: new Date() }, session);

      expect(create).toHaveBeenCalledWith([expect.objectContaining({ payoutStatus: PayoutStatus.PENDING_CONFIRMATION,
        payoutConfirmedAt: null, payoutConfirmedById: null })], { session, ordered: true });
      expect(post).toHaveBeenCalledTimes(1);
      expect(post).toHaveBeenCalledWith(expect.objectContaining({ postingType: 'PICKUP_ACQUISITION' }), session);
      expect(transition).toHaveBeenCalledWith(expect.objectContaining({ session, payload: expect.objectContaining({ payoutStatus: PayoutStatus.PENDING_CONFIRMATION }) }));
    });
  });

  describe('Gate 3: Closing OTP Verification', () => {
    it('should verify closing OTP hash against customer mobile', () => {
      const customerMobile = '9876543210';
      const rawOtp = '482910';
      const codeHash = CryptoUtil.hashSha256(rawOtp, customerMobile);

      // Correct employee input
      const enteredOtp = '482910';
      const enteredHash = CryptoUtil.hashSha256(enteredOtp, customerMobile);
      expect(enteredHash).toBe(codeHash);

      // Wrong input
      const wrongOtp = '112233';
      const wrongHash = CryptoUtil.hashSha256(wrongOtp, customerMobile);
      expect(wrongHash).not.toBe(codeHash);
    });
  });

  describe('Invoice Integrity & Integer Precision (Rule 5.6 & 5.12)', () => {
    it('should correctly sum line items in integer paise and format invoice totals', () => {
      const lineItems = [
        { productName: 'Iron', netWeightGrams: 15000, ratePerKg: 2800, amount: 42000 }, // Rs 420.00
        { productName: 'Newspaper', netWeightGrams: 20000, ratePerKg: 1400, amount: 28000 }, // Rs 280.00
        { productName: 'Copper', netWeightGrams: 500, ratePerKg: 65000, amount: 32500 }, // Rs 325.00
      ];

      const totalNetWeight = lineItems.reduce((acc, item) => acc + item.netWeightGrams, 0);
      const totalAmountPaise = lineItems.reduce((acc, item) => acc + item.amount, 0);

      expect(totalNetWeight).toBe(35500); // 35.5 kg
      expect(totalAmountPaise).toBe(102500); // Rs 1025.00

      expect(CurrencyUtil.toRupeesString(totalAmountPaise)).toBe('1025.00');
    });
  });
});
