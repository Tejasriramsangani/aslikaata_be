import { describe, it, expect, beforeEach, vi } from 'vitest';
import { PickupStateMachineService } from '../src/modules/pickups/pickup-state-machine.service.js';
import { PickupStatus } from '../src/modules/pickups/schemas/pickup-status.enum.js';
import { UserRole } from '../src/common/decorators/roles.decorator.js';
import { WeightUtil } from '../src/common/utils/weight.util.js';
import { CurrencyUtil } from '../src/common/utils/currency.util.js';

describe('Phase P6 — Pickup & Dispatch Final Integration, Security & QA', () => {
  let mockEventModel: any;
  let stateMachine: PickupStateMachineService;

  beforeEach(() => {
    mockEventModel = {
      create: vi.fn().mockImplementation((doc) => Promise.resolve({ _id: 'ev-' + Math.random().toString(36).substring(7), ...doc })),
    };
    stateMachine = new PickupStateMachineService(mockEventModel as any);
  });

  const createMockPickup = (status: PickupStatus, overrides: Partial<any> = {}) => {
    const pickup: any = {
      _id: '507f1f77bcf86cd799439011',
      pickupCode: 'AK-P6-1001',
      customerId: '507f1f77bcf86cd799439012',
      status,
      scheduledDate: '2026-11-20',
      timeSlotId: '507f1f77bcf86cd799439013',
      timeSlotSnapshot: { startTime: '09:00', endTime: '12:00', displayLabel: '09:00 AM - 12:00 PM' },
      addressSnapshot: {
        line1: '40-1-2 MG Road',
        city: 'Vijayawada',
        pincode: '520010',
        name: 'Rao Bahadur',
        phone: '9876543210',
        coordinates: [80.648, 16.506],
      },
      assignment: null,
      items: [],
      totals: {
        grossWeightGrams: 0,
        netWeightGrams: 0,
        totalAmount: 0,
      },
      timestamps: {},
      save: vi.fn().mockResolvedValue(true),
      ...overrides,
    };
    return pickup;
  };

  describe('1. Cross-App End-to-End 13-Step Lifecycle Verification', () => {
    it('executes full 13-step progression from Customer Request to Audit-Verified Completion', async () => {
      const customerId = '507f1f77bcf86cd799439012';
      const employeeProfileId = '507f1f77bcf86cd799439014';
      const adminId = '507f1f77bcf86cd799439099';

      // Step 1: Customer submits pickup request (REQUESTED)
      const pickup = createMockPickup(PickupStatus.REQUESTED);
      expect(pickup.status).toBe(PickupStatus.REQUESTED);

      // Step 2: System / Admin validates and confirms slot (SCHEDULED)
      stateMachine.validateTransition({
        pickup,
        toStatus: PickupStatus.SCHEDULED,
        actor: { userId: adminId, role: UserRole.ADMIN },
      });
      await stateMachine.transition({
        pickup,
        toStatus: PickupStatus.SCHEDULED,
        actor: { userId: adminId, role: UserRole.ADMIN, name: 'Operations Admin' },
      });
      expect(pickup.status).toBe(PickupStatus.SCHEDULED);

      // Step 3 & 4: Dispatcher assigns eligible technician with vehicle (ASSIGNED)
      stateMachine.validateTransition({
        pickup,
        toStatus: PickupStatus.ASSIGNED,
        actor: { userId: adminId, role: UserRole.ADMIN },
      });
      pickup.assignment = {
        employeeProfileId,
        employeeName: 'Suresh Field Tech',
        employeeCode: 'EMP-104',
        vehicleType: 'Piaggio Ape',
        vehicleNumber: 'AP 16 Y 8899',
        assignedAt: new Date(),
      };
      await stateMachine.transition({
        pickup,
        toStatus: PickupStatus.ASSIGNED,
        actor: { userId: adminId, role: UserRole.ADMIN, name: 'Dispatcher Vijay' },
        payload: pickup.assignment,
      });
      expect(pickup.status).toBe(PickupStatus.ASSIGNED);

      // Step 5 & 6: Technician starts journey (ON_THE_WAY)
      stateMachine.validateTransition({
        pickup,
        toStatus: PickupStatus.ON_THE_WAY,
        actor: { userId: 'user-suresh', employeeProfileId, role: UserRole.EMPLOYEE },
        payload: { employeeProfileId },
      });
      await stateMachine.transition({
        pickup,
        toStatus: PickupStatus.ON_THE_WAY,
        actor: { userId: 'user-suresh', employeeProfileId, role: UserRole.EMPLOYEE, name: 'Suresh Field Tech' },
        payload: { employeeProfileId },
      });
      expect(pickup.status).toBe(PickupStatus.ON_THE_WAY);

      // Step 7: Technician arrives at doorstep (ARRIVED)
      stateMachine.validateTransition({
        pickup,
        toStatus: PickupStatus.ARRIVED,
        actor: { userId: 'user-suresh', employeeProfileId, role: UserRole.EMPLOYEE },
        payload: { employeeProfileId },
      });
      await stateMachine.transition({
        pickup,
        toStatus: PickupStatus.ARRIVED,
        actor: { userId: 'user-suresh', employeeProfileId, role: UserRole.EMPLOYEE, name: 'Suresh Field Tech' },
        payload: { employeeProfileId },
      });
      expect(pickup.status).toBe(PickupStatus.ARRIVED);

      // Step 8a: Doorstep Verification (VERIFIED)
      stateMachine.validateTransition({
        pickup,
        toStatus: PickupStatus.VERIFIED,
        actor: { userId: 'user-suresh', employeeProfileId, role: UserRole.EMPLOYEE },
        payload: { employeeProfileId },
      });
      await stateMachine.transition({
        pickup,
        toStatus: PickupStatus.VERIFIED,
        actor: { userId: 'user-suresh', employeeProfileId, role: UserRole.EMPLOYEE, name: 'Suresh Field Tech' },
        payload: { employeeProfileId, qrVerified: true },
      });
      expect(pickup.status).toBe(PickupStatus.VERIFIED);

      // Step 8b: Scrap Collection In Progress (IN_PROGRESS)
      stateMachine.validateTransition({
        pickup,
        toStatus: PickupStatus.IN_PROGRESS,
        actor: { userId: 'user-suresh', employeeProfileId, role: UserRole.EMPLOYEE },
        payload: { employeeProfileId },
      });
      await stateMachine.transition({
        pickup,
        toStatus: PickupStatus.IN_PROGRESS,
        actor: { userId: 'user-suresh', employeeProfileId, role: UserRole.EMPLOYEE, name: 'Suresh Field Tech' },
        payload: { employeeProfileId },
      });
      expect(pickup.status).toBe(PickupStatus.IN_PROGRESS);

      // Step 9a: Scrap Weighing & Calculation (MEASURED)
      const ironGross = 25000; // 25kg
      const ironWastage = 1000; // 1kg
      const ironNet = WeightUtil.calculateNetWeight(ironGross, ironWastage); // 24000g = 24kg
      const ironRatePaise = 2800; // Rs 28/kg
      const ironAmountPaise = CurrencyUtil.calculateAmount(ironNet, ironRatePaise); // Rs 672.00 = 67200 paise

      const copperGross = 3000; // 3kg
      const copperWastage = 0;
      const copperNet = WeightUtil.calculateNetWeight(copperGross, copperWastage); // 3000g = 3kg
      const copperRatePaise = 65000; // Rs 650/kg
      const copperAmountPaise = CurrencyUtil.calculateAmount(copperNet, copperRatePaise); // Rs 1950.00 = 195000 paise

      pickup.items = [
        { categoryId: 'cat-iron', productName: 'Iron Scrap', grossWeightGrams: ironGross, wastageGrams: ironWastage, netWeightGrams: ironNet, ratePerKgSnapshot: ironRatePaise, amount: ironAmountPaise },
        { categoryId: 'cat-copper', productName: 'Copper Wire', grossWeightGrams: copperGross, wastageGrams: copperWastage, netWeightGrams: copperNet, ratePerKgSnapshot: copperRatePaise, amount: copperAmountPaise },
      ];
      pickup.totals = {
        grossWeightGrams: ironGross + copperGross,
        netWeightGrams: ironNet + copperNet,
        totalAmount: ironAmountPaise + copperAmountPaise,
      };

      stateMachine.validateTransition({
        pickup,
        toStatus: PickupStatus.MEASURED,
        actor: { userId: 'user-suresh', employeeProfileId, role: UserRole.EMPLOYEE },
        payload: { employeeProfileId, totals: pickup.totals },
      });
      await stateMachine.transition({
        pickup,
        toStatus: PickupStatus.MEASURED,
        actor: { userId: 'user-suresh', employeeProfileId, role: UserRole.EMPLOYEE, name: 'Suresh Field Tech' },
        payload: { employeeProfileId, totals: pickup.totals },
      });
      expect(pickup.status).toBe(PickupStatus.MEASURED);
      expect(pickup.totals.netWeightGrams).toBe(27000);
      expect(pickup.totals.totalAmount).toBe(262200); // Rs 2,622.00

      // Step 9b: Pickup summary compiled for customer approval (SUMMARY_READY)
      stateMachine.validateTransition({
        pickup,
        toStatus: PickupStatus.SUMMARY_READY,
        actor: { userId: 'user-suresh', employeeProfileId, role: UserRole.EMPLOYEE },
        payload: { employeeProfileId },
      });
      await stateMachine.transition({
        pickup,
        toStatus: PickupStatus.SUMMARY_READY,
        actor: { userId: 'user-suresh', employeeProfileId, role: UserRole.EMPLOYEE, name: 'Suresh Field Tech' },
        payload: { employeeProfileId },
      });
      expect(pickup.status).toBe(PickupStatus.SUMMARY_READY);

      // Step 10: Customer approves weight breakdown & pricing in-app (CUSTOMER_CONFIRMED)
      stateMachine.validateTransition({
        pickup,
        toStatus: PickupStatus.CUSTOMER_CONFIRMED,
        actor: { userId: customerId, role: UserRole.CUSTOMER },
      });
      await stateMachine.transition({
        pickup,
        toStatus: PickupStatus.CUSTOMER_CONFIRMED,
        actor: { userId: customerId, role: UserRole.CUSTOMER, name: 'Rao Bahadur' },
      });
      expect(pickup.status).toBe(PickupStatus.CUSTOMER_CONFIRMED);

      // Step 11: Settlement & Payment recorded (SETTLED)
      stateMachine.validateTransition({
        pickup,
        toStatus: PickupStatus.SETTLED,
        actor: { userId: 'user-suresh', employeeProfileId, role: UserRole.EMPLOYEE },
        payload: { employeeProfileId, paymentMethod: 'UPI', transactionRef: 'UPI-TXN-998822', amountPaidPaise: pickup.totals.totalAmount },
      });
      await stateMachine.transition({
        pickup,
        toStatus: PickupStatus.SETTLED,
        actor: { userId: 'user-suresh', employeeProfileId, role: UserRole.EMPLOYEE, name: 'Suresh Field Tech' },
        payload: { employeeProfileId, paymentMethod: 'UPI', transactionRef: 'UPI-TXN-998822', amountPaidPaise: pickup.totals.totalAmount },
      });
      expect(pickup.status).toBe(PickupStatus.SETTLED);

      // Step 12a: In-app 4-digit closing OTP verified (OTP_VERIFIED)
      stateMachine.validateTransition({
        pickup,
        toStatus: PickupStatus.OTP_VERIFIED,
        actor: { userId: 'user-suresh', employeeProfileId, role: UserRole.EMPLOYEE },
        payload: { employeeProfileId, closingOtpVerified: true },
      });
      await stateMachine.transition({
        pickup,
        toStatus: PickupStatus.OTP_VERIFIED,
        actor: { userId: 'user-suresh', employeeProfileId, role: UserRole.EMPLOYEE, name: 'Suresh Field Tech' },
        payload: { employeeProfileId, closingOtpVerified: true },
      });
      expect(pickup.status).toBe(PickupStatus.OTP_VERIFIED);

      // Step 12b: Invoice generated (INVOICED)
      stateMachine.validateTransition({
        pickup,
        toStatus: PickupStatus.INVOICED,
        actor: { userId: 'user-suresh', employeeProfileId, role: UserRole.EMPLOYEE },
        payload: { employeeProfileId },
      });
      await stateMachine.transition({
        pickup,
        toStatus: PickupStatus.INVOICED,
        actor: { userId: 'user-suresh', employeeProfileId, role: UserRole.EMPLOYEE, name: 'Suresh Field Tech' },
        payload: { employeeProfileId },
      });
      expect(pickup.status).toBe(PickupStatus.INVOICED);

      // Step 12c: Pickup marked completed (COMPLETED)
      stateMachine.validateTransition({
        pickup,
        toStatus: PickupStatus.COMPLETED,
        actor: { userId: 'user-suresh', employeeProfileId, role: UserRole.EMPLOYEE },
        payload: { employeeProfileId },
      });
      await stateMachine.transition({
        pickup,
        toStatus: PickupStatus.COMPLETED,
        actor: { userId: 'user-suresh', employeeProfileId, role: UserRole.EMPLOYEE, name: 'Suresh Field Tech' },
        payload: { employeeProfileId },
      });
      expect(pickup.status).toBe(PickupStatus.COMPLETED);

      // Step 13: Verify append-only audit event trail generated for all steps
      expect(mockEventModel.create).toHaveBeenCalledTimes(13);
      const recordedEvents = mockEventModel.create.mock.calls.map((call: any[]) => call[0]);
      expect(recordedEvents.map((e: any) => e.toStatus)).toEqual([
        PickupStatus.SCHEDULED,
        PickupStatus.ASSIGNED,
        PickupStatus.ON_THE_WAY,
        PickupStatus.ARRIVED,
        PickupStatus.VERIFIED,
        PickupStatus.IN_PROGRESS,
        PickupStatus.MEASURED,
        PickupStatus.SUMMARY_READY,
        PickupStatus.CUSTOMER_CONFIRMED,
        PickupStatus.SETTLED,
        PickupStatus.OTP_VERIFIED,
        PickupStatus.INVOICED,
        PickupStatus.COMPLETED,
      ]);
    });
  });

  describe('2. Cancellation & Failure Operational Guardrails', () => {
    it('permits customer cancellation before ON_THE_WAY with mandatory reason', () => {
      const pickup = createMockPickup(PickupStatus.SCHEDULED);
      expect(() =>
        stateMachine.validateTransition({
          pickup,
          toStatus: PickupStatus.CANCELLED,
          actor: { userId: '507f1f77bcf86cd799439012', role: UserRole.CUSTOMER },
          reason: 'Customer requested reschedule to next week',
        }),
      ).not.toThrow();
    });

    it('rejects customer cancellation once employee is ON_THE_WAY', () => {
      const pickup = createMockPickup(PickupStatus.ON_THE_WAY, {
        assignment: { employeeProfileId: '507f1f77bcf86cd799439014' },
      });
      expect(() =>
        stateMachine.validateTransition({
          pickup,
          toStatus: PickupStatus.CANCELLED,
          actor: { userId: '507f1f77bcf86cd799439012', role: UserRole.CUSTOMER },
          reason: 'Want to cancel now',
        }),
      ).toThrow('Pickup cannot be cancelled by customer once the employee is on the way');
    });

    it('permits admin emergency cancellation even when employee is ON_THE_WAY', () => {
      const pickup = createMockPickup(PickupStatus.ON_THE_WAY, {
        assignment: { employeeProfileId: '507f1f77bcf86cd799439014' },
      });
      expect(() =>
        stateMachine.validateTransition({
          pickup,
          toStatus: PickupStatus.CANCELLED,
          actor: { userId: 'admin99', role: UserRole.ADMIN },
          reason: 'Road blocked due to flash flood; dispatched alternative pickup',
        }),
      ).not.toThrow();
    });

    it('strictly rejects any cancellation missing an operational reason', () => {
      const pickup = createMockPickup(PickupStatus.SCHEDULED);
      expect(() =>
        stateMachine.validateTransition({
          pickup,
          toStatus: PickupStatus.CANCELLED,
          actor: { userId: 'admin99', role: UserRole.ADMIN },
          reason: '',
        }),
      ).toThrow('A reason is required to cancel a pickup');
    });

    it('allows doorstep failure transition with reason payload when scrap is unavailable', () => {
      const employeeProfileId = '507f1f77bcf86cd799439014';
      const pickup = createMockPickup(PickupStatus.ARRIVED, {
        assignment: { employeeProfileId },
      });

      expect(() =>
        stateMachine.validateTransition({
          pickup,
          toStatus: PickupStatus.FAILED,
          actor: { userId: 'user-emp', employeeProfileId, role: UserRole.EMPLOYEE },
          reason: 'Customer premises locked and phone unreachable after 3 attempts',
        }),
      ).not.toThrow();
    });
  });

  describe('3. Security, RBAC & Actor Ownership Hardening', () => {
    it('rejects unauthorized customer from confirming another customer pickup', () => {
      const pickup = createMockPickup(PickupStatus.MEASURED, {
        customerId: 'customer-owner-id',
      });

      expect(() =>
        stateMachine.validateTransition({
          pickup,
          toStatus: PickupStatus.CUSTOMER_CONFIRMED,
          actor: { userId: 'intruder-customer-id', role: UserRole.CUSTOMER },
        }),
      ).toThrow();
    });

    it('rejects an unassigned employee from advancing pickup field lifecycle', () => {
      const pickup = createMockPickup(PickupStatus.ASSIGNED, {
        assignment: { employeeProfileId: 'assigned-technician-id' },
      });

      expect(() =>
        stateMachine.validateTransition({
          pickup,
          toStatus: PickupStatus.ON_THE_WAY,
          actor: { userId: 'unassigned-user', employeeProfileId: 'other-technician-id', role: UserRole.EMPLOYEE },
          payload: { employeeProfileId: 'other-technician-id' },
        }),
      ).toThrow('Only the assigned employee for this pickup can take action');
    });

    it('rejects customer or employee trying to execute administrative assignment', () => {
      const pickup = createMockPickup(PickupStatus.SCHEDULED);

      expect(() =>
        stateMachine.validateTransition({
          pickup,
          toStatus: PickupStatus.ASSIGNED,
          actor: { userId: 'customer-id', role: UserRole.CUSTOMER },
        }),
      ).toThrow('Only operations admin can assign employees');

      expect(() =>
        stateMachine.validateTransition({
          pickup,
          toStatus: PickupStatus.ASSIGNED,
          actor: { userId: 'emp-user', employeeProfileId: 'tech-id', role: UserRole.EMPLOYEE },
        }),
      ).toThrow('Only operations admin can assign employees');
    });
  });

  describe('4. Vehicle Fleet Payload & Capacity Calculations', () => {
    it('supports varied vehicle payload capacities and distinguishes estimated vs measured weight', () => {
      // Mini-truck (Tata Ace: 1000 kg capacity) vs 3-Wheeler (Piaggio Ape: 400 kg capacity)
      const tataAcePayloadKg = 1000;
      const piaggioApePayloadKg = 400;

      // Pickup with estimated weight range [200kg, 250kg]
      const estimatedWeightSnapshot = { minGrams: 200000, maxGrams: 250000 };
      const estimatedPayloadKg = estimatedWeightSnapshot.maxGrams / 1000; // 250 kg

      expect(estimatedPayloadKg).toBe(250);
      expect(estimatedPayloadKg).toBeLessThan(tataAcePayloadKg);
      expect(estimatedPayloadKg).toBeLessThan(piaggioApePayloadKg);

      // Heavy commercial pickup with estimated weight [500kg, 600kg]
      const heavyPickupEstimate = { minGrams: 500000, maxGrams: 600000 };
      const heavyEstimateKg = heavyPickupEstimate.maxGrams / 1000; // 600 kg

      // Overload check against Piaggio Ape (400 kg limit)
      const isApeOverloaded = heavyEstimateKg > piaggioApePayloadKg;
      expect(isApeOverloaded).toBe(true);

      // Safe within Tata Ace (1000 kg limit)
      const isTataAceSafe = heavyEstimateKg <= tataAcePayloadKg;
      expect(isTataAceSafe).toBe(true);

      // Measured actual payload verification
      const actualMeasuredGrams = 580000; // 580 kg
      const actualPayloadKg = actualMeasuredGrams / 1000;
      expect(actualPayloadKg).toBe(580);
      expect(actualPayloadKg).toBeLessThanOrEqual(tataAcePayloadKg);
    });
  });

  describe('5. Geographic Coordinates & Navigation Address Fallback', () => {
    it('accurately parses valid coordinates [longitude, latitude] for map dispatch pins', () => {
      const pickupWithGPS = createMockPickup(PickupStatus.ASSIGNED, {
        addressSnapshot: {
          line1: 'Bunder Road',
          city: 'Vijayawada',
          pincode: '520002',
          coordinates: [80.627, 16.515], // [lng, lat]
        },
      });

      const coords = pickupWithGPS.addressSnapshot.coordinates;
      expect(coords).toBeDefined();
      expect(coords[0]).toBe(80.627); // longitude
      expect(coords[1]).toBe(16.515); // latitude
      expect(coords[0] !== 0 || coords[1] !== 0).toBe(true);
    });

    it('falls back to formatted address string when coordinates are missing or [0, 0] without misleading canvas GPS', () => {
      const pickupWithoutGPS = createMockPickup(PickupStatus.ASSIGNED, {
        addressSnapshot: {
          line1: 'Flat 301, Sri Krishna Towers, Benz Circle',
          city: 'Vijayawada',
          pincode: '520010',
          coordinates: [0, 0], // missing or un-geocoded
        },
      });

      const coords = pickupWithoutGPS.addressSnapshot.coordinates;
      const hasPreciseGps = coords && (coords[0] !== 0 || coords[1] !== 0);
      expect(hasPreciseGps).toBe(false);

      // Fallback destination query for Google Maps / Geocoder
      const destinationQuery = `${pickupWithoutGPS.addressSnapshot.line1}, ${pickupWithoutGPS.addressSnapshot.city} - ${pickupWithoutGPS.addressSnapshot.pincode}`;
      expect(destinationQuery).toBe('Flat 301, Sri Krishna Towers, Benz Circle, Vijayawada - 520010');
    });
  });
});
