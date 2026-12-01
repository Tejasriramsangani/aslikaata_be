import 'reflect-metadata';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { UserRole, ROLES_KEY } from '../src/common/decorators/roles.decorator.js';
import { signParams } from '../src/common/utils/cloudinary.util.js';
import { EmployeesController } from '../src/modules/employees/employees.controller.js';
import { EmployeesService } from '../src/modules/employees/employees.service.js';

const profileId = '000000000000000000000401';
const otherProfileId = '000000000000000000000402';
const keys = ['CLOUDINARY_CLOUD_NAME', 'CLOUDINARY_API_KEY', 'CLOUDINARY_API_SECRET'] as const;
let saved: Record<string, string | undefined>;

beforeEach(() => {
  saved = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
  process.env.CLOUDINARY_CLOUD_NAME = 'democloud';
  process.env.CLOUDINARY_API_KEY = '123456789012345';
  process.env.CLOUDINARY_API_SECRET = 'topsecretvalue';
});
afterEach(() => keys.forEach((key) => saved[key] === undefined ? delete process.env[key] : process.env[key] = saved[key]));

function response(id = profileId) {
  const publicId = `aslikaata/catalog/employee/${id}/asset-one`;
  const version = 1700000000;
  return {
    publicId, version, signature: signParams({ public_id: publicId, version }, 'topsecretvalue'),
    secureUrl: `https://res.cloudinary.com/democloud/image/upload/v${version}/${publicId}.webp`,
    resourceType: 'image', format: 'webp', bytes: 24000, width: 640, height: 480,
  };
}

describe('Employee profile photo ownership', () => {
  it('restricts both upload operations to an authenticated employee', () => {
    expect(Reflect.getMetadata(ROLES_KEY, EmployeesController.prototype.authorizeProfilePhoto)).toEqual([UserRole.EMPLOYEE]);
    expect(Reflect.getMetadata(ROLES_KEY, EmployeesController.prototype.confirmProfilePhoto)).toEqual([UserRole.EMPLOYEE]);
  });

  it('issues a signed upload only for the caller’s existing profile', async () => {
    const service: any = Object.create(EmployeesService.prototype);
    service.profileModel = { findOne: vi.fn(() => ({ select: vi.fn(async () => ({ _id: profileId })) })) };
    const signed = await service.authorizeProfilePhoto('employee-user');
    expect(signed.folder).toBe(`aslikaata/catalog/employee/${profileId}`);
    expect(JSON.stringify(signed)).not.toContain('topsecretvalue');
    service.profileModel.findOne = vi.fn(() => ({ select: vi.fn(async () => null) }));
    await expect(service.authorizeProfilePhoto('stranger')).rejects.toBeInstanceOf(NotFoundException);
  });

  it('rejects forged and cross-employee uploads before changing the profile', async () => {
    const update = vi.fn();
    const service: any = Object.create(EmployeesService.prototype);
    service.profileModel = { findOne: vi.fn(async () => ({ _id: profileId, profilePhotoAsset: null })), findOneAndUpdate: update };
    await expect(service.confirmProfilePhoto('employee-user', response(otherProfileId))).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.confirmProfilePhoto('employee-user', { ...response(), signature: '0'.repeat(40) })).rejects.toBeInstanceOf(BadRequestException);
    expect(update).not.toHaveBeenCalled();
  });

  it('rejects another employee’s asset and uses a compare-and-set update for its own verified asset', async () => {
    const profile = { _id: profileId, profilePhotoAsset: null };
    const service: any = Object.create(EmployeesService.prototype);
    service.profileModel = {
      findOne: vi.fn(async () => profile),
      exists: vi.fn(async () => ({ _id: otherProfileId })),
      findOneAndUpdate: vi.fn(async () => ({ ...profile, profilePhotoUrl: response().secureUrl })),
    };
    await expect(service.confirmProfilePhoto('employee-user', response())).rejects.toBeInstanceOf(BadRequestException);
    service.profileModel.exists.mockResolvedValue(null);
    await expect(service.confirmProfilePhoto('employee-user', response())).resolves.toMatchObject({ profilePhotoUrl: response().secureUrl });
    expect(service.profileModel.findOneAndUpdate).toHaveBeenCalledWith(
      { _id: profileId, 'profilePhotoAsset.publicId': null },
      { $set: { profilePhotoUrl: response().secureUrl, profilePhotoAsset: expect.objectContaining({ publicId: response().publicId }) } },
      { new: true, runValidators: true },
    );
  });
});
