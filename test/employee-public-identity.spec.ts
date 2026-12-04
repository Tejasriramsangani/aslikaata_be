import { describe, expect, it, vi } from 'vitest';
import { PickupsService } from '../src/modules/pickups/pickups.service.js';

describe('customer pickup executive identity', () => {
  it('returns the current official employee code and safe public fields without internal profile IDs', async () => {
    const profile = {
      userId: 'user-internal-id',
      fullName: 'Ravi Kumar',
      employeeCode: 'AK-EMP-009',
      profilePhotoUrl: 'https://cdn.example.test/ravi.jpg',
      status: 'APPROVED',
    };
    const employeeProfileModel = {
      findById: vi.fn(() => ({ select: vi.fn(async () => profile) })),
    };
    const userModel = {
      findById: vi.fn(() => ({ select: vi.fn(async () => ({ mobile: '9999999999' })) })),
    };
    const service = new PickupsService({} as never, {} as never, {} as never, {} as never, {} as never, {} as never, {} as never);
    (service as unknown as Record<string, unknown>).employeeProfileModel = employeeProfileModel;
    (service as unknown as Record<string, unknown>).userModel = userModel;

    const result = await (service as any).withEmployeePhone({
      _id: 'pickup-id',
      assignment: { employeeProfileId: 'profile-internal-id', employeeCode: 'AK-EMP-OLD', employeeName: 'Old Name' },
    });

    expect(result.assignment).toEqual({
      employeeName: 'Ravi Kumar',
      employeeCode: 'AK-EMP-009',
      employeeVerified: true,
      employeePhotoUrl: 'https://cdn.example.test/ravi.jpg',
      employeePhone: '9999999999',
    });
    expect(result.assignment).not.toHaveProperty('employeeProfileId');
    expect(result.assignment).not.toHaveProperty('assignedBy');
  });
});
