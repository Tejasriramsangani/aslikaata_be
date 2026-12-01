import { describe, it, expect, beforeEach, vi } from 'vitest';
import { NotFoundException, BadRequestException } from '@nestjs/common';
import { AdminPickupActivityController } from '../src/modules/pickups/admin-pickup-activity.controller.js';
import { PickupStatus } from '../src/modules/pickups/schemas/pickup-status.enum.js';

describe('Phase P5 - Operational Tracking & Pickup History', () => {
  let controller: AdminPickupActivityController;
  let mockPickupModel: any;
  let mockEventModel: any;
  let mockSettlementModel: any;

  beforeEach(() => {
    mockPickupModel = {
      findById: vi.fn(),
      findOne: vi.fn(),
      find: vi.fn(),
    };
    mockEventModel = {
      find: vi.fn(),
      countDocuments: vi.fn(),
    };
    mockSettlementModel = {
      findOne: vi.fn(),
    };

    controller = new AdminPickupActivityController(
      mockPickupModel,
      mockEventModel,
      mockSettlementModel,
      { db: { collection: vi.fn(() => ({ findOne: vi.fn(async () => null) })) } } as never,
      {} as never,
    );
  });

  describe('GET :id/activity (Chronological Timeline & State)', () => {
    it('returns chronological activity events, synthesized initial event, items, totals, and settlement', async () => {
      const mockPickup = {
        _id: '507f1f77bcf86cd799439011',
        pickupCode: 'AK-9901',
        status: PickupStatus.MEASURED,
        customerId: '507f1f77bcf86cd799439012',
        scheduledDate: '2026-11-18',
        timeSlotId: '507f1f77bcf86cd799439013',
        timeSlotSnapshot: { startTime: '09:00', endTime: '12:00', displayLabel: '09:00 AM - 12:00 PM' },
        addressSnapshot: {
          line1: 'MG Road',
          houseNumber: '40-1-2',
          city: 'Vijayawada',
          pincode: '520010',
          name: 'Narayana Murthy',
          phone: '9876543210',
        },
        assignment: {
          employeeProfileId: '507f1f77bcf86cd799439014',
          employeeName: 'Ramesh Field Ops',
          employeeCode: 'EMP-014',
          vehicleType: 'Tata Ace',
          vehicleNumber: 'AP 16 TX 5544',
          assignedAt: new Date('2026-11-18T03:30:00Z'),
        },
        items: [
          {
            categoryId: 'cat-metal',
            productName: 'Iron & Steel Scrap',
            grossWeightGrams: 55000,
            wastageGrams: 5000,
            netWeightGrams: 50000,
            ratePerKgSnapshot: 2800,
            amount: 140000,
          },
        ],
        totals: {
          grossWeightGrams: 55000,
          netWeightGrams: 50000,
          totalAmount: 140000,
        },
        createdAt: new Date('2026-11-17T10:00:00Z'),
        updatedAt: new Date('2026-11-18T05:30:00Z'),
      };

      const mockEvents = [
        {
          _id: 'ev-1',
          pickupId: '507f1f77bcf86cd799439011',
          eventType: 'STATUS_ASSIGNED',
          fromStatus: PickupStatus.SCHEDULED,
          toStatus: PickupStatus.ASSIGNED,
          occurredAt: new Date('2026-11-18T03:30:00Z'),
          actor: { role: 'ADMIN', name: 'Dispatcher Vijay' },
          payload: { employeeName: 'Ramesh Field Ops', employeeCode: 'EMP-014', vehicleNumber: 'AP 16 TX 5544' },
        },
        {
          _id: 'ev-2',
          pickupId: '507f1f77bcf86cd799439011',
          eventType: 'STATUS_ON_THE_WAY',
          fromStatus: PickupStatus.ASSIGNED,
          toStatus: PickupStatus.ON_THE_WAY,
          occurredAt: new Date('2026-11-18T04:15:00Z'),
          actor: { role: 'EMPLOYEE', name: 'Ramesh Field Ops' },
          payload: {},
        },
        {
          _id: 'ev-3',
          pickupId: '507f1f77bcf86cd799439011',
          eventType: 'STATUS_MEASURED',
          fromStatus: PickupStatus.IN_PROGRESS,
          toStatus: PickupStatus.MEASURED,
          occurredAt: new Date('2026-11-18T05:30:00Z'),
          actor: { role: 'EMPLOYEE', name: 'Ramesh Field Ops' },
          payload: { netWeightGrams: 50000, totalAmount: 140000 },
        },
      ];

      mockPickupModel.findById.mockReturnValue({
        select: vi.fn().mockReturnValue({
          lean: vi.fn().mockResolvedValue(mockPickup),
        }),
      });

      mockEventModel.find.mockReturnValue({
        select: vi.fn().mockReturnValue({
          sort: vi.fn().mockReturnValue({
            limit: vi.fn().mockReturnValue({
              lean: vi.fn().mockResolvedValue(mockEvents),
            }),
          }),
        }),
      });

      mockSettlementModel.findOne.mockReturnValue({
        select: vi.fn().mockReturnValue({
          lean: vi.fn().mockResolvedValue(null),
        }),
      });

      const result = await controller.activity({ staffRole: 'SUPER_ADMIN' } as never, '507f1f77bcf86cd799439011');

      expect(result).toBeDefined();
      expect(result.pickup.pickupCode).toBe('AK-9901');
      expect(result.pickup.customerName).toBe('Narayana Murthy');
      expect(result.pickup.customerPhone).toBe('9876543210');
      expect(result.items.length).toBe(1);
      expect(result.items[0].productName).toBe('Iron & Steel Scrap');
      expect(result.totals.netWeightGrams).toBe(50000);

      // Synthesized initial event + 3 recorded events = 4 events
      expect(result.events.length).toBe(4);
      expect(result.events[0].eventType).toBe('STATUS_REQUESTED');
      expect(result.events[0].displayTitle).toBe('Pickup Requested');
      expect(result.events[1].eventType).toBe('STATUS_ASSIGNED');
      expect(result.events[1].actor.role).toBe('ADMIN');
      expect(result.events[1].displayTitle).toBe('Employee Assigned');
      expect(result.events[3].eventType).toBe('STATUS_MEASURED');
      expect(result.events[3].displayTitle).toBe('Digital Weighing Completed');
    });

    it('throws NotFoundException if pickup does not exist', async () => {
      mockPickupModel.findById.mockReturnValue({
        select: vi.fn().mockReturnValue({
          lean: vi.fn().mockResolvedValue(null),
        }),
      });

      await expect(controller.activity({ staffRole: 'SUPER_ADMIN' } as never, '507f1f77bcf86cd799439999')).rejects.toThrow(
        NotFoundException,
      );
    });
  });

  describe('GET exceptions (Operational Exceptions & Alerts)', () => {
    it('classifies overdue, unassigned, missed schedule, and stalled pickups accurately', async () => {
      const now = new Date();
      const today = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Kolkata',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).format(now);
      const pastDate = '2026-01-01'; // Definitely overdue
      const stalledDate = new Date(now.getTime() - 180 * 60 * 1000); // 3 hours ago

      const candidatePickups = [
        // 1. Overdue & Unassigned
        {
          _id: 'p-1',
          pickupCode: 'AK-001',
          status: PickupStatus.REQUESTED,
          scheduledDate: pastDate,
          timeSlotSnapshot: { startTime: '09:00', endTime: '12:00', displayLabel: 'Morning' },
          addressSnapshot: { line1: 'Ring Road', city: 'Vijayawada', name: 'Customer One', phone: '9000000001' },
          assignment: null,
          createdAt: new Date('2026-01-01T08:00:00Z'),
          updatedAt: new Date('2026-01-01T08:00:00Z'),
        },
        // 2. Stalled In Progress (today's schedule)
        {
          _id: 'p-2',
          pickupCode: 'AK-002',
          status: PickupStatus.IN_PROGRESS,
          scheduledDate: today,
          timeSlotSnapshot: { startTime: '10:00', endTime: '23:59', displayLabel: 'Full Day' },
          addressSnapshot: { line1: 'Benz Circle', city: 'Vijayawada', name: 'Customer Two', phone: '9000000002' },
          assignment: {
            employeeProfileId: 'emp-101',
            employeeName: 'Field Driver',
            employeeCode: 'E101',
            vehicleNumber: 'AP 16 B 1001',
          },
          createdAt: new Date(now.getTime() - 240 * 60 * 1000),
          updatedAt: stalledDate,
        },
        // 3. Collection Failed
        {
          _id: 'p-3',
          pickupCode: 'AK-003',
          status: PickupStatus.FAILED,
          scheduledDate: today,
          timeSlotSnapshot: { startTime: '09:00', endTime: '12:00', displayLabel: 'Morning' },
          addressSnapshot: { line1: 'Patamata', city: 'Vijayawada', name: 'Customer Three', phone: '9000000003' },
          assignment: { employeeProfileId: 'emp-102', employeeName: 'Driver Two' },
          closure: { reason: 'Customer not reachable after 3 attempts' },
          createdAt: now,
          updatedAt: now,
        },
        // 4. Clean Completed (Not an exception)
        {
          _id: 'p-4',
          pickupCode: 'AK-004',
          status: PickupStatus.COMPLETED,
          scheduledDate: today,
          timeSlotSnapshot: { startTime: '09:00', endTime: '12:00', displayLabel: 'Morning' },
          addressSnapshot: { line1: 'Governorpet', city: 'Vijayawada', name: 'Customer Four', phone: '9000000004' },
          assignment: { employeeProfileId: 'emp-103', employeeName: 'Driver Three' },
          createdAt: now,
          updatedAt: now,
        },
      ];

      mockPickupModel.find.mockReturnValue({
        select: vi.fn().mockReturnValue({
          sort: vi.fn().mockReturnValue({
            limit: vi.fn().mockReturnValue({
              lean: vi.fn().mockResolvedValue(candidatePickups),
            }),
          }),
        }),
      });

      const response = await controller.getOperationalExceptions();

      expect(response.counts.totalExceptions).toBe(3);
      expect(response.counts.overdue).toBe(1);
      expect(response.counts.unassigned).toBe(1);
      expect(response.counts.stalled).toBe(1);
      expect(response.counts.failed).toBe(1);

      expect(response.items.length).toBe(3);
      expect(response.items[0].pickupCode).toBe('AK-001');
      expect(response.items[0].primaryException).toBe('OVERDUE');
      expect(response.items[0].severity).toBe('CRITICAL');

      expect(response.items[1].pickupCode).toBe('AK-002');
      expect(response.items[1].primaryException).toBe('STALLED');
      expect(response.items[1].severity).toBe('WARNING');

      expect(response.items[2].pickupCode).toBe('AK-003');
      expect(response.items[2].primaryException).toBe('FAILED');
    });

    it('rejects invalid date formats', async () => {
      await expect(
        controller.getOperationalExceptions('18-11-2026'),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('GET history (Global Operational Audit Trail)', () => {
    it('returns paginated audit events with stage categories and actor attribution', async () => {
      const mockHistoryEvents = [
        {
          _id: 'hist-1',
          pickupId: '507f1f77bcf86cd799439011',
          eventType: 'STATUS_SETTLED',
          fromStatus: PickupStatus.CUSTOMER_CONFIRMED,
          toStatus: PickupStatus.SETTLED,
          occurredAt: new Date('2026-11-18T06:00:00Z'),
          actor: { role: 'EMPLOYEE', name: 'Ramesh Driver' },
          payload: { type: 'UPI', receiptNumber: 'RCP-8849', amount: 140000 },
        },
        {
          _id: 'hist-2',
          pickupId: '507f1f77bcf86cd799439011',
          eventType: 'ROUTE_SEQUENCE_REORDERED',
          fromStatus: PickupStatus.ASSIGNED,
          toStatus: PickupStatus.ASSIGNED,
          occurredAt: new Date('2026-11-18T02:00:00Z'),
          actor: { role: 'ADMIN', name: 'Dispatcher Vijay' },
          payload: { reason: 'Optimized geographic sequence' },
        },
      ];

      mockEventModel.countDocuments.mockResolvedValue(2);
      mockEventModel.find.mockReturnValue({
        select: vi.fn().mockReturnValue({
          sort: vi.fn().mockReturnValue({
            skip: vi.fn().mockReturnValue({
              limit: vi.fn().mockReturnValue({
                lean: vi.fn().mockResolvedValue(mockHistoryEvents),
              }),
            }),
          }),
        }),
      });

      const response = await controller.getOperationalHistory('2026-11-18');

      expect(response.pagination.total).toBe(2);
      expect(response.items.length).toBe(2);
      expect(response.items[0].eventType).toBe('STATUS_SETTLED');
      expect(response.items[0].displayTitle).toBe('Payment Settled');
      expect(response.items[0].stageCategory).toBe('FINANCIAL');
      expect(response.items[1].eventType).toBe('ROUTE_SEQUENCE_REORDERED');
      expect(response.items[1].displayTitle).toBe('Route Sequence Adjusted');
      expect(response.items[1].stageCategory).toBe('ROUTING');
    });
  });

  describe('GET assignment-history & payment backward compatibility', () => {
    it('returns assignment events and settlement data cleanly for Kanban screen', async () => {
      const mockPickup = {
        _id: '507f1f77bcf86cd799439011',
        pickupCode: 'AK-9901',
      };
      mockPickupModel.findById.mockReturnValue({
        select: vi.fn().mockReturnValue({
          lean: vi.fn().mockResolvedValue(mockPickup),
        }),
      });

      const mockAssignRows = [
        {
          _id: 'ev-assign',
          toStatus: PickupStatus.ASSIGNED,
          occurredAt: new Date(),
          actor: { role: 'ADMIN' },
          payload: { employeeName: 'Ramesh', action: 'ASSIGNED' },
        },
      ];
      mockEventModel.find.mockReturnValue({
        select: vi.fn().mockReturnValue({
          sort: vi.fn().mockReturnValue({
            limit: vi.fn().mockReturnValue({
              lean: vi.fn().mockResolvedValue(mockAssignRows),
            }),
          }),
        }),
      });

      mockSettlementModel.findOne.mockReturnValue({
        select: vi.fn().mockReturnValue({
          lean: vi.fn().mockResolvedValue({
            type: 'CASH',
            amount: 50000,
            status: 'COMPLETED',
            settledAt: new Date(),
          }),
        }),
      });

      const assignRes = await controller.assignmentHistory('507f1f77bcf86cd799439011');
      expect(assignRes.items.length).toBe(1);
      expect(assignRes.items[0].payload.employeeName).toBe('Ramesh');

      const paymentRes = await controller.payment({ staffRole: 'SUPER_ADMIN' } as never, '507f1f77bcf86cd799439011');
      expect(paymentRes.settlement).toBeDefined();
      expect(paymentRes.settlement.type).toBe('CASH');
    });
  });
});
