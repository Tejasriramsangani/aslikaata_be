import 'reflect-metadata';
import { ConflictException } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ROLES_KEY, UserRole } from '../src/common/decorators/roles.decorator.js';
import { STAFF_ACCESS_KEY } from '../src/common/decorators/staff-access.decorator.js';
import {
  CATALOG_ALLOWED_FORMATS,
  signCatalogImageUpload,
  signParams,
  verifyCatalogImageUpload,
} from '../src/common/utils/cloudinary.util.js';
import { CatalogController } from '../src/modules/catalog/catalog.controller.js';
import { CatalogService } from '../src/modules/catalog/catalog.service.js';

const KEYS = ['CLOUDINARY_CLOUD_NAME', 'CLOUDINARY_API_KEY', 'CLOUDINARY_API_SECRET'] as const;
const targetId = '000000000000000000000401';
const adminId = '000000000000000000000301';
const updatedAt = '2026-11-17T08:00:00.000Z';
let saved: Record<string, string | undefined> = {};

beforeEach(() => {
  saved = Object.fromEntries(KEYS.map((key) => [key, process.env[key]]));
  process.env.CLOUDINARY_CLOUD_NAME = 'democloud';
  process.env.CLOUDINARY_API_KEY = '123456789012345';
  process.env.CLOUDINARY_API_SECRET = 'topsecretvalue';
});
afterEach(() => KEYS.forEach((key) => saved[key] === undefined ? delete process.env[key] : process.env[key] = saved[key]));

function uploadResponse(overrides: Record<string, unknown> = {}) {
  const publicId = `aslikaata/catalog/category/${targetId}/asset-one`;
  const version = 1700000000;
  return {
    targetType: 'CATEGORY' as const,
    targetId,
    expectedUpdatedAt: updatedAt,
    publicId,
    version,
    signature: signParams({ public_id: publicId, version }, 'topsecretvalue'),
    secureUrl: `https://res.cloudinary.com/democloud/image/upload/v${version}/${publicId}.webp`,
    resourceType: 'image',
    format: 'webp',
    bytes: 24000,
    width: 640,
    height: 480,
    ...overrides,
  };
}

