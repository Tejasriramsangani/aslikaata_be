import { describe, it, expect, beforeEach, vi } from 'vitest';
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { SettlementsService } from '../src/modules/settlements/settlements.service.js';
import { SettlementsController } from '../src/modules/settlements/settlements.controller.js';
import { PayoutStatus, SettlementStatus, SettlementType } from '../src/modules/settlements/schemas/settlement.schema.js';
import { PickupStatus } from '../src/modules/pickups/schemas/pickup-status.enum.js';
import { UserRole } from '../src/common/decorators/roles.decorator.js';

const OID = (n: number) => n.toString(16).padStart(24, '0');

describe('Phase F1 — Finance & Payments Foundation Audit', () => {
  let settlementsService: SettlementsService;
  let settlementsController: SettlementsController;
  let mockSettlementModel: any;
  let mockDonationRecipientModel: any;
  let mockInvoiceModel: any;
  let mockPickupModel: any;
  let mockOtpModel: any;
  let mockUserModel: any;
  let mockEmployeeProfileModel: any;
  let mockStateMachine: any;
  let mockSequenceService: any;
  let mockTransactionRunner: any;
  let mockIdentityService: any;
  let mockOutboxService: any;
  let mockDailyStatsService: any;
  let mockOperationsService: any;
  let mockFinancialPosting: any;

  beforeEach(() => {
    mockSettlementModel = {
      create: vi.fn(),
      findOne: vi.fn(),
      find: vi.fn(),
      countDocuments: vi.fn(),
    };
    mockDonationRecipientModel = {
      findById: vi.fn(),
      find: vi.fn(),
      create: vi.fn(),
    };
    mockInvoiceModel = {
      create: vi.fn(),
      findOne: vi.fn(),
    };
    mockPickupModel = {
      findById: vi.fn(),
      findOne: vi.fn(),
      find: vi.fn(),
    };
    mockOtpModel = {
      findOne: vi.fn(),
      updateMany: vi.fn(),
      create: vi.fn(),
    };
    mockUserModel = {
      findById: vi.fn(),
    };
    mockEmployeeProfileModel = {
      findOne: vi.fn(),
    };
    mockStateMachine = {
      transition: vi.fn(),
    };
    mockSequenceService = {
      generateInvoiceNumber: vi.fn().mockResolvedValue('INV-10001'),
    };
    mockTransactionRunner = {
      runInTransaction: vi.fn().mockImplementation((fn) => fn({ id: 'mock-session' })),
    };
    mockIdentityService = {};
    mockOutboxService = {
      createEvent: vi.fn().mockResolvedValue({}),
    };
    mockDailyStatsService = {
      recordPickupCompletion: vi.fn().mockResolvedValue({}),
    };
    mockOperationsService = { inventoryScope: vi.fn().mockResolvedValue({}) };
    mockFinancialPosting = {
      resolveFinancialLocationId: vi.fn(async (divisionId: string) => divisionId),
      accountId: vi.fn(async (code: string) => `account-${code}`),
      post: vi.fn(async (input: unknown) => ({ ...input as object, _id: 'journal-id' })),
    };

    settlementsService = new SettlementsService(
      mockSettlementModel,
      mockDonationRecipientModel,
      mockInvoiceModel,
      mockPickupModel,
      mockOtpModel,
      mockUserModel,
      mockEmployeeProfileModel,
      mockStateMachine,
      mockSequenceService,
      mockTransactionRunner,
      mockIdentityService,
      mockOutboxService,
      mockDailyStatsService,
      undefined,
      undefined,
      mockFinancialPosting,
    );

    settlementsController = new SettlementsController(settlementsService, mockOperationsService);
  });

  describe('1. Financial Data Model & Integrity', () => {
    it('rejects recording settlement if pickup is not in CUSTOMER_CONFIRMED or PAYMENT_PENDING', async () => {
      const pickupId = OID(10);
      const employeeUserId = OID(90);
      const employeeProfileId = OID(5);

      mockEmployeeProfileModel.findOne.mockResolvedValue({ _id: employeeProfileId, fullName: 'Suresh Field' });
      mockPickupModel.findById.mockResolvedValue({
        _id: pickupId,
        status: PickupStatus.MEASURED, // Not confirmed yet
        assignment: { employeeProfileId },
        totals: { totalAmount: 45000 },
      });

      await expect(
        settlementsService.recordSettlement(pickupId, employeeUserId, {
          type: SettlementType.CASH,
          idempotencyKey: 'idem-1',
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('rejects duplicate settlement with existing idempotencyKey (idempotent response)', async () => {
      const pickupId = OID(10);
      const employeeUserId = OID(90);
      const employeeProfileId = OID(5);

      mockEmployeeProfileModel.findOne.mockResolvedValue({ _id: employeeProfileId, fullName: 'Suresh Field' });
      mockPickupModel.findById.mockResolvedValue({
        _id: pickupId,
        status: PickupStatus.CUSTOMER_CONFIRMED,
        assignment: { employeeProfileId },
        totals: { totalAmount: 52000 },
      });

      const existingSettlement = {
        _id: OID(88),
        pickupId,
        type: SettlementType.UPI,
        amount: 52000,
        status: SettlementStatus.COMPLETED,
        idempotencyKey: 'idem-existing-key',
      };
      mockSettlementModel.findOne.mockResolvedValue(existingSettlement);

      const res = await settlementsService.recordSettlement(pickupId, employeeUserId, {
        type: SettlementType.UPI,
        idempotencyKey: 'idem-existing-key',
      });

      expect(res.settlement).toBe(existingSettlement);
      expect(res.message).toContain('idempotent');
      expect(mockSettlementModel.create).not.toHaveBeenCalled();
    });

    it('rejects unassigned employee from recording settlement', async () => {
      const pickupId = OID(10);
      const employeeUserId = OID(90);

      mockEmployeeProfileModel.findOne.mockResolvedValue({ _id: OID(5), fullName: 'Suresh Field' });
      mockPickupModel.findById.mockResolvedValue({
        _id: pickupId,
        status: PickupStatus.CUSTOMER_CONFIRMED,
        assignment: { employeeProfileId: OID(999) }, // different employee assigned
        totals: { totalAmount: 35000 },
      });

      await expect(
        settlementsService.recordSettlement(pickupId, employeeUserId, {
          type: SettlementType.CASH,
          idempotencyKey: 'idem-test',
        }),
      ).rejects.toThrow(ForbiddenException);
    });

    it('rejects cash settlement before customer OTP acknowledgement', async () => {
      const pickupId = OID(10);
      const employeeUserId = OID(90);
      const employeeProfileId = OID(5);

      mockEmployeeProfileModel.findOne.mockResolvedValue({ _id: employeeProfileId, fullName: 'Suresh Field' });
      const mockPickup = {
        _id: pickupId,
        pickupCode: 'AK-F1-1001',
        customerId: OID(30),
        status: PickupStatus.CUSTOMER_CONFIRMED,
        assignment: { employeeProfileId },
        totals: { totalAmount: 78500 }, // Rs 785.00 in integer paise
        divisionId: OID(7),
      };
      mockPickupModel.findById.mockResolvedValue(mockPickup);
      mockSettlementModel.findOne.mockResolvedValue(null);

      const createdSettlement = {
        _id: OID(100),
        pickupId,
        type: SettlementType.CASH,
        amount: 78500,
        status: SettlementStatus.COMPLETED,
        payoutStatus: 'CONFIRMED',
        idempotencyKey: 'idem-f1-new',
        settledAt: new Date(),
      };
      mockSettlementModel.create.mockResolvedValue([createdSettlement]);

      await expect(settlementsService.recordSettlement(pickupId, employeeUserId, {
        type: SettlementType.CASH,
        idempotencyKey: 'idem-f1-new',
      })).rejects.toThrow('Customer acknowledgement is required');
      expect(mockSettlementModel.create).not.toHaveBeenCalled();
    });

    it('rejects employee-recorded manual UPI before customer OTP acknowledgement', async () => {
      const pickupId = OID(10);
      const employeeUserId = OID(90);
      const employeeProfileId = OID(5);
      mockEmployeeProfileModel.findOne.mockResolvedValue({ _id: employeeProfileId, fullName: 'Suresh Field' });
      mockPickupModel.findById.mockResolvedValue({
        _id: pickupId, pickupCode: 'AK-F1-UPI', customerId: OID(30), status: PickupStatus.CUSTOMER_CONFIRMED,
        assignment: { employeeProfileId }, totals: { totalAmount: 90000 }, divisionId: OID(7),
      });
      mockSettlementModel.findOne.mockResolvedValue(null);
      mockSettlementModel.create.mockResolvedValue([{ _id: OID(100), pickupId, type: SettlementType.UPI, amount: 90000, status: SettlementStatus.COMPLETED, payoutStatus: 'PENDING_CONFIRMATION', upiReference: 'EMPLOYEE_ENTERED_REFERENCE', idempotencyKey: 'upi-payout-1' }]);

      await expect(settlementsService.recordSettlement(pickupId, employeeUserId, { type: SettlementType.UPI, upiReference: 'EMPLOYEE_ENTERED_REFERENCE', idempotencyKey: 'upi-payout-1' })).rejects.toThrow('Customer acknowledgement is required');
      expect(mockSettlementModel.create).not.toHaveBeenCalled();
    });
  });

  describe('2. Admin Settlements Query API (`GET /admin/settlements`)', () => {
    it('returns paginated and enriched settlements with customer and employee details', async () => {
      const mockSettlementsList = [
        {
          _id: OID(101),
          pickupId: OID(11),
          type: SettlementType.UPI,
          amount: 145000, // Rs 1,450.00
          status: SettlementStatus.COMPLETED,
          upiReference: 'UPI-REF-998811',
          receiptNumber: null,
          idempotencyKey: 'idem-101',
          settledAt: new Date('2026-11-19T06:00:00Z'),
        },
        {
          _id: OID(102),
          pickupId: OID(12),
          type: SettlementType.CASH,
          amount: 65000, // Rs 650.00
          status: SettlementStatus.COMPLETED,
          upiReference: null,
          receiptNumber: null,
          idempotencyKey: 'idem-102',
          settledAt: new Date('2026-11-19T07:15:00Z'),
        },
      ];

      mockSettlementModel.find.mockReturnValue({
        sort: vi.fn().mockReturnThis(),
        skip: vi.fn().mockReturnThis(),
        limit: vi.fn().mockReturnThis(),
        lean: vi.fn().mockResolvedValue(mockSettlementsList),
      });
      mockSettlementModel.countDocuments.mockResolvedValue(2);

      const mockPickupsList = [
        {
          _id: OID(11),
          pickupCode: 'AK-F1-5001',
          status: PickupStatus.COMPLETED,
          addressSnapshot: { name: 'Kalyan Rao', phone: '9848012345', city: 'Vijayawada' },
          assignment: { employeeName: 'Ramesh Field', employeeCode: 'EMP-014', vehicleNumber: 'AP 16 TX 4411' },
          totals: { totalAmount: 145000, netWeightGrams: 28000 },
        },
        {
          _id: OID(12),
          pickupCode: 'AK-F1-5002',
          status: PickupStatus.COMPLETED,
          addressSnapshot: { name: 'Sunita Devi', phone: '9848054321', city: 'Guntur' },
          assignment: { employeeName: 'Suresh Field', employeeCode: 'EMP-015', vehicleNumber: 'AP 16 TX 5522' },
          totals: { totalAmount: 65000, netWeightGrams: 12000 },
        },
      ];
      mockPickupModel.find.mockReturnValue({
        select: vi.fn().mockReturnThis(),
        lean: vi.fn().mockResolvedValue(mockPickupsList),
      });

      const res = await settlementsController.querySettlements({
        page: 1,
        limit: 10,
        type: 'ALL',
        status: 'ALL',
      });

      expect(res.total).toBe(2);
      expect(res.items).toHaveLength(2);
      expect(res.items[0].pickupCode).toBe('AK-F1-5001');
      expect(res.items[0].customerName).toBe('Kalyan Rao');
      expect(res.items[0].amount).toBe(145000);
      expect(res.items[0].amountRupees).toBe('1450.00');
      expect(res.items[0].upiReference).toBe('UPI-REF-998811');
      expect(res.items[1].amountRupees).toBe('650.00');
    });

    it('applies date filtering and payment type filtering accurately', async () => {
      mockSettlementModel.find.mockReturnValue({
        sort: vi.fn().mockReturnThis(),
        skip: vi.fn().mockReturnThis(),
        limit: vi.fn().mockReturnThis(),
        lean: vi.fn().mockResolvedValue([]),
      });
      mockSettlementModel.countDocuments.mockResolvedValue(0);
      mockPickupModel.find.mockReturnValue({
        select: vi.fn().mockReturnThis(),
        lean: vi.fn().mockResolvedValue([]),
      });

      await settlementsController.querySettlements({
        dateFrom: '2026-11-01',
        dateTo: '2026-11-19',
        type: 'UPI',
        status: 'COMPLETED',
      });

      expect(mockSettlementModel.find).toHaveBeenCalledWith(
        expect.objectContaining({
          type: 'UPI',
          status: 'COMPLETED',
          settledAt: expect.objectContaining({
            $gte: new Date('2026-11-01T00:00:00.000Z'),
            $lte: new Date('2026-11-19T23:59:59.999Z'),
          }),
        }),
      );
    });
  });

  describe('3. Admin Finance Summary API (`GET /admin/settlements/summary`)', () => {
    it('aggregates total settled value, pending payouts, and payment method breakdown', async () => {
      const mockSettlements = [
        { status: SettlementStatus.COMPLETED, type: SettlementType.CASH, amount: 50000, payoutStatus: PayoutStatus.CONFIRMED }, // Recorded cash payout
        { status: SettlementStatus.COMPLETED, type: SettlementType.UPI, amount: 150000 }, // Legacy UPI remains unverified
        { status: SettlementStatus.COMPLETED, type: SettlementType.DONATE, amount: 20000 }, // Rs 200
        { status: SettlementStatus.FAILED, type: SettlementType.UPI, amount: 30000 },
      ];
      mockSettlementModel.find.mockReturnValue({
        lean: vi.fn().mockResolvedValue(mockSettlements),
      });

      // Pending payouts in CUSTOMER_CONFIRMED or PAYMENT_PENDING
      const mockPendingPickups = [
        { totals: { totalAmount: 80000 } }, // Rs 800
        { totals: { totalAmount: 45000 } }, // Rs 450
      ];
      mockPickupModel.find.mockReturnValue({
        select: vi.fn().mockReturnThis(),
        lean: vi.fn().mockResolvedValue(mockPendingPickups),
      });

      const summary = await settlementsController.getSettlementsSummary('2026-11-01', '2026-11-19');

      expect(summary.completedCount).toBe(1);
      expect(summary.totalSettledPaise).toBe(50000); // Only cash is confirmed without explicit electronic reconciliation.
      expect(summary.totalSettledRupees).toBe('500.00');
      expect(summary.failedCount).toBe(1);

      expect(summary.pendingPayoutsCount).toBe(3);
      expect(summary.pendingPayoutsPaise).toBe(275000); // Unverified UPI + 80000 + 45000
      expect(summary.pendingPayoutsRupees).toBe('2750.00');

      expect(summary.byType.CASH.amountPaise).toBe(50000);
      expect(summary.byType.CASH.amountRupees).toBe('500.00');
      expect(summary.byType.UPI.amountPaise).toBe(0);
      expect(summary.byType.UPI.amountRupees).toBe('0.00');
      expect(summary.byType.DONATE.amountPaise).toBe(20000);
      expect(summary.byType.DONATE.amountRupees).toBe('200.00');
    });
  });

  describe('Customer and employee payout status access', () => {
    it('holds cash journey continuation until the authoritative payout status is confirmed', async () => {
      const pickupId = OID(11);
      const customerId = OID(30);
      const employeeProfileId = OID(5);
      mockPickupModel.findById.mockReturnValue({ lean: () => ({ exec: async () => ({ _id: pickupId, customerId, status: PickupStatus.COMPLETED, assignment: { employeeProfileId } }) }) });
      mockSettlementModel.findOne.mockReturnValue({ lean: () => ({ exec: async () => ({ _id: OID(101), pickupId, type: SettlementType.CASH, status: SettlementStatus.COMPLETED, amount: 40000, payoutStatus: PayoutStatus.PENDING_CONFIRMATION }) }) });

      await expect(settlementsService.getPickupPaymentStatus(pickupId, { userId: String(customerId), roles: [UserRole.CUSTOMER] } as any, UserRole.CUSTOMER)).resolves.toMatchObject({
        payoutStatus: PayoutStatus.PENDING_CONFIRMATION,
        effectivePaidPaise: 0,
        canContinueJourney: false,
        continuationBlockReason: 'Awaiting cash payment confirmation.',
      });

      mockSettlementModel.findOne.mockReturnValue({ lean: () => ({ exec: async () => ({ _id: OID(101), pickupId, type: SettlementType.CASH, status: SettlementStatus.COMPLETED, amount: 40000, payoutStatus: PayoutStatus.CONFIRMED }) }) });
      await expect(settlementsService.getPickupPaymentStatus(pickupId, { userId: String(customerId), roles: [UserRole.CUSTOMER] } as any, UserRole.CUSTOMER)).resolves.toMatchObject({
        payoutStatus: PayoutStatus.CONFIRMED,
        effectivePaidPaise: 40000,
        canContinueJourney: true,
        continuationBlockReason: null,
      });
    });

    it('does not release a failed donation settlement as a completed journey', async () => {
      const pickupId = OID(11);
      const customerId = OID(30);
      mockPickupModel.findById.mockReturnValue({ lean: () => ({ exec: async () => ({ _id: pickupId, customerId, status: PickupStatus.COMPLETED }) }) });
      mockSettlementModel.findOne.mockReturnValue({ lean: () => ({ exec: async () => ({ _id: OID(101), pickupId, type: SettlementType.DONATE, status: SettlementStatus.FAILED, amount: 40000 }) }) });

      await expect(settlementsService.getPickupPaymentStatus(pickupId, { userId: String(customerId), roles: [UserRole.CUSTOMER] } as any, UserRole.CUSTOMER)).resolves.toMatchObject({
        canContinueJourney: false,
        effectivePaidPaise: 0,
      });
    });

    it('keeps legacy UPI marked pending and restricts status reads to the customer owner or assigned employee', async () => {
      const pickupId = OID(11);
      const customerId = OID(30);
      const employeeId = OID(90);
      const employeeProfileId = OID(5);
      mockPickupModel.findById.mockReturnValue({ lean: () => ({ exec: async () => ({ _id: pickupId, customerId, status: PickupStatus.COMPLETED, assignment: { employeeProfileId } }) }) });
      mockSettlementModel.findOne.mockReturnValue({ lean: () => ({ exec: async () => ({ _id: OID(101), pickupId, type: SettlementType.UPI, status: SettlementStatus.COMPLETED, amount: 40000, upiReference: 'UNVERIFIED-UTR' }) }) });
      mockEmployeeProfileModel.findOne.mockReturnValue({ select: () => ({ lean: () => ({ exec: async () => ({ _id: employeeProfileId }) }) }) });

      await expect(settlementsService.getPickupPaymentStatus(pickupId, { userId: customerId, roles: [UserRole.CUSTOMER] } as any, UserRole.CUSTOMER)).resolves.toMatchObject({ payoutStatus: PayoutStatus.PENDING_CONFIRMATION, reference: null });
      await expect(settlementsService.getPickupPaymentStatus(pickupId, { userId: OID(31), roles: [UserRole.CUSTOMER] } as any, UserRole.CUSTOMER)).rejects.toThrow(ForbiddenException);
      await expect(settlementsService.getPickupPaymentStatus(pickupId, { userId: employeeId, roles: [UserRole.EMPLOYEE] } as any, UserRole.EMPLOYEE)).resolves.toMatchObject({ payoutStatus: PayoutStatus.PENDING_CONFIRMATION });
    });
  });
});
