import { MongoClient } from 'mongodb';

if (!process.argv.includes('--dry-run') || process.argv.includes('--apply')) {
  throw new Error('This catalogue inspection is read-only. Invoke with --dry-run only.');
}

const uri = process.env.PROD20_MIGRATION_URI;
if (!uri) throw new Error('Set PROD20_MIGRATION_URI to an explicitly isolated local development or integration database.');
const parsed = new URL(uri);
const databaseName = parsed.pathname.replace(/^\//, '').split('/')[0];
if (!['localhost', '127.0.0.1', '::1'].includes(parsed.hostname) || !/(dev|development|test|qa|e2e|integration)/i.test(databaseName) || /(prod|production|live)/i.test(databaseName)) {
  throw new Error('Refusing to inspect a remote, unnamed, or production database. Use an isolated loopback database name.');
}

const client = new MongoClient(uri, { serverSelectionTimeoutMS: 5000 });
try {
  await client.connect();
  const db = client.db(databaseName);
  const products = await db.collection('scrapproducts').find({ isActive: true, archivedAt: null }, {
    projection: { name: 1, code: 1, pricingModel: 1, categoryId: 1 },
  }).toArray();
  const pieceProducts = products.filter((product) => ['FIXED_PER_PIECE', 'RANGE_PER_PIECE'].includes(product.pricingModel));
  const ids = pieceProducts.map((product) => product._id);
  const rates = ids.length ? await db.collection('scraprates').find({ productId: { $in: ids }, effectiveTo: null, isSyntheticTestRate: { $ne: true } }).toArray() : [];
  const rateByProductId = new Map(rates.map((rate) => [String(rate.productId), rate]));
  const types = await db.collection('scraptypes').find({ isActive: true, archivedAt: null }, {
    projection: { mappedProductIds: 1, mappedCategoryIds: 1 },
  }).toArray();
  const mappedIds = new Set(types.flatMap((type) => (type.mappedProductIds || []).map(String)));
  const mappedCategoryIds = new Set(types.flatMap((type) => (type.mappedCategoryIds || []).map(String)));
  for (const product of products) {
    if (mappedCategoryIds.has(String(product.categoryId))) mappedIds.add(String(product._id));
  }

  const rows = pieceProducts.map((product) => {
    const rate = rateByProductId.get(String(product._id));
    const hasValidPublishedRate = rate && (rate.pricingModel === 'FIXED_PER_PIECE'
      ? Number.isSafeInteger(rate.ratePerPiece) && rate.ratePerPiece > 0
      : rate.pricingModel === 'RANGE_PER_PIECE' && Number.isSafeInteger(rate.minimumPerPiece) && Number.isSafeInteger(rate.maximumPerPiece)
        && rate.minimumPerPiece > 0 && rate.maximumPerPiece >= rate.minimumPerPiece);
    return {
      productId: String(product._id),
      code: product.code || null,
      pricingModel: product.pricingModel,
      publishedRateReady: Boolean(hasValidPublishedRate),
      scrapTypeMapped: mappedIds.has(String(product._id)),
      collectionEligibility: hasValidPublishedRate && mappedIds.has(String(product._id)) ? 'ELIGIBLE' : 'REVIEW_REQUIRED',
    };
  });

  console.log(JSON.stringify({
    mode: 'DRY_RUN_READ_ONLY',
    database: databaseName,
    activeProducts: products.length,
    activePieceProducts: pieceProducts.length,
    eligibleForPieceCollection: rows.filter((row) => row.collectionEligibility === 'ELIGIBLE').length,
    reviewRequired: rows.filter((row) => row.collectionEligibility !== 'ELIGIBLE').length,
    products: rows,
    note: 'No catalogue record has an operational activation flag; eligibility is derived from product pricing model, published rate, active state, and mappings. No write migration is required.',
  }, null, 2));
} finally {
  await client.close();
}
