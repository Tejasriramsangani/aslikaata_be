import { describe, expect, it, vi } from 'vitest';
import { PickupsService } from '../src/modules/pickups/pickups.service.js';
import { PickupStatus } from '../src/modules/pickups/schemas/pickup-status.enum.js';
import { activityDuration, pickupActivityDurations } from '../src/modules/pickups/activity-durations.js';
import { assessArrival } from '../src/modules/pickups/arrival-verification.js';
import { AdminPickupActivityController } from '../src/modules/pickups/admin-pickup-activity.controller.js';
import { STAFF_ACCESS_KEY, StaffRole } from '../src/common/decorators/staff-access.decorator.js';

const pickupId = '640000000000000000000001';
const employeeId = '640000000000000000000002';
const profileId = '640000000000000000000003';
const session = { id: 'unit-session' };

function fixture(status: PickupStatus = PickupStatus.ASSIGNED) {
  const pickup = { _id: pickupId, customerId: '640000000000000000000004', divisionId: '640000000000000000000005', status,
    addressSnapshot: { location: { coordinates: [80.6, 16.5] } },
    assignment: { employeeProfileId: profileId, assignedAt: new Date('2026-01-01T10:00:00Z'), acceptedAt: null as Date | null },
    arrivalExceptionApproval: null as null | { employeeProfileId: string; assignedAt: Date; approvedBy: string; approvedAt: Date; reason: string },
    timestamps: { handoverAt: null as Date | null, weighingStartedAt: null as Date | null,
      reviewStartedAt: null as Date | null, reviewStartedSummaryHash: null as string | null },
    confirmation: { summaryHash: 'summary-hash' },
    set: vi.fn((key: string, value: unknown) => {
      if (key === 'timestamps.handoverAt' && value instanceof Date) pickup.timestamps.handoverAt = value;
      if (key === 'timestamps.weighingStartedAt' && value instanceof Date) pickup.timestamps.weighingStartedAt = value;
      if (key === 'timestamps.reviewStartedAt' && value instanceof Date) pickup.timestamps.reviewStartedAt = value;
      if (key === 'timestamps.reviewStartedSummaryHash' && typeof value === 'string') pickup.timestamps.reviewStartedSummaryHash = value;
    }),
    save: vi.fn().mockResolvedValue(undefined) };
  const service = Object.create(PickupsService.prototype) as PickupsService & Record<string, any>;
  service.employeeProfileModel = { findOne: vi.fn().mockResolvedValue({ _id: profileId, fullName: 'Unit employee', divisionId: pickup.divisionId }) };
  service.pickupModel = {
    findById: vi.fn().mockImplementation(() => Object.assign(Promise.resolve(pickup), { session: vi.fn().mockResolvedValue(pickup) })),
    findOne: vi.fn().mockImplementation(() => ({ session: vi.fn().mockResolvedValue(pickup) })),
  };
  service.pickupEventModel = { create: vi.fn().mockResolvedValue([]) };
  service.outboxService = { createEvent: vi.fn().mockResolvedValue(undefined) };
  service.transactionRunner = { runInTransaction: (fn: (value: typeof session) => Promise<unknown>) => fn(session) };
  return { service, pickup };
}

