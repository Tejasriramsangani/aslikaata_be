import { ConflictException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { Types } from 'mongoose';
import { ScrapTypesService, INITIAL_SCRAP_TYPES } from '../src/modules/catalog/scrap-types.service';

function createScrapTypesHarness() {
  const cat1 = new Types.ObjectId().toString();
  const cat2 = new Types.ObjectId().toString();
  const prod1 = new Types.ObjectId().toString();
  const prod2 = new Types.ObjectId().toString();
  const prod3 = new Types.ObjectId().toString();

  const categories = [
    { _id: cat1, name: 'Metals', code: 'metals', iconUrl: 'https://cdn.example.com/metals.png', isActive: true },
    { _id: cat2, name: 'Paper', code: 'paper', iconUrl: 'https://cdn.example.com/paper.png', isActive: true },
  ];
  const products = [
    { _id: prod1, name: 'Iron', code: 'iron', categoryId: cat1, imageUrl: 'https://cdn.example.com/iron.png', isActive: true },
    { _id: prod2, name: 'Copper', code: 'copper', categoryId: cat1, imageUrl: 'https://cdn.example.com/copper.png', isActive: true },
    { _id: prod3, name: 'Cardboard', code: 'cardboard', categoryId: cat2, imageUrl: 'https://cdn.example.com/cardboard.png', isActive: true },
  ];

  const store: any[] = [];
  let seeded = false;

  const makeDoc = (raw: any) => ({
    ...raw,
    save: vi.fn(async function (this: any) {
      this.updatedAt = new Date();
      return this;
    }),
  });

  const scrapTypeModel: any = {
    countDocuments: vi.fn(async (filter: any = {}) =>
      store.filter((d) => {
        if (filter.archivedAt === null && d.archivedAt !== null) return false;
        if (filter.isActive !== undefined && d.isActive !== filter.isActive) return false;
        return true;
      }).length,
    ),
    updateOne: vi.fn(async (query: any, update: any) => {
      if (update.$setOnInsert) {
        const exists = store.find((d) => d.code === query.code);
        if (!exists) {
          store.push(makeDoc({ _id: new Types.ObjectId(), ...update.$setOnInsert, updatedAt: new Date() }));
        }
      } else if (update.$set) {
        const doc = store.find((d) => d._id.toString() === String(query._id));
        if (doc) {
          Object.assign(doc, update.$set);
          if (update.$inc?.version) doc.version += update.$inc.version;
        }
      }
    }),
    findOne: vi.fn((query: any = {}) => ({
      sort: () => ({
        select: () => ({
          lean: async () => [...store].sort((a, b) => b.displayOrder - a.displayOrder)[0] || null,
        }),
      }),
      lean: async () => store.find((d) => query.code instanceof RegExp ? query.code.test(d.code) : d.code === query.code) || null,
    })),
    findById: vi.fn((id: string) => ({
      exec: async () => store.find((d) => d._id.toString() === id) || null,
    })),
    find: vi.fn((filter: any = {}) => {
      const filtered = store.filter((d) => {
        if (filter.archivedAt === null && d.archivedAt !== null) return false;
        if (filter.isActive !== undefined && d.isActive !== filter.isActive) return false;
        if (filter.code?.$in && !filter.code.$in.some((value: string | RegExp) => value instanceof RegExp ? value.test(d.code) : value === d.code)) return false;
        return true;
      });
      return {
        sort: () => ({
          exec: async () => [...filtered].sort((a, b) => a.displayOrder - b.displayOrder),
          select: () => ({
            lean: async () => [...filtered].sort((a, b) => a.displayOrder - b.displayOrder),
          }),
        }),
        exec: async () => filtered,
      };
    }),
    create: vi.fn(async (data: any) => {
      const doc = makeDoc({ _id: new Types.ObjectId(), ...data, updatedAt: new Date() });
      store.push(doc);
      return doc;
    }),
  };

  const categoryModel: any = {
    find: vi.fn((filter: any = {}) => ({
      select: () => ({
        lean: async () =>
          filter._id?.$in
            ? categories.filter((c) => filter._id.$in.includes(c._id))
            : categories,
      }),
    })),
  };

  const productModel: any = {
    find: vi.fn((filter: any = {}) => ({
      select: () => ({
        lean: async () =>
          filter._id?.$in
            ? products.filter((p) => filter._id.$in.includes(p._id))
            : products,
      }),
    })),
  };

  const appSettingModel: any = {
    findOne: vi.fn(() => ({ lean: async () => (seeded ? { key: 'scrap_types_v1_seeded', value: true } : null) })),
    updateOne: vi.fn(async () => {
      seeded = true;
    }),
  };

  const auditLogModel: any = { create: vi.fn(async () => ({})) };

  const service = new ScrapTypesService(
    scrapTypeModel,
    categoryModel,
    productModel,
    appSettingModel,
    auditLogModel,
  );

  return { service, store, cat1, cat2, prod1, prod2, prod3, auditLogModel };
}

describe('Dynamic Scrap Type Management', () => {
  it('idempotently seeds the 13 initial scrap types and does not overwrite admin edits', async () => {
    const { service, store } = createScrapTypesHarness();
    await service.ensureInitialScrapTypes();
    expect(store).toHaveLength(INITIAL_SCRAP_TYPES.length);

    const iron = store.find((d) => d.code === 'iron');
    await service.updateScrapType(iron._id.toString(), { name: 'Heavy Iron' }, 'admin-1');
    await service.ensureInitialScrapTypes();
    expect(store.find((d) => d.code === 'iron').name).toBe('Heavy Iron');
  });

  it('supports HYBRID category + product mapping with deduplicated resolved products', async () => {
    const { service, cat1, prod1, prod3 } = createScrapTypesHarness();
    const created = await service.createScrapType(
      {
        name: 'Metals & Cardboard',
        mappingMode: 'HYBRID',
        mappedCategoryIds: [cat1],
        mappedProductIds: [prod1, prod3], // prod1 overlaps with cat1!
        imageUrl: 'https://cdn.example.com/custom.png',
        imageSource: 'CUSTOM_UPLOAD',
      },
      'admin-1',
    );
    expect(created.code).toBe('metals_cardboard');
    // cat1 has prod1 & prod2; prod1 + prod3 -> deduplicated to 3 products [prod1, prod2, prod3]
    expect(created.resolvedProductIds).toHaveLength(3);
    expect(new Set(created.resolvedProductIds).size).toBe(3);
  });

  it('supports independent scrap types, optimistic concurrency, status toggle, and archiving', async () => {
    const { service } = createScrapTypesHarness();
    const created = await service.createScrapType(
      { name: 'Solar Panels', mappingMode: 'INDEPENDENT' },
      'admin-1',
    );
    expect(created.resolvedProductIds).toEqual([]);

    await expect(
      service.updateScrapType(created.id, { name: 'Stale Edit', expectedVersion: 99 }, 'admin-1'),
    ).rejects.toThrow(ConflictException);

    const deactivated = await service.setScrapTypeStatus(created.id, { isActive: false }, 'admin-1');
    expect(deactivated.isActive).toBe(false);
    const customerList = await service.listActiveCustomerScrapTypes();
    expect(customerList.some((x) => x.code === 'solar_panels')).toBe(false);

    const archived = await service.setScrapTypeArchived(created.id, { archived: true }, 'admin-1');
    expect(archived.archivedAt).toBeTruthy();
  });
});
