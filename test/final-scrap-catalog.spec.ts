import { describe, expect, it } from 'vitest';
import { FINAL_SCRAP_CATALOG, planFinalCatalogReplacement } from '../src/modules/catalog/final-scrap-catalog.js';
import { CatalogService } from '../src/modules/catalog/catalog.service.js';

describe('final scrap catalog replacement', () => {
  it('defines exactly five requested categories and 43 ordered products', () => {
    expect(FINAL_SCRAP_CATALOG.map((category) => category.name)).toEqual([
      'Normal Recyclables', 'Large Appliances', 'Small Appliances', 'IT & E-Waste', 'Vehicle Scrap',
    ]);
    expect(FINAL_SCRAP_CATALOG.map((category) => category.products.length)).toEqual([13, 12, 9, 6, 3]);
    expect(FINAL_SCRAP_CATALOG.map((category) => category.products.map((product) => product.name))).toEqual([
      ['Clothes', 'Newspaper', 'Office Paper (A3/A4)', 'Books', 'Cardboard', 'Plastic', 'Glass', 'Iron', 'Steel', 'Aluminium Can', 'Aluminium', 'Brass', 'Copper'],
      ['Window / Split AC (2 Ton)', 'Window AC / Split AC (1.5 Ton)', 'Inverter Window AC / Split AC (1.5 Ton)', 'Window / Split AC Indoor + Outdoor (1 Ton)', 'Inverter Window AC / Split AC (1 Ton)', 'Side-by-Side Refrigerator', 'Double-Door Refrigerator', 'Single-Door Refrigerator', 'Fully Automatic Washing Machine (Front Load)', 'Fully Automatic Washing Machine (Top Load)', 'Semi-Automatic Washing Machine (Double Drum)', 'Microwave Oven'],
      ['Light Metal Appliances (DVD / CD / VCR / Blu-ray Player)', 'Medium Metal Appliances (Motor / Ceiling Fan)', 'Iron Cooler with Motor', 'Plastic Appliances (Plastic Cooler / Vacuum Cleaner)', 'Geyser', 'Heavy Metal Appliances (Stabilizer / Inverter)', 'UPS', 'Treadmill', 'Battery (Used with Inverters)'],
      ['Laptop', 'Computer CPU', 'Printer / Scanner / Fax Machine / LCD TV / LED TV', 'CRT Monitor', 'CRT TV', 'Tablet'],
      ['Scooty / Scooter', 'Bike / Motorcycle', 'Car'],
    ]);
    expect(FINAL_SCRAP_CATALOG.flatMap((category) => category.products)).toHaveLength(43);
    expect(new Set(FINAL_SCRAP_CATALOG.flatMap((category) => category.products.map((product) => product.code))).size).toBe(43);
    expect(FINAL_SCRAP_CATALOG.flatMap((category) => category.products).every((product) => !('ratePaise' in product))).toBe(true);
  });

  it('reuses matching product IDs and plans old records for archival without deletion', () => {
    const categories = [
      { _id: 'legacy-paper-category', code: 'PAPER' },
      { _id: 'normal-category', code: 'NORMAL_RECYCLABLES' },
    ];
    const products = [
      { _id: 'newspaper-id', code: 'NEWSPAPER', categoryId: 'legacy-paper-category', imageUrl: 'existing.png' },
      { _id: 'historic-id', code: 'MAGAZINES', categoryId: 'legacy-paper-category' },
    ];
    const plan = planFinalCatalogReplacement(categories, products);
    const newspaper = plan.productRows.find((row) => row.wanted.code === 'NEWSPAPER');

    expect(plan.conflicts).toEqual([]);
    expect(newspaper).toMatchObject({ preserveId: 'newspaper-id', reassignCategory: true });
    expect(plan.productsToArchive.map((product) => product._id)).toContain('historic-id');
    expect(plan.categoriesToArchive.map((category) => category._id)).toContain('legacy-paper-category');
    expect(products[0].imageUrl).toBe('existing.png');
  });

  it('fails closed on duplicate existing category or product codes', () => {
    const plan = planFinalCatalogReplacement(
      [{ _id: 'category-1', code: 'PAPER' }, { _id: 'category-2', code: 'paper' }],
      [{ _id: 'product-1', code: 'COPPER', categoryId: 'category-1' }, { _id: 'product-2', code: 'copper', categoryId: 'category-1' }],
    );
    expect(plan.conflicts).toEqual(['Duplicate category code PAPER', 'Duplicate product code COPPER']);
  });

  it('reconciles transactionally, preserves matched IDs, archives obsolete rows, and is idempotent', async () => {
    const categories: Array<Record<string, any>> = [
      { _id: 'legacy-paper', code: 'PAPER', name: 'Paper', displayOrder: 1, emoji: '', isActive: true, archivedAt: null },
    ];
    const products: Array<Record<string, any>> = [
      { _id: 'keep-newspaper', code: 'NEWSPAPER', name: 'Newspaper', categoryId: 'legacy-paper', displayOrder: 1, isActive: true, archivedAt: null, imageUrl: 'existing-image.png' },
      { _id: 'old-magazines', code: 'MAGAZINES', name: 'Magazines & Books', categoryId: 'legacy-paper', displayOrder: 1, isActive: true, archivedAt: null },
    ];
    const query = (rows: unknown[]) => ({ session: () => ({ lean: async () => rows }) });
    let nextId = 0;
    const categoriesModel = {
      db: { name: 'aslikaata_staging' },
      find: () => query(categories),
      create: async (rows: Array<Record<string, unknown>>) => {
        const created = rows.map((row) => ({ ...row, _id: `new-category-${++nextId}` }));
        categories.push(...created);
        return created;
      },
      updateOne: async (filter: { _id: string }, update: { $set: Record<string, unknown> }) => {
        Object.assign(categories.find((row) => row._id === filter._id), update.$set);
      },
      updateMany: async (filter: { _id: { $in: string[] } }, update: { $set: Record<string, unknown> }) => {
        categories.filter((row) => filter._id.$in.includes(row._id)).forEach((row) => Object.assign(row, update.$set));
      },
    };
    const productsModel = {
      find: () => query(products),
      create: async (rows: Array<Record<string, unknown>>) => {
        const created = rows.map((row) => ({ ...row, _id: `new-product-${++nextId}` }));
        products.push(...created);
        return created;
      },
      updateOne: async (filter: { _id: string }, update: { $set: Record<string, unknown> }) => {
        Object.assign(products.find((row) => row._id === filter._id), update.$set);
      },
      updateMany: async (filter: { _id: { $in: string[] } }, update: { $set: Record<string, unknown> }) => {
        products.filter((row) => filter._id.$in.includes(row._id)).forEach((row) => Object.assign(row, update.$set));
      },
    };
    const service = Object.create(CatalogService.prototype) as CatalogService;
    Object.defineProperties(service, {
      categoryModel: { value: categoriesModel },
      productModel: { value: productsModel },
      transactionRunner: { value: { runInTransaction: (work: (session: object) => unknown) => work({}) } },
      ensureWeightRangesAndSlots: { value: async () => undefined },
    });

    const first = await service.ensureDefaultCatalog('000000000000000000000001');
    expect(first).toContain('5 categories, 43 active products');
    expect(categories.filter((row) => row.isActive && row.archivedAt == null)).toHaveLength(5);
    expect(products.filter((row) => row.isActive && row.archivedAt == null)).toHaveLength(43);
    expect(products.find((row) => row._id === 'keep-newspaper')).toMatchObject({ categoryId: expect.not.stringContaining('legacy'), imageUrl: 'existing-image.png' });
    expect(products.find((row) => row._id === 'old-magazines')).toMatchObject({ isActive: false, archivedAt: expect.any(Date) });
    const countAfterFirst = products.length;

    const second = await service.ensureDefaultCatalog('000000000000000000000001');
    expect(second).toContain('already reconciled');
    expect(products).toHaveLength(countAfterFirst);
  });

  it('refuses to run against a production-named database before starting a transaction', async () => {
    const runInTransaction = async () => { throw new Error('Must not start a transaction'); };
    const service = Object.create(CatalogService.prototype) as CatalogService;
    Object.defineProperties(service, {
      categoryModel: { value: { db: { name: 'aslikaata_production' } } },
      transactionRunner: { value: { runInTransaction } },
    });
    await expect(service.ensureDefaultCatalog('000000000000000000000001')).rejects.toThrow(/non-production/i);
  });
});