describe('P2 pickup activity foundation', () => {
  it('records assigned-employee acceptance once in the same transaction', async () => {
    const { service, pickup } = fixture();
    await service.acceptPickup(pickupId, employeeId);
    expect(pickup.assignment.acceptedAt).toBeInstanceOf(Date);
    expect(pickup.save).toHaveBeenCalledWith({ session });
    expect(service.pickupEventModel.create).toHaveBeenCalledWith([expect.objectContaining({ eventType: 'PICKUP_ACCEPTED', payload: expect.objectContaining({ employeeProfileId: profileId }) })], { session, ordered: true });
    await service.acceptPickup(pickupId, employeeId);
    expect(service.pickupEventModel.create).toHaveBeenCalledTimes(1);
  });
  it('rejects a stale or reassigned pickup without writing an event', async () => {
    const { service, pickup } = fixture();
    pickup.assignment.employeeProfileId = '640000000000000000000099';
    await expect(service.acceptPickup(pickupId, employeeId)).rejects.toThrow('currently assigned employee');
    expect(service.pickupEventModel.create).not.toHaveBeenCalled();
  });
  it('rejects acceptance after cancellation', async () => {
    const { service } = fixture(PickupStatus.CANCELLED);
    await expect(service.acceptPickup(pickupId, employeeId)).rejects.toThrow('assigned pickup');
    expect(service.pickupEventModel.create).not.toHaveBeenCalled();
  });
  it('denies acceptance outside the employee Service Location', async () => {
    const { service } = fixture();
    service.divisionService = { resolveOperationalDivisionId: vi.fn().mockResolvedValueOnce('pickup-location').mockResolvedValueOnce('employee-location') };
    await expect(service.acceptPickup(pickupId, employeeId)).rejects.toThrow('another Service Location');
    expect(service.pickupEventModel.create).not.toHaveBeenCalled();
  });
  it('consumes QR and changes status in one transaction session', async () => {
    const { service } = fixture(PickupStatus.ARRIVED);
    service.qrTokenModel = { findOneAndUpdate: vi.fn().mockResolvedValue({ _id: '640000000000000000000006' }) };
    service.stateMachine = { transition: vi.fn().mockResolvedValue({ status: PickupStatus.VERIFIED }) };
    await service.verifyQrToken(pickupId, employeeId, { qrToken: 'unit-qr' });
    expect(service.qrTokenModel.findOneAndUpdate.mock.calls[0][2]).toMatchObject({ session });
    expect(service.stateMachine.transition).toHaveBeenCalledWith(expect.objectContaining({ session, toStatus: PickupStatus.VERIFIED }));
  });
  it('rejects replay before a second collection transition', async () => {
    const { service } = fixture(PickupStatus.ARRIVED);
    service.qrTokenModel = { findOneAndUpdate: vi.fn().mockResolvedValue(null) };
    service.stateMachine = { transition: vi.fn() };
    await expect(service.verifyQrToken(pickupId, employeeId, { qrToken: 'used-qr' })).rejects.toThrow('already used');
    expect(service.stateMachine.transition).not.toHaveBeenCalled();
  });
  it('permits only one conditional QR consumption across concurrent requests', async () => {
    const { service } = fixture(PickupStatus.ARRIVED);
    service.qrTokenModel = { findOneAndUpdate: vi.fn().mockResolvedValueOnce({ _id: '640000000000000000000006' }).mockResolvedValueOnce(null) };
    service.stateMachine = { transition: vi.fn().mockResolvedValue({ status: PickupStatus.VERIFIED }) };
    const results = await Promise.allSettled([
      service.verifyQrToken(pickupId, employeeId, { qrToken: 'unit-qr' }),
      service.verifyQrToken(pickupId, employeeId, { qrToken: 'unit-qr' }),
    ]);
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((result) => result.status === 'rejected')).toHaveLength(1);
    expect(service.stateMachine.transition).toHaveBeenCalledTimes(1);
  });
  it('records physical handover only once after summary, without changing the pickup status', async () => {
    const { service, pickup } = fixture(PickupStatus.SUMMARY_READY);
    await service.recordHandover(pickupId, employeeId);
    expect(pickup.timestamps.handoverAt).toBeInstanceOf(Date);
    expect(service.pickupEventModel.create).toHaveBeenCalledWith([expect.objectContaining({ eventType: 'PHYSICAL_HANDOVER_COMPLETED', fromStatus: PickupStatus.SUMMARY_READY, toStatus: PickupStatus.SUMMARY_READY })], { session, ordered: true });
    await service.recordHandover(pickupId, employeeId);
    expect(service.pickupEventModel.create).toHaveBeenCalledTimes(1);
  });
  it('starts weighing only during collection and derives duration from saved timestamps', async () => {
    const { service, pickup } = fixture(PickupStatus.IN_PROGRESS);
    await service.startWeighing(pickupId, employeeId);
    expect(pickup.timestamps.weighingStartedAt).toBeInstanceOf(Date);
    await service.startWeighing(pickupId, employeeId);
    expect(service.pickupEventModel.create).toHaveBeenCalledTimes(1);
    expect(pickupActivityDurations({ status: 'COMPLETED', weighingStartedAt: '2026-01-01T10:00:00Z', measuredAt: '2026-01-01T10:15:00Z' }).weighing).toEqual({ milliseconds: 900000, state: 'COMPLETED' });
  });
  it('records customer review once per saved summary and distinguishes waiting from review time', async () => {
    const { service, pickup } = fixture(PickupStatus.SUMMARY_READY);
    await service.startSummaryReview(pickupId, String(pickup.customerId));
    expect(pickup.timestamps.reviewStartedAt).toBeInstanceOf(Date);
    expect(pickup.timestamps.reviewStartedSummaryHash).toBe('summary-hash');
    expect(service.pickupEventModel.create).toHaveBeenCalledWith([expect.objectContaining({ eventType: 'CUSTOMER_REVIEW_STARTED' })], { session, ordered: true });
    await service.startSummaryReview(pickupId, String(pickup.customerId));
    expect(service.pickupEventModel.create).toHaveBeenCalledTimes(1);
    pickup.confirmation.summaryHash = 'revised-summary-hash';
    await service.startSummaryReview(pickupId, String(pickup.customerId));
    expect(service.pickupEventModel.create).toHaveBeenCalledTimes(2);
    expect(pickupActivityDurations({ status: 'CUSTOMER_CONFIRMED', summaryReadyAt: '2026-01-01T10:00:00Z', reviewStartedAt: '2026-01-01T10:05:00Z', confirmedAt: '2026-01-01T10:15:00Z' }).customerReview)
      .toEqual({ milliseconds: 600000, state: 'COMPLETED' });
  });
  it('does not record customer review before summary is ready', async () => {
    const { service } = fixture(PickupStatus.IN_PROGRESS);
    await expect(service.startSummaryReview(pickupId, '640000000000000000000004')).rejects.toThrow('not ready');
    expect(service.pickupEventModel.create).not.toHaveBeenCalled();
  });
  it('does not record review for a pickup outside the authenticated customer query', async () => {
    const { service } = fixture(PickupStatus.SUMMARY_READY);
    service.pickupModel.findOne = vi.fn().mockReturnValue({ session: vi.fn().mockResolvedValue(null) });
    await expect(service.startSummaryReview(pickupId, '640000000000000000000099')).rejects.toThrow('Pickup not found');
    expect(service.pickupModel.findOne).toHaveBeenCalledWith({ _id: pickupId, customerId: '640000000000000000000099' });
    expect(service.pickupEventModel.create).not.toHaveBeenCalled();
  });
  it('rejects premature or unauthorized handover', async () => {
    const early = fixture(PickupStatus.IN_PROGRESS);
    await expect(early.service.recordHandover(pickupId, employeeId)).rejects.toThrow('final scrap summary');
    const other = fixture(PickupStatus.SUMMARY_READY);
    other.pickup.assignment.employeeProfileId = '640000000000000000000099';
    await expect(other.service.recordHandover(pickupId, employeeId)).rejects.toThrow('assigned employee');
  });
  it('does not fabricate missing, negative, or interrupted durations', () => {
    const now = new Date('2026-01-01T11:00:00Z');
    expect(activityDuration(null, null, 'COMPLETED', now).state).toBe('UNAVAILABLE');
    expect(activityDuration('2026-01-01T11:00:00Z', '2026-01-01T10:00:00Z', 'COMPLETED', now).milliseconds).toBeNull();
    expect(activityDuration('2026-01-01T10:00:00Z', null, 'CANCELLED', now).state).toBe('INTERRUPTED');
    expect(pickupActivityDurations({ status: 'IN_PROGRESS', verifiedAt: '2026-01-01T10:00:00Z' }, now).collectionSession).toEqual({ milliseconds: 3600000, state: 'ACTIVE' });
    expect(pickupActivityDurations({ status: 'IN_PROGRESS', assignedAt: '2026-01-01T09:00:00Z', onTheWayAt: '2026-01-01T09:30:00Z' }, now).assignmentResponse).toEqual({ milliseconds: null, state: 'UNAVAILABLE' });
    expect(pickupActivityDurations({ status: 'SETTLED', reviewStartedAt: '2026-01-01T10:00:00Z' }, now).customerReview).toEqual({ milliseconds: null, state: 'UNAVAILABLE' });
  });
  it('verifies a fresh accurate arrival only with a configured radius', () => {
    const now = new Date('2026-01-01T11:00:00Z');
    const evidence = { latitude: 16.5, longitude: 80.6, accuracyMeters: 10, capturedAt: '2026-01-01T10:59:55Z' };
    expect(assessArrival([80.6, 16.5], evidence, '100', now).verificationResult).toBe('GPS_WITHIN_RADIUS');
    expect(assessArrival([80.6, 16.5], evidence, undefined, now).verificationResult).toBe('NOT_CONFIGURED');
  });
  it('rejects stale, inaccurate, missing, and out-of-area GPS when configured', () => {
    const now = new Date('2026-01-01T11:00:00Z');
    const evidence = { latitude: 16.5, longitude: 80.6, accuracyMeters: 10, capturedAt: '2026-01-01T10:59:55Z' };
    expect(() => assessArrival([80.6, 16.5], {}, '100', now)).toThrow('fresh GPS');
    expect(() => assessArrival([80.6, 16.5], { ...evidence, capturedAt: '2026-01-01T10:50:00Z' }, '100', now)).toThrow('stale');
    expect(() => assessArrival([80.6, 16.5], { ...evidence, accuracyMeters: 150 }, '100', now)).toThrow('accuracy');
    expect(() => assessArrival([81.6, 16.5], evidence, '100', now)).toThrow('outside');
  });
  it('records an audited arrival exception once and rejects a conflicting second approval', async () => {
    const { service, pickup } = fixture(PickupStatus.ON_THE_WAY);
    await service.approveArrivalException(pickupId, '640000000000000000000007', 'Customer address pin is incorrect');
    expect(pickup.arrivalExceptionApproval?.reason).toBe('Customer address pin is incorrect');
    expect(pickup.save).toHaveBeenCalledWith({ session });
    expect(service.pickupEventModel.create).toHaveBeenCalledWith([expect.objectContaining({ eventType: 'ARRIVAL_EXCEPTION_APPROVED', payload: expect.objectContaining({ reason: 'Customer address pin is incorrect' }) })], { session, ordered: true });
    await service.approveArrivalException(pickupId, '640000000000000000000007', 'Customer address pin is incorrect');
    expect(service.pickupEventModel.create).toHaveBeenCalledTimes(1);
    await expect(service.approveArrivalException(pickupId, '640000000000000000000007', 'Different reason submitted')).rejects.toThrow('already been approved');
    if (pickup.arrivalExceptionApproval) pickup.arrivalExceptionApproval.approvedAt = new Date(Date.now() - 31 * 60 * 1000);
    await service.approveArrivalException(pickupId, '640000000000000000000007', 'Customer pin remains inaccurate');
    expect(service.pickupEventModel.create).toHaveBeenCalledTimes(2);
  });
  it('rejects premature and invalid arrival exception requests', async () => {
    const { service } = fixture(PickupStatus.ASSIGNED);
    await expect(service.approveArrivalException(pickupId, '640000000000000000000007', 'Customer address pin is incorrect')).rejects.toThrow('employee en route');
    await expect(service.approveArrivalException(pickupId, '640000000000000000000007', 'short')).rejects.toThrow('10 to 500');
    expect(service.pickupEventModel.create).not.toHaveBeenCalled();
  });
  it('limits arrival-exception approval to dispatcher write access or Super Admin', () => {
    expect(Reflect.getMetadata(STAFF_ACCESS_KEY, AdminPickupActivityController.prototype.approveArrivalException))
      .toEqual({ write: [StaffRole.DISPATCHER] });
  });
  it('uses an assignment-bound Admin exception for GPS failure in the same arrival transaction', async () => {
    const { service, pickup } = fixture(PickupStatus.ON_THE_WAY);
    pickup.arrivalExceptionApproval = { employeeProfileId: profileId, assignedAt: pickup.assignment.assignedAt,
      approvedBy: '640000000000000000000007', approvedAt: new Date(), reason: 'Customer address pin is incorrect' };
    service.stateMachine = { transition: vi.fn().mockResolvedValue(pickup) };
    const previousRadius = process.env.PICKUP_ARRIVAL_RADIUS_METERS;
    process.env.PICKUP_ARRIVAL_RADIUS_METERS = '100';
    try {
      await service.markArrived(pickupId, employeeId, {});
      expect(service.stateMachine.transition).toHaveBeenCalledWith(expect.objectContaining({ session, payload: expect.objectContaining({ arrivalEvidence: expect.objectContaining({ verificationResult: 'ADMIN_APPROVED_EXCEPTION', exceptionReason: 'Customer address pin is incorrect' }) }) }));
      pickup.arrivalExceptionApproval.assignedAt = new Date('2026-01-01T09:00:00Z');
      await expect(service.markArrived(pickupId, employeeId, {})).rejects.toThrow('fresh GPS');
    } finally {
      if (previousRadius === undefined) delete process.env.PICKUP_ARRIVAL_RADIUS_METERS;
      else process.env.PICKUP_ARRIVAL_RADIUS_METERS = previousRadius;
    }
  });
});
