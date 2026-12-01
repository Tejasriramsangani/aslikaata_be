import crypto from 'node:crypto';
import dotenv from 'dotenv';
import mongoose from 'mongoose';
import { pathToFileURL } from 'node:url';

const EXPECTED_DATABASE = 'aslikaata_staging';

export function assertSafeTarget({ nodeEnv, uri, appEnv = '', deploymentEnv = '' }) {
  if (nodeEnv !== 'development') throw new Error('Synthetic rate seeding requires NODE_ENV=development.');
  if (/prod|production|live/i.test(`${appEnv} ${deploymentEnv}`)) throw new Error('Refusing to seed: deployment configuration indicates production/live.');
  if (typeof uri !== 'string' || !uri.trim()) throw new Error('MONGODB_URI is missing; its value will not be printed.');
  let parsed;
  try { parsed = new URL(uri); } catch { throw new Error('MONGODB_URI is invalid; its value will not be printed.'); }
  const database = decodeURIComponent(parsed.pathname.replace(/^\//, '').split('/')[0] || '');
  if (database !== EXPECTED_DATABASE) throw new Error(`Refusing to seed: database must be ${EXPECTED_DATABASE}.`);
  if (/prod|production|live/i.test(parsed.hostname)) throw new Error('Refusing to seed: database host indicates production/live.');
  const localHost = ['localhost', '127.0.0.1', '::1'].includes(parsed.hostname);
  if (!localHost && !/staging|stage|dev|test/i.test(parsed.hostname)) {
    throw new Error('Refusing to seed: remote database host is not explicitly identified as non-production.');
  }
  return database;
}

export function integerPaise(name, category) {
  const text = `${name} ${category}`.toLowerCase();
  if (/copper/.test(text)) return [350, 750];
  if (/brass/.test(text)) return [220, 480];
  if (/alumin/.test(text)) return [60, 145];
  if (/iron|steel/.test(text)) return [20, 55];
  if (/glass/.test(text)) return [1, 6];
  if (/cardboard|carton/.test(text)) return [5, 16];
  if (/paper|newspaper|book/.test(text)) return [8, 28];
  if (/plastic|pet/.test(text)) return [8, 32];
  if (/cloth|textile/.test(text)) return [5, 24];
  if (/battery|e-waste|electronic|computer|laptop/.test(text)) return [18, 160];
  if (/appliance|refrigerator|washing|cooler|heater|fan/.test(text)) return [10, 55];
  if (/vehicle|scooter|motorcycle|car/.test(text)) return [18, 60];
  return [8, 45];
}

function pieceRupeeRange(name, category) {
  const text = `${name} ${category}`.toLowerCase();
  if (/vehicle|scooter|motorcycle|car/.test(text)) return [500, 15_000];
  if (/air conditioner|refrigerator|washing machine|large appliance/.test(text)) return [100, 5_000];
  if (/laptop|computer|desktop|monitor|printer|tablet|television|crt/.test(text)) return [100, 5_000];
  if (/battery/.test(text)) return [50, 1_500];
  if (/appliance|cooler|heater|fan|microwave|ups/.test(text)) return [50, 1_500];
  if (/brass|copper/.test(text)) return [10, 500];
  if (/alumin|steel|iron/.test(text)) return [10, 350];
  return [10, 500];
}

export function testPrice(product, category) {
  const pricingModel = product.pricingModel || 'FIXED_PER_KG';
  const [min, max] = integerPaise(product.name, category.name);
  if (pricingModel === 'FIXED_PER_PIECE') {
    const [pieceMin, pieceMax] = pieceRupeeRange(product.name, category.name);
    const rupees = crypto.randomInt(pieceMin, pieceMax + 1);
    return { pricingModel, measurementUnit: 'PIECE', ratePerKg: null, ratePerPiece: rupees * 100, minimumPerPiece: null, maximumPerPiece: null };
  }
  if (pricingModel === 'RANGE_PER_PIECE') {
    const [pieceMin, pieceMax] = pieceRupeeRange(product.name, category.name);
    const lowRupees = crypto.randomInt(pieceMin, pieceMax + 1);
    const maxRupees = Math.min(pieceMax, lowRupees + crypto.randomInt(10, Math.max(11, Math.floor((pieceMax - pieceMin) / 4) + 1)));
    return { pricingModel, measurementUnit: 'PIECE', ratePerKg: null, ratePerPiece: null, minimumPerPiece: lowRupees * 100, maximumPerPiece: Math.max(lowRupees, maxRupees) * 100 };
  }
  const rupees = crypto.randomInt(min, max + 1);
  return { pricingModel: 'FIXED_PER_KG', measurementUnit: 'KG', ratePerKg: rupees * 100, ratePerPiece: null, minimumPerPiece: null, maximumPerPiece: null };
}

export function buildMissingRatePlan(categories, products, rates) {
  const categoriesById = new Map(categories.map((category) => [String(category._id), category]));
  const activeProductIds = new Set(rates.filter((rate) => rate.effectiveTo == null).map((rate) => String(rate.productId)));
  return products.flatMap((product) => {
    const category = categoriesById.get(String(product.categoryId));
    if (!category || category.isActive === false || category.archivedAt || product.isActive === false || product.archivedAt || activeProductIds.has(String(product._id))) return [];
    return [{ product, category }];
  });
}

async function main() {
  dotenv.config();
  const apply = process.argv.includes('--apply');
  const dryRun = process.argv.includes('--dry-run');
  if (apply === dryRun) throw new Error('Choose exactly one mode: --dry-run or --apply.');
  const databaseName = assertSafeTarget({
    nodeEnv: process.env.NODE_ENV,
    uri: process.env.MONGODB_URI,
    appEnv: process.env.APP_ENV,
    deploymentEnv: process.env.DEPLOYMENT_ENV,
  });

  const connection = await mongoose.createConnection(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 12000 }).asPromise();
  try {
    if (connection.name !== databaseName || connection.name !== EXPECTED_DATABASE) throw new Error('Connected database identity mismatch; no rates were written.');
    const categoryCollection = connection.collection('scrapcategories');
    const productCollection = connection.collection('scrapproducts');
    const rateCollection = connection.collection('scraprates');
    const [categories, products, rates] = await Promise.all([
      categoryCollection.find({}).toArray(), productCollection.find({}).toArray(), rateCollection.find({}).toArray(),
    ]);
    const plan = buildMissingRatePlan(categories, products, rates);
    const preview = plan.map(({ product, category }) => ({
      category: category.name,
      product: product.name,
      unit: product.pricingModel === 'FIXED_PER_PIECE' || product.pricingModel === 'RANGE_PER_PIECE' ? 'piece' : 'kg',
    }));
    console.log(JSON.stringify({ mode: apply ? 'apply' : 'dry-run', database: connection.name, activeCategories: categories.filter((item) => item.isActive !== false && !item.archivedAt).length, activeProducts: products.filter((item) => item.isActive !== false && !item.archivedAt).length, existingActiveRates: rates.filter((item) => item.effectiveTo == null).length, missingActiveProductRates: plan.length, plannedProducts: preview }, null, 2));
    if (!apply) return;

    const createdAt = new Date();
    let inserted = 0;
    let raced = 0;
    for (const { product, category } of plan) {
      const productId = product._id;
      const current = await rateCollection.findOne({ productId, effectiveTo: null });
      if (current) { raced += 1; continue; }
      const rate = {
        productId,
        categoryIdSnapshot: category._id,
        ...testPrice(product, category),
        isSyntheticTestRate: true,
        changeReason: 'Synthetic staging display rate; excluded from all operational valuation.',
        publishingSource: 'SYNTHETIC_TEST',
        actorRoleSnapshot: 'TEST_DATA',
        createdById: null,
        effectiveFrom: createdAt,
        effectiveTo: null,
        marketBenchmarkRate: null,
        marginDelta: null,
        marginType: null,
        createdAt,
        updatedAt: createdAt,
        __v: 0,
      };
      try {
        await rateCollection.insertOne(rate);
        inserted += 1;
      } catch (error) {
        if (error?.code === 11000) raced += 1;
        else throw error;
      }
    }
    console.log(JSON.stringify({ result: 'complete', inserted, skippedConcurrentUpdates: raced, database: connection.name }, null, 2));
  } finally {
    await connection.close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(`Synthetic rate seed failed: ${error.message}`);
    process.exitCode = 1;
  });
}
