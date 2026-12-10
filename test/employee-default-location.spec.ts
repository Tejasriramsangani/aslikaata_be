import { describe, expect, it, vi } from 'vitest';
import { EmployeesService } from '../src/modules/employees/employees.service.js';

describe('employee default Service Location', () => {
  it('assigns a newly created profile to the active default Vijayawada location', async () => {
    const defaultLocationId = '64b000000000000000000001';
    const savedProfile = vi.fn(async (profile: Record<string, unknown>) => profile);
    const profileModel = {
      findOne: vi.fn(async () => null),
      exists: vi.fn(async () => false),
      create: savedProfile,
    };
    const divisionModel = {
      find: vi.fn(() => ({ select: vi.fn(() => ({ lean: vi.fn(async () => [{ _id: defaultLocationId, isActive: true }]) })) })),
    };
    const service = Object.assign(Object.create(EmployeesService.prototype), {
      profileModel,
      divisionModel,
      sequenceService: { generateEmployeeCode: vi.fn(async () => 'AK-EMP-TEST-1') },
    }) as EmployeesService;

    const profile = await service.createOrUpdateProfile('user-1', { fullName: 'Synthetic Test Picker' });

    expect(divisionModel.find).toHaveBeenCalledWith({ code: 'VJA_C' });
    expect(savedProfile).toHaveBeenCalledWith(expect.objectContaining({ divisionId: defaultLocationId }));
    expect(profile).toMatchObject({ divisionId: defaultLocationId, fullName: 'Synthetic Test Picker' });
  });
});
