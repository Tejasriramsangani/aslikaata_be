import 'reflect-metadata';
import { createConnection } from 'mongoose';
import { CatalogService, SYSTEM_USER_ID } from '../dist/modules/catalog/catalog.service.js';
import { TransactionRunner } from '../dist/common/database/transaction-runner.js';
import { ScrapCategory, ScrapCategorySchema } from '../dist/modules/catalog/schemas/scrap-category.schema.js';
import { ScrapProduct, ScrapProductSchema } from '../dist/modules/catalog/schemas/scrap-product.schema.js';
import { ScrapRate, ScrapRateSchema } from '../dist/modules/catalog/schemas/scrap-rate.schema.js';
import { TimeSlot, TimeSlotSchema } from '../dist/modules/catalog/schemas/time-slot.schema.js';
import { WeightRange, WeightRangeSchema } from '../dist/modules/catalog/schemas/weight-range.schema.js';
import { AuditLog, AuditLogSchema } from '../dist/common/audit/audit-log.schema.js';
import { FINAL_SCRAP_CATALOG, planFinalCatalogReplacement } from '../dist/modules/catalog/final-scrap-catalog.js';

const expectedDatabase = 'aslikaata_staging';
const apply = process.argv.includes('--apply');
if (process.env.NODE_ENV !== 'development') throw new Error('Requires NODE_ENV=development.');
const uri = process.env.MONGODB_URI;
if (!uri) throw new Error('MONGODB_URI is missing.');
const configuredDatabase = new URL(uri).pathname.replace(/^\//, '');
if (configuredDatabase !== expectedDatabase) throw new Error('Configured database is not aslikaata_staging.');

const connection = await createConnection(uri, {
  serverSelectionTimeoutMS: 10000,
  autoIndex: false,
  autoCreate: false,
}).asPromise();
try {
  if (connection.name !== expectedDatabase) throw new Error('Connected database is not aslikaata_staging.');
  const categoryModel = connection.model(ScrapCategory.name, ScrapCategorySchema);
  const productModel = connection.model(ScrapProduct.name, ScrapProductSchema);
  const categories = await categoryModel.find({}).lean();
  const products = await productModel.find({}).lean();
  const plan = planFinalCatalogReplacement(categories, products);
  if (plan.conflicts.length) throw new Error(`Catalog conflicts: ${plan.conflicts.join('; ')}`);

  // The public catalog must describe the same active records as this connection.
  const response = await fetch('http://localhost:4000/api/v1/catalog');
  if (!response.ok) throw new Error('Existing localhost backend catalog is unavailable.');
  const publicCatalog = (await response.json()).data;
  if (!Array.isArray(publicCatalog)) throw new Error('Unexpected localhost catalog response.');
  const activeCategories = categories.filter((row) => row.isActive !== false && row.archivedAt == null);
  const activeProducts = products.filter((row) => row.isActive !== false && row.archivedAt == null &&
    activeCategories.some((category) => String(category._id) === String(row.categoryId)));
  const publicIds = publicCatalog.flatMap((category) => [category.id, ...category.products.map((product) => product.id)]).sort();
  const connectedIds = [...activeCategories.map((row) => String(row._id)), ...activeProducts.map((row) => String(row._id))].sort();
  if (JSON.stringify(publicIds) !== JSON.stringify(connectedIds)) {
    throw new Error('Local backend and configured database catalogs differ; no changes applied.');
  }

  console.log(JSON.stringify({
    database: connection.name,
    mode: apply ? 'apply' : 'read-only',
    before: { categories: activeCategories.length, products: activeProducts.length },
    preserved: {
      archivedCategories: categories.filter((row) => row.archivedAt != null).length,
      archivedProducts: products.filter((row) => row.archivedAt != null).length,
      rateDocuments: await connection.model(ScrapRate.name, ScrapRateSchema).countDocuments(),
      catalogReplacementAudits: await connection.model(AuditLog.name, AuditLogSchema)
        .countDocuments({ action: 'SCRAP_CATALOG_REPLACED', resourceId: 'final-scrap-catalog-v1' }),
    },
    target: { categories: FINAL_SCRAP_CATALOG.length, products: plan.productRows.length },
    create: { categories: plan.categoryRows.filter((row) => !row.existing).length,
      products: plan.productRows.filter((row) => !row.existing).length },
    archive: { categories: plan.categoriesToArchive.filter((row) => row.isActive !== false && row.archivedAt == null).length,
      products: plan.productsToArchive.filter((row) => row.isActive !== false && row.archivedAt == null).length },
  }));
  if (!apply) process.exitCode = 0;
  else {
    const service = new CatalogService(
      categoryModel,
      productModel,
      connection.model(ScrapRate.name, ScrapRateSchema),
      connection.model(TimeSlot.name, TimeSlotSchema),
      connection.model(WeightRange.name, WeightRangeSchema),
      null,
      new TransactionRunner(connection),
      connection.model(AuditLog.name, AuditLogSchema),
    );
    const outcome = await service.ensureDefaultCatalog(SYSTEM_USER_ID);
    const finalCategories = await categoryModel.find({ isActive: true, archivedAt: null }).sort({ displayOrder: 1 }).lean();
    const finalProducts = await productModel.find({ isActive: true, archivedAt: null }).lean();
    const expectedCodes = new Set(FINAL_SCRAP_CATALOG.flatMap((category) => category.products.map((product) => product.code)));
    const finalCodes = new Set(finalProducts.map((product) => product.code));
    if (finalCategories.length !== 5 || finalProducts.length !== 43 || finalCodes.size !== 43 ||
      [...expectedCodes].some((code) => !finalCodes.has(code))) {
      throw new Error('Post-apply catalog verification failed.');
    }
    console.log(JSON.stringify({ outcome, after: { categories: finalCategories.length, products: finalProducts.length } }));
  }
} finally {
  await connection.close();
}
