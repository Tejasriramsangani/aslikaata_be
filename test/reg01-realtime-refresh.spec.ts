import { describe, expect, it, vi } from 'vitest';
import { OutboxService } from '../src/modules/outbox/outbox.service.js';
import { EmployeesService } from '../src/modules/employees/employees.service.js';
import { EmployeeStatus } from '../src/modules/employees/schemas/employee-profile.schema.js';

describe('REG-01 admin realtime refresh', () => {
  it.each(['summary.ready', 'settlement.completed', 'otp.verified'])('sends %s to the admin dashboard with a pickup identifier only', async (eventType) => {
    const event = { _id: 'event-1', eventType, payload: { pickupId: 'pickup-1', customerId: 'customer-1', paymentReference: 'private-reference' },
      status: 'PENDING', retryCount: 0, save: vi.fn().mockResolvedValue(undefined) };
    const model = { find: vi.fn(() => ({ sort: () => ({ limit: async () => [event] }) })) };
    const gateway = { emitToPickup: vi.fn().mockResolvedValue(undefined), emitToUser: vi.fn().mockResolvedValue(undefined),
      emitToAdminDashboard: vi.fn().mockResolvedValue(undefined) };
    const service = new OutboxService(model as never, gateway as never, {} as never, {} as never, { notify: vi.fn() } as never);

    expect(await service.processPendingEvents()).toEqual({ processed: 1, failed: 0 });
    expect(gateway.emitToAdminDashboard).toHaveBeenCalledWith(eventType, { pickupId: 'pickup-1' });
    expect(gateway.emitToAdminDashboard.mock.calls[0]?.[1]).not.toHaveProperty('paymentReference');
  });

  it('publishes a saved employee duty change to the admin dashboard', async () => {
    const outbox = { createEvent: vi.fn().mockResolvedValue(undefined) };
    const profile = { _id: 'profile-1', status: EmployeeStatus.APPROVED, onDuty: false, save: vi.fn().mockResolvedValue(undefined) };
    const employees = Object.create(EmployeesService.prototype) as EmployeesService & { getProfile: () => Promise<typeof profile> };
    employees.getProfile = vi.fn().mockResolvedValue(profile);
    Object.defineProperty(employees, 'outboxService', { value: outbox });
    expect((await employees.setDuty('employee-1', true)).onDuty).toBe(true);
    expect(profile.save).toHaveBeenCalledOnce();
    expect(outbox.createEvent).toHaveBeenCalledWith('employee.duty_changed', { employeeProfileId: 'profile-1' });

    const event = { _id: 'event-2', eventType: 'employee.duty_changed', payload: { employeeProfileId: 'profile-1', privateField: 'hidden' },
      status: 'PENDING', retryCount: 0, save: vi.fn().mockResolvedValue(undefined) };
    const model = { find: vi.fn(() => ({ sort: () => ({ limit: async () => [event] }) })) };
    const gateway = { emitToAdminDashboard: vi.fn().mockResolvedValue(undefined) };
    const worker = new OutboxService(model as never, gateway as never, {} as never, {} as never, {} as never);
    expect(await worker.processPendingEvents()).toEqual({ processed: 1, failed: 0 });
    expect(gateway.emitToAdminDashboard).toHaveBeenCalledWith('employee.duty_changed', { employeeProfileId: 'profile-1' });
  });
});