describe('Catalog image storage boundary', () => {
  it('issues target-specific signed uploads without exposing the secret', () => {
    const signed = signCatalogImageUpload('MATERIAL', targetId, 1_700_000_000_000)!;
    expect(signed.folder).toBe(`aslikaata/catalog/material/${targetId}`);
    expect(signed.allowedFormats).toBe(CATALOG_ALLOWED_FORMATS);
    expect(signed.publicId).toBeTruthy();
    expect(JSON.stringify(signed)).not.toContain('topsecretvalue');
  });

  it('fails closed when durable storage is not fully configured', () => {
    delete process.env.CLOUDINARY_API_SECRET;
    expect(signCatalogImageUpload('CATEGORY', targetId)).toBeNull();
    const service: any = Object.create(CatalogService.prototype);
    expect(service.getCatalogImageConfig()).toMatchObject({ enabled: false, provider: null, maxMb: 5 });
  });

  it('accepts only authentic decoded, bounded, version-matched images', () => {
    expect(verifyCatalogImageUpload(uploadResponse(), 'CATEGORY', targetId)).toMatchObject({ valid: true });
    expect(verifyCatalogImageUpload(uploadResponse({ signature: '0'.repeat(40) }), 'CATEGORY', targetId)).toMatchObject({ valid: false });
    expect(verifyCatalogImageUpload(uploadResponse({ format: 'svg' }), 'CATEGORY', targetId)).toMatchObject({ valid: false });
    expect(verifyCatalogImageUpload(uploadResponse({ bytes: 6 * 1024 * 1024 }), 'CATEGORY', targetId)).toMatchObject({ valid: false });
    expect(verifyCatalogImageUpload(uploadResponse({ secureUrl: 'https://res.cloudinary.com/democloud/image/upload/v1/other.webp' }), 'CATEGORY', targetId)).toMatchObject({ valid: false });
    expect(verifyCatalogImageUpload(uploadResponse(), 'MATERIAL', targetId)).toMatchObject({ valid: false });
  });

  it('keeps every image endpoint Super Admin-only', () => {
    const handlers = [
      CatalogController.prototype.getCatalogImageConfig,
      CatalogController.prototype.signCatalogImage,
      CatalogController.prototype.commitCatalogImage,
      CatalogController.prototype.removeCatalogImage,
    ];
    for (const handler of handlers) {
      expect(Reflect.getMetadata(ROLES_KEY, handler)).toEqual([UserRole.ADMIN]);
      expect(Reflect.getMetadata(STAFF_ACCESS_KEY, handler)).toBeUndefined();
    }
  });

  it('publishes image metadata and its audit in the same transaction', async () => {
    const session = { isolated: true };
    const current = { updatedAt: new Date(updatedAt), iconUrl: 'https://old.example/image.webp', iconAsset: null };
    const updated = { ...current, iconUrl: uploadResponse().secureUrl };
    const findOneAndUpdate = vi.fn(async () => updated);
    const service: any = Object.create(CatalogService.prototype);
    service.categoryModel = {
      findById: vi.fn(() => ({ session: vi.fn(async () => current) })),
      findOneAndUpdate,
    };
    service.auditLogModel = { create: vi.fn(async () => []) };
    service.transactionRunner = { runInTransaction: (work: (value: object) => unknown) => work(session) };

    await expect(service.commitCatalogImage(uploadResponse(), adminId)).resolves.toBe(updated);
    expect(findOneAndUpdate).toHaveBeenCalledWith(
      { _id: targetId, updatedAt: new Date(updatedAt) },
      { $set: expect.objectContaining({ iconUrl: uploadResponse().secureUrl, iconAsset: expect.objectContaining({ provider: 'CLOUDINARY' }) }) },
      { new: true, runValidators: true, session },
    );
    expect(service.auditLogModel.create).toHaveBeenCalledWith(
      [expect.objectContaining({ action: 'SCRAP_CATEGORY_IMAGE_CHANGED', actorId: adminId, metadata: expect.objectContaining({ previousUrl: current.iconUrl, nextUrl: uploadResponse().secureUrl }) })],
      { session, ordered: true },
    );
  });

  it('preserves the previous published image when the record changed during upload', async () => {
    const findOneAndUpdate = vi.fn();
    const service: any = Object.create(CatalogService.prototype);
    service.categoryModel = {
      findById: vi.fn(() => ({ session: vi.fn(async () => ({ updatedAt: new Date('2026-11-17T08:01:00.000Z'), iconUrl: 'https://old.example/image.webp' })) })),
      findOneAndUpdate,
    };
    service.transactionRunner = { runInTransaction: (work: (value: object) => unknown) => work({ isolated: true }) };
    service.cleanupRetiredCatalogImage = vi.fn(async () => undefined);

    await expect(service.commitCatalogImage(uploadResponse(), adminId)).rejects.toBeInstanceOf(ConflictException);
    expect(findOneAndUpdate).not.toHaveBeenCalled();
    expect(service.cleanupRetiredCatalogImage).toHaveBeenCalledWith(uploadResponse().publicId);
  });

  it('removes the public reference atomically, audits it, then requests safe cleanup', async () => {
    const session = { isolated: true };
    const oldAsset = { provider: 'CLOUDINARY', publicId: `aslikaata/catalog/category/${targetId}/old`, version: 1 };
    const current = { updatedAt: new Date(updatedAt), iconUrl: 'https://old.example/image.webp', iconAsset: oldAsset };
    const updated = { ...current, iconUrl: null, iconAsset: null };
    const service: any = Object.create(CatalogService.prototype);
    service.categoryModel = {
      findById: vi.fn(() => ({ session: vi.fn(async () => current) })),
      findOneAndUpdate: vi.fn(async () => updated),
    };
    service.auditLogModel = { create: vi.fn(async () => []) };
    service.transactionRunner = { runInTransaction: (work: (value: object) => unknown) => work(session) };
    service.cleanupRetiredCatalogImage = vi.fn(async () => undefined);

    await expect(service.removeCatalogImage({ targetType: 'CATEGORY', targetId, expectedUpdatedAt: updatedAt }, adminId)).resolves.toBe(updated);
    expect(service.categoryModel.findOneAndUpdate).toHaveBeenCalledWith(
      { _id: targetId, updatedAt: new Date(updatedAt) },
      { $set: { iconUrl: null, iconAsset: null } },
      { new: true, runValidators: true, session },
    );
    expect(service.auditLogModel.create).toHaveBeenCalledWith(
      [expect.objectContaining({ action: 'SCRAP_CATEGORY_IMAGE_REMOVED', actorId: adminId })],
      { session, ordered: true },
    );
    expect(service.cleanupRetiredCatalogImage).toHaveBeenCalledWith(oldAsset.publicId);
  });
});
