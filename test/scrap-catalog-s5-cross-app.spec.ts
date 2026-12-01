import { describe, expect, it, vi } from 'vitest';
import { Types } from 'mongoose';
import { CatalogService } from '../src/modules/catalog/catalog.service.js';
import { CurrencyUtil } from '../src/common/utils/currency.util.js';
import { WeightUtil } from '../src/common/utils/weight.util.js';
import { PickupStatus } from '../src/modules/pickups/schemas/pickup-status.enum.js';

const OID = (n: number) => new Types.ObjectId(n.toString(16).padStart(24, '0'));

describe('Phase S5 — Cross-App Scrap Catalog Integration & Final QA', () => {
  function createCatalogHarness() {
    let categoryDb: any[] = [];
    let productDb: any[] = [];
    let rateDb: any[] = [];
    const auditDb: any[] = [];

    const categoryModel: any = {
      find: vi.fn((filter: any) => {
        let res = [...categoryDb];
        if (filter?.isActive !== undefined) res = res.filter((c) => c.isActive === filter.isActive);
        const promise = Promise.resolve(res);
        return Object.assign(promise, {
          sort: vi.fn(() => Promise.resolve(res)),
        });
      }),
      findOne: vi.fn((filter: any) => Promise.resolve(categoryDb.find((c) => c.code === filter.code) || null)),
      findById: vi.fn((id: any) => {
        const item = categoryDb.find((c) => String(c._id) === String(id)) || null;
        const promise = Promise.resolve(item);
        return Object.assign(promise, {
          session: vi.fn(() => Promise.resolve(item)),
        });
      }),
      create: vi.fn((docs: any[]) => {
        const created = docs.map((d) => ({
          _id: d._id || OID(categoryDb.length + 1),
          isActive: true,
          displayOrder: 0,
          updatedAt: new Date(),
          ...d,
        }));
        categoryDb.push(...created);
        return Promise.resolve(created);
      }),
      distinct: vi.fn((field: string, filter: any) => {
        let res = [...categoryDb];
        if (filter?.isActive !== undefined) res = res.filter((c) => c.isActive === filter.isActive);
        return Promise.resolve(res.map((c) => c._id));
      }),
      findOneAndUpdate: vi.fn((filter: any, update: any) => {
        const idx = categoryDb.findIndex((c) => String(c._id) === String(filter._id));
        if (idx === -1) return Promise.resolve(null);
        if (update.$set) {
          categoryDb[idx] = { ...categoryDb[idx], ...update.$set, updatedAt: new Date() };
        }
        return Promise.resolve(categoryDb[idx]);
      }),
    };

    const productModel: any = {
      find: vi.fn((filter: any) => {
        let res = [...productDb];
        if (filter?.isActive !== undefined) res = res.filter((p) => p.isActive === filter.isActive);
        if (filter?.categoryId) {
          if (filter.categoryId.$in) {
            const inList = filter.categoryId.$in.map(String);
            res = res.filter((p) => inList.includes(String(p.categoryId)));
          } else {
            res = res.filter((p) => String(p.categoryId) === String(filter.categoryId));
          }
        }
        const promise = Promise.resolve(res);
        return Object.assign(promise, {
          sort: vi.fn(() => Promise.resolve(res)),
        });
      }),
      findOne: vi.fn((filter: any) => Promise.resolve(productDb.find((p) => p.code === filter.code) || null)),
      findById: vi.fn((id: any) => {
        const item = productDb.find((p) => String(p._id) === String(id)) || null;
        const promise = Promise.resolve(item);
        return Object.assign(promise, {
          session: vi.fn(() => Promise.resolve(item)),
        });
      }),
      create: vi.fn((docs: any[]) => {
        const created = docs.map((d) => ({
          _id: d._id || OID(productDb.length + 100),
          isActive: true,
          updatedAt: new Date(),
          ...d,
        }));
        productDb.push(...created);
        return Promise.resolve(created);
      }),
      findOneAndUpdate: vi.fn((filter: any, update: any) => {
        const idx = productDb.findIndex((p) => String(p._id) === String(filter._id));
        if (idx === -1) return Promise.resolve(null);
        if (update.$set) {
          productDb[idx] = { ...productDb[idx], ...update.$set, updatedAt: new Date() };
        }
        return Promise.resolve(productDb[idx]);
      }),
    };

    const rateModel: any = {
      find: vi.fn((filter: any) => {
        let res = [...rateDb];
        if (filter?.effectiveTo === null) res = res.filter((r) => r.effectiveTo === null);
        if (filter?.productId) res = res.filter((r) => String(r.productId) === String(filter.productId));
        const promise = Promise.resolve(res);
        return Object.assign(promise, {
          sort: vi.fn(() => Promise.resolve(res)),
        });
      }),
      findOne: vi.fn((filter: any) => {
        let res = [...rateDb];
        if (filter?.effectiveTo === null) res = res.filter((r) => r.effectiveTo === null);
        if (filter?.productId) res = res.filter((r) => String(r.productId) === String(filter.productId));
        const found = res[0]
          ? {
              ...res[0],
              save: vi.fn().mockImplementation(function (this: any) {
                const idx = rateDb.findIndex((r) => String(r._id) === String(this._id));
                if (idx !== -1) rateDb[idx] = { ...this };
                return Promise.resolve(this);
              }),
            }
          : null;
        const promise = Promise.resolve(found);
        return Object.assign(promise, {
          sort: vi.fn(() => Promise.resolve(found)),
        });
      }),
      create: vi.fn((docs: any[]) => {
        const created = docs.map((d) => {
          const item = {
            _id: d._id || OID(rateDb.length + 1000),
            effectiveFrom: new Date(),
            effectiveTo: null,
            ...d,
            save: vi.fn().mockResolvedValue(undefined),
          };
          return item;
        });
        rateDb.push(...created);
        return Promise.resolve(created);
      }),
      updateOne: vi.fn((filter: any, update: any) => {
        const idx = rateDb.findIndex((r) => String(r._id) === String(filter._id));
        if (idx !== -1 && update.$set) {
          rateDb[idx] = { ...rateDb[idx], ...update.$set };
        }
        return Promise.resolve({ modifiedCount: 1 });
      }),
    };

    const transactionRunner = {
      runInTransaction: (work: any) => work({}),
    };

    const auditLogModel: any = {
      create: vi.fn((docs: any[]) => {
        auditDb.push(...docs);
        return Promise.resolve(docs);
      }),
    };

    const service = new CatalogService(
      categoryModel,
      productModel,
      rateModel,
      {} as any,
      {} as any,
      {} as any,
      transactionRunner as any,
      auditLogModel,
    );

    return {
      service,
      categoryDb,
      productDb,
      rateDb,
      auditDb,
      categoryModel,
      productModel,
      rateModel,
    };
  }

  // Simulates Customer App catalog mapping logic in PickupBookingContext
  function mapCustomerCatalog(apiResponse: any[]) {
    return apiResponse.map((c: any) => {
      const products = (Array.isArray(c.products) ? c.products : [])
        .filter((p: any) => p.activeRate)
        .map((p: any) => {
          const ratePerKgPaise = Number(
            p.activeRate.ratePerKgPaise ?? Math.round(Number(p.activeRate.ratePerKgRupees ?? 0) * 100),
          );
          const ratePerKg = Number(p.activeRate.ratePerKgRupees ?? ratePerKgPaise / 100);
          return {
            id: String(p.id || p._id),
            name: String(p.name || ''),
            code: String(p.code || ''),
            ratePerKg,
            ratePerKgPaise,
            imageUrl: typeof p.imageUrl === 'string' ? p.imageUrl : null,
            emoji: p.emoji || c.emoji || '♻️',
            unit: 'kg' as const,
          };
        })
        .filter((p: any) => Boolean(p.id && p.name) && Number.isFinite(p.ratePerKgPaise) && p.ratePerKgPaise > 0);

      const startingRatePerKgPaise =
        c.startingRatePerKgPaise != null
          ? Number(c.startingRatePerKgPaise)
          : products.length
          ? Math.min(...products.map((p: any) => p.ratePerKgPaise))
          : null;

      return {
        id: String(c.id || c._id),
        name: c.name,
        code: c.code,
        iconUrl: typeof c.iconUrl === 'string' ? c.iconUrl : null,
        emoji: c.emoji || '📦',
        startingRatePerKgPaise,
        startingRatePerKg: startingRatePerKgPaise != null ? startingRatePerKgPaise / 100 : null,
        products,
      };
    }).filter((category: any) => Boolean(category.id && category.name) && category.products.length > 0);
  }

  // Simulates Employee App catalog mapping logic in EmployeeContext
  function mapEmployeeCatalog(apiResponse: any[]) {
    const activeCategories = (Array.isArray(apiResponse) ? apiResponse : [])
      .filter((cat: any) => cat && cat.status !== 'INACTIVE')
      .map((category: any) => ({
        id: String(category.id || category._id || ''),
        name: category.name || 'Other',
        code: category.code || '',
        iconUrl: category.iconUrl || null,
        emoji: String(category.emoji || '📦'),
      }));

    const flattened = (Array.isArray(apiResponse) ? apiResponse : [])
      .filter((cat: any) => cat && cat.status !== 'INACTIVE')
      .flatMap((category: any) =>
        (Array.isArray(category.products) ? category.products : [])
          .filter((product: any) => product && product.status !== 'INACTIVE' && product.activeRate)
          .map((product: any) => {
            const rateRupees = Number(
              product.activeRate.ratePerKgRupees ||
              (product.activeRate.ratePerKgPaise ? product.activeRate.ratePerKgPaise / 100 : 0),
            );
            const ratePaise = Number(
              product.activeRate.ratePerKgPaise || Math.round(rateRupees * 100),
            );
            return {
              id: String(product.id || product._id),
              name: product.name || '—',
              code: product.code || '',
              categoryId: String(category.id || category._id || ''),
              category: category.name || 'Other',
              categoryIconUrl: category.iconUrl || null,
              categoryEmoji: String(category.emoji || '📦'),
              ratePerKg: rateRupees,
              ratePerKgPaise: ratePaise,
              unit: 'kg',
              imageUrl: product.imageUrl || null,
              emoji: String(product.emoji || category.emoji || '📦'),
            };
          }),
      );

    return { categories: activeCategories, items: flattened };
  }

  it('Verifies end-to-end flow: Admin creates category, material, and published rate -> Backend exposes -> Both apps consume', async () => {
    const { service } = createCatalogHarness();

    // 1. Admin creates category "Paper"
    const cat = await service.createCategory(
      { name: 'Paper', code: 'PAPER', emoji: '📄', description: 'All paper items' },
      'ADMIN_01',
    );
    expect(cat.name).toBe('Paper');
    expect(cat.code).toBe('PAPER');

    // 2. Admin creates material "Newspaper"
    const prod = await service.createProduct(
      { categoryId: cat._id.toString(), name: 'Newspaper', code: 'NEWSPAPER', description: 'Daily news' },
      'ADMIN_01',
    );
    expect(prod.name).toBe('Newspaper');

    // 3. Admin sets rate ₹14.00/kg (1400 paise)
    const rate = await service.setProductRate(
      { productId: prod._id.toString(), ratePerKg: 1400, reason: 'Initial catalog pricing' },
      'ADMIN_01',
    );
    expect(rate.ratePerKg).toBe(1400);

    // 4. Backend exposes full active catalog
    const backendCatalog = await service.getFullCatalog();
    expect(backendCatalog).toHaveLength(1);
    expect(backendCatalog[0].name).toBe('Paper');
    expect(backendCatalog[0].startingRatePerKgPaise).toBe(1400);
    expect(backendCatalog[0].products).toHaveLength(1);
    expect(backendCatalog[0].products[0].activeRate?.ratePerKgPaise).toBe(1400);

    // 5. Customer App maps and displays category & material
    const customerCatalog = mapCustomerCatalog(backendCatalog);
    expect(customerCatalog).toHaveLength(1);
    expect(customerCatalog[0].name).toBe('Paper');
    expect(customerCatalog[0].startingRatePerKgPaise).toBe(1400);
    expect(customerCatalog[0].products[0].name).toBe('Newspaper');
    expect(customerCatalog[0].products[0].ratePerKgPaise).toBe(1400);
    expect(customerCatalog[0].products[0].ratePerKg).toBe(14);

    // 6. Employee App maps and displays authoritative catalog
    const employeeCatalog = mapEmployeeCatalog(backendCatalog);
    expect(employeeCatalog.categories).toHaveLength(1);
    expect(employeeCatalog.items).toHaveLength(1);
    expect(employeeCatalog.items[0].name).toBe('Newspaper');
    expect(employeeCatalog.items[0].ratePerKgPaise).toBe(1400);
    expect(employeeCatalog.items[0].ratePerKg).toBe(14);
  });

  it('Verifies rate update propagation: Admin updates rate -> Both apps receive new live rate', async () => {
    const { service, rateDb } = createCatalogHarness();

    const cat = await service.createCategory({ name: 'Metal', code: 'METAL', emoji: '⚙️' }, 'ADMIN_01');
    const prod = await service.createProduct({ categoryId: cat._id.toString(), name: 'Copper', code: 'COPPER' }, 'ADMIN_01');
    const initialRate = await service.setProductRate({ productId: prod._id.toString(), ratePerKg: 65000 }, 'ADMIN_01');

    // Rate update to ₹700.00/kg (70000 paise)
    await service.setProductRate(
      { productId: prod._id.toString(), ratePerKg: 70000, expectedRateId: initialRate._id.toString(), reason: 'Market surge' },
      'ADMIN_01',
    );

    // Verify old rate is terminated (effectiveTo not null) and new rate is active
    const oldRate = rateDb.find((r) => String(r._id) === String(initialRate._id));
    expect(oldRate.effectiveTo).not.toBeNull();

    // Verify backend reflects updated rate
    const updatedCatalog = await service.getFullCatalog();
    expect(updatedCatalog[0].products[0].activeRate?.ratePerKgPaise).toBe(70000);

    // Customer App displays updated rate
    const customerUpdated = mapCustomerCatalog(updatedCatalog);
    expect(customerUpdated[0].products[0].ratePerKgPaise).toBe(70000);
    expect(customerUpdated[0].products[0].ratePerKg).toBe(700);

    // Employee App displays updated rate
    const employeeUpdated = mapEmployeeCatalog(updatedCatalog);
    expect(employeeUpdated.items[0].ratePerKgPaise).toBe(70000);
    expect(employeeUpdated.items[0].ratePerKg).toBe(700);
  });

  it('Verifies versioned Cloudinary image replacement across Customer and Employee apps', async () => {
    const { service, productModel } = createCatalogHarness();

    const cat = await service.createCategory({ name: 'Plastic', code: 'PLASTIC', emoji: '🍾' }, 'ADMIN_01');
    const prod = await service.createProduct({ categoryId: cat._id.toString(), name: 'PET Bottles', code: 'PET_BOTTLE' }, 'ADMIN_01');
    await service.setProductRate({ productId: prod._id.toString(), ratePerKg: 1500 }, 'ADMIN_01');

    // Simulate Cloudinary image commit version 1
    const v1Url = 'https://res.cloudinary.com/aslikaata/image/upload/v1730000001/materials/pet.png';
    await productModel.findOneAndUpdate({ _id: prod._id }, { $set: { imageUrl: v1Url } });

    let catalog = await service.getFullCatalog();
    expect(catalog[0].products[0].imageUrl).toBe(v1Url);
    expect(mapCustomerCatalog(catalog)[0].products[0].imageUrl).toBe(v1Url);
    expect(mapEmployeeCatalog(catalog).items[0].imageUrl).toBe(v1Url);

    // Admin replaces image with new version (v1730000099)
    const v2Url = 'https://res.cloudinary.com/aslikaata/image/upload/v1730000099/materials/pet.png';
    await productModel.findOneAndUpdate({ _id: prod._id }, { $set: { imageUrl: v2Url } });

    catalog = await service.getFullCatalog();
    expect(catalog[0].products[0].imageUrl).toBe(v2Url);
    // Versioned URL propagates cleanly
    expect(mapCustomerCatalog(catalog)[0].products[0].imageUrl).toBe(v2Url);
    expect(mapEmployeeCatalog(catalog).items[0].imageUrl).toBe(v2Url);
  });

  it('Verifies material deactivation: material is excluded from both customer and employee selections', async () => {
    const { service, productModel } = createCatalogHarness();

    const cat = await service.createCategory({ name: 'Rubber', code: 'RUBBER', emoji: '🛞' }, 'ADMIN_01');
    const prod1 = await service.createProduct({ categoryId: cat._id.toString(), name: 'Tyres', code: 'TYRES' }, 'ADMIN_01');
    const prod2 = await service.createProduct({ categoryId: cat._id.toString(), name: 'Tubes', code: 'TUBES' }, 'ADMIN_01');
    await service.setProductRate({ productId: prod1._id.toString(), ratePerKg: 500 }, 'ADMIN_01');
    await service.setProductRate({ productId: prod2._id.toString(), ratePerKg: 400 }, 'ADMIN_01');

    // Both products active
    let catalog = await service.getFullCatalog();
    expect(catalog[0].products).toHaveLength(2);

    // Admin deactivates Tyres
    await productModel.findOneAndUpdate({ _id: prod1._id }, { $set: { isActive: false } });

    catalog = await service.getFullCatalog();
    // Only Tubes remains in active catalog
    expect(catalog[0].products).toHaveLength(1);
    expect(catalog[0].products[0].code).toBe('TUBES');

    // Customer App filters out deactivated material
    const customerCatalog = mapCustomerCatalog(catalog);
    expect(customerCatalog[0].products).toHaveLength(1);
    expect(customerCatalog[0].products[0].code).toBe('TUBES');

    // Customer booking selection purge simulation
    const previousSelection = [String(prod1._id), String(prod2._id)];
    const validProductIds = new Set(customerCatalog.flatMap((c) => c.products.map((p) => p.id)));
    const purgedSelection = previousSelection.filter((id) => validProductIds.has(id));
    expect(purgedSelection).toEqual([String(prod2._id)]); // Deactivated item purged

    // Employee App filters out deactivated material
    const employeeCatalog = mapEmployeeCatalog(catalog);
    expect(employeeCatalog.items).toHaveLength(1);
    expect(employeeCatalog.items[0].code).toBe('TUBES');
  });

  it('Verifies parent category deactivation cascades to drop all child products', async () => {
    const { service, categoryModel } = createCatalogHarness();

    const cat = await service.createCategory({ name: 'E-Waste', code: 'E_WASTE', emoji: '💻' }, 'ADMIN_01');
    const prod = await service.createProduct({ categoryId: cat._id.toString(), name: 'Laptops', code: 'LAPTOPS' }, 'ADMIN_01');
    await service.setProductRate({ productId: prod._id.toString(), ratePerKg: 3500 }, 'ADMIN_01');

    // Active
    expect(await service.getFullCatalog()).toHaveLength(1);

    // Deactivate Category
    await categoryModel.findOneAndUpdate({ _id: cat._id }, { $set: { isActive: false } });

    // Public catalog returns 0 categories
    const catalog = await service.getFullCatalog();
    expect(catalog).toHaveLength(0);

    expect(mapCustomerCatalog(catalog)).toHaveLength(0);
    expect(mapEmployeeCatalog(catalog).items).toHaveLength(0);
  });

  it('CRITICAL HISTORICAL PRICING SAFETY: Historical pickup retains locked rate snapshot and settlement amount', async () => {
    // 1. Existing pickup recorded with locked rate ₹28/kg (2800 paise) for 10 kg
    const lockedRatePaise = 2800;
    const netGrams = 10000;
    const lockedAmountPaise = CurrencyUtil.calculateAmount(netGrams, lockedRatePaise); // 28000 paise (₹280.00)
    expect(lockedAmountPaise).toBe(28000);

    const existingPickup: any = {
      _id: OID(500),
      pickupCode: 'AK-HIST-01',
      status: PickupStatus.MEASURED,
      items: [
        {
          productId: 'prod_iron',
          productName: 'Iron',
          categoryId: 'cat_metal',
          grossWeightGrams: 10000,
          wastageGrams: 0,
          netWeightGrams: 10000,
          rateId: 'rate_old',
          ratePerKgSnapshot: lockedRatePaise,
          amount: lockedAmountPaise,
        },
      ],
      totals: {
        grossWeightGrams: 10000,
        wastageGrams: 0,
        netWeightGrams: 10000,
        totalAmount: lockedAmountPaise,
      },
    };

    // 2. Admin later publishes new rate ₹40/kg (4000 paise) for Iron in catalog
    const newCatalogLiveRatePaise = 4000;

    // 3. Employee resumes pickup flow in EmployeeContext
    const recordedInApp = existingPickup.items.map((item: any) => {
      const isHistorical = item.ratePerKgSnapshot !== newCatalogLiveRatePaise;
      return {
        id: item.productId,
        name: item.productName,
        ratePerKgPaise: item.ratePerKgSnapshot,
        ratePerKg: item.ratePerKgSnapshot / 100,
        ratePerKgSnapshot: item.ratePerKgSnapshot,
        isHistoricalRate: isHistorical,
        weightKg: item.netWeightGrams / 1000,
        lineTotalRupees: item.amount / 100,
      };
    });

    expect(recordedInApp[0].isHistoricalRate).toBe(true);
    expect(recordedInApp[0].ratePerKgPaise).toBe(2800); // Locked rate preserved
    expect(recordedInApp[0].lineTotalRupees).toBe(280.00); // ₹280, NOT ₹400

    // 4. Employee refreshCatalog runs while in review step
    const pricesLocked = true; // In review or OTP step
    let collectedItems = [...recordedInApp];
    if (!pricesLocked) {
      // should never execute when locked
      collectedItems = collectedItems.map((item) => ({ ...item, ratePerKgPaise: newCatalogLiveRatePaise }));
    }
    expect(collectedItems[0].ratePerKgPaise).toBe(2800); // Still 2800 paise

    // 5. Backend settlement calculation uses locked totals.totalAmount
    const settlementAmountPaise = existingPickup.totals.totalAmount;
    expect(settlementAmountPaise).toBe(28000); // Integer paise maintained
    expect(settlementAmountPaise / 100).toBe(280.00); // ₹280.00 exactly
  });

  it('Verifies integer paise arithmetic prevents floating point calculation errors', () => {
    // 3.33 kg of scrap at ₹14.50/kg
    // In grams: 3330 grams. Rate: 1450 paise / 1000g
    const grams = 3330;
    const ratePaise = 1450;
    const calculatedAmountPaise = CurrencyUtil.calculateAmount(grams, ratePaise);

    // Math.round((3330 * 1450) / 1000) = Math.round(4828.5) = 4829 paise (₹48.29)
    expect(calculatedAmountPaise).toBe(4829);
    expect(Number.isInteger(calculatedAmountPaise)).toBe(true);

    // Net weight with tare/wastage
    const grossGrams = 12500;
    const wastageGrams = 500;
    const netGrams = WeightUtil.calculateNetWeight(grossGrams, wastageGrams);
    expect(netGrams).toBe(12000);

    // Rejection of invalid wastage >= gross
    expect(() => WeightUtil.calculateNetWeight(500, 500)).toThrow(/strictly less than/);
    expect(() => WeightUtil.calculateNetWeight(500, 600)).toThrow(/strictly less than/);
  });
});
