import 'reflect-metadata';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { createConnection } from 'mongoose';
import { CatalogService, SYSTEM_USER_ID } from '../dist/modules/catalog/catalog.service.js';
import { TransactionRunner } from '../dist/common/database/transaction-runner.js';
import { ScrapCategory, ScrapCategorySchema } from '../dist/modules/catalog/schemas/scrap-category.schema.js';
import { ScrapProduct, ScrapProductSchema } from '../dist/modules/catalog/schemas/scrap-product.schema.js';
import { ScrapRate, ScrapRateSchema } from '../dist/modules/catalog/schemas/scrap-rate.schema.js';
import { TimeSlot, TimeSlotSchema } from '../dist/modules/catalog/schemas/time-slot.schema.js';
import { WeightRange, WeightRangeSchema } from '../dist/modules/catalog/schemas/weight-range.schema.js';
import { AuditLog, AuditLogSchema } from '../dist/common/audit/audit-log.schema.js';
import { FINAL_SCRAP_CATALOG } from '../dist/modules/catalog/final-scrap-catalog.js';

// Only the user's supplied files are eligible. A filename is selected for one matching
// catalogue item; extra variants are deliberately not assigned to unrelated products.
const root = 'C:\\Users\\Dell\\Downloads\\Scrap_Category_Images';
const image = (folder, name) => path.join(root, folder, `${name}.webp`);
const assets = [
  ['NORMAL_RECYCLABLES', 'CATEGORY', image('Normal Recyclables', 'Folded Newspaper with Colourful Landscape')],
  ['LARGE_APPLIANCES', 'CATEGORY', image('Small Appliances', 'Graphite Double-Door Refrigerator')],
  ['SMALL_APPLIANCES', 'CATEGORY', image('Small Appliances', 'Teal-Topped Electric Water Heater')],
  ['IT_E_WASTE', 'CATEGORY', image('IT & E-Waste', 'Graphite Laptop Vector Illustration')],
  ['VEHICLE_SCRAP', 'CATEGORY', image('Vehicles', 'Blue Compact Hatchback Illustration')],
  ['CLOTHES', 'MATERIAL', image('Normal Recyclables', 'Teal T-Shirt with Stitching')],
  ['NEWSPAPER', 'MATERIAL', image('Normal Recyclables', 'Folded Newspaper with Colourful Landscape')],
  ['WHITE_PAPER', 'MATERIAL', image('Normal Recyclables', 'Clean Curled Paper Document Icon')],
  ['BOOKS', 'MATERIAL', image('Normal Recyclables', 'Vintage Terracotta Hardcover Book')],
  ['CARDBOARD', 'MATERIAL', image('Normal Recyclables', 'Open Corrugated Cardboard Box')],
  ['PLASTIC', 'MATERIAL', image('Normal Recyclables', 'Crushed Blue Water Bottle')],
  ['GLASS', 'MATERIAL', image('Normal Recyclables', 'Glossy Green Glass Bottle')],
  ['STEEL', 'MATERIAL', image('Normal Recyclables', 'Isometric Steel I-Beam Illustration')],
  ['ALUMINIUM_CAN', 'MATERIAL', image('Normal Recyclables', 'Crushed Silver Soda Can')],
  ['ALUMINIUM', 'MATERIAL', image('Normal Recyclables', 'Shiny Aluminium Pressure Cooker Illustration')],
  ['BRASS', 'MATERIAL', image('Normal Recyclables', 'Polished Brass Tap Illustration')],
  ['AC_2_TON', 'MATERIAL', image('Small Appliances', 'Beige Window Air Conditioner Vector')],
  ['AC_1_5_TON', 'MATERIAL', image('Small Appliances', 'Cream Wall-Mounted Air Conditioner')],
  ['INVERTER_AC_1_5_TON', 'MATERIAL', image('Small Appliances', 'Modern Teal Accent Wall Air Conditioner')],
  ['AC_INDOOR_OUTDOOR_1_TON', 'MATERIAL', image('Small Appliances', 'Cream Outdoor AC Condenser Unit')],
  ['INVERTER_AC_1_TON', 'MATERIAL', image('Small Appliances', 'Sleek White Split Air Conditioner')],
  ['SIDE_BY_SIDE_REFRIGERATOR', 'MATERIAL', image('Small Appliances', 'Graphite Double-Door Refrigerator')],
  ['DOUBLE_DOOR_REFRIGERATOR', 'MATERIAL', image('Small Appliances', 'Sleek Blue Two-Door Refrigerator')],
  ['SINGLE_DOOR_REFRIGERATOR', 'MATERIAL', image('Small Appliances', 'Glossy Retro Maroon Refrigerator')],
  ['WASHING_MACHINE_FRONT_LOAD', 'MATERIAL', image('Small Appliances', 'Modern Front-Loading Washing Machine')],
  ['WASHING_MACHINE_SEMI_AUTOMATIC', 'MATERIAL', image('Small Appliances', 'Retro Twin-Tub Washing Machine')],
  ['MICROWAVE_OVEN', 'MATERIAL', image('Small Appliances', 'Silver Microwave Oven Illustration')],
  ['LIGHT_METAL_APPLIANCES', 'MATERIAL', image('Small Appliances', 'Silver DVD Player Media Console')],
  ['MEDIUM_METAL_APPLIANCES', 'MATERIAL', image('Small Appliances', 'Matte Brown Three-Blade Ceiling Fan')],
  ['PLASTIC_APPLIANCES', 'MATERIAL', image('Small Appliances', 'Compact Teal Air Cooler Illustration')],
  ['GEYSER', 'MATERIAL', image('Small Appliances', 'Teal-Topped Electric Water Heater')],
  ['UPS', 'MATERIAL', image('Small Appliances', 'Charcoal Desktop UPS with Green LED')],
  ['TREADMILL', 'MATERIAL', image('Small Appliances', 'Modern Teal Treadmill Illustration')],
  ['BATTERY', 'MATERIAL', image('Small Appliances', 'Detailed Red-Top Car Battery Illustration')],
  ['LAPTOP', 'MATERIAL', image('IT & E-Waste', 'Graphite Laptop Vector Illustration')],
  ['COMPUTER_CPU', 'MATERIAL', image('IT & E-Waste', 'Charcoal Desktop PC Tower Illustration')],
  ['PRINTER_SCANNER_FAX_LCD_LED_TV', 'MATERIAL', image('IT & E-Waste', 'Modern Multifunction Printer Illustration')],
  ['CRT_MONITOR', 'MATERIAL', image('IT & E-Waste', 'Vintage CRT Monitor Illustration')],
  ['CRT_TV', 'MATERIAL', image('IT & E-Waste', 'Retro CRT Television Vector')],
  ['TABLET', 'MATERIAL', image('IT & E-Waste', 'Sleek Silver Tablet with Glossy Screen')],
  ['SCOOTY_SCOOTER', 'MATERIAL', image('Vehicles', 'Cherry-Red Scooter Illustration')],
  ['BIKE_MOTORCYCLE', 'MATERIAL', image('Vehicles', 'Red Commuter Motorcycle Illustration')],
  ['CAR', 'MATERIAL', image('Vehicles', 'Blue Compact Hatchback Illustration')],
];

const apply = process.argv.includes('--apply');
const verify = process.argv.includes('--verify');
if (process.env.NODE_ENV !== 'development') throw new Error('Requires NODE_ENV=development.');
const uri = process.env.MONGODB_URI;
if (!uri || new URL(uri).pathname.replace(/^\//, '') !== 'aslikaata_staging') {
  throw new Error('Configured MongoDB database must be aslikaata_staging.');
}
process.env.SKIP_STARTUP_SEEDING = 'true';
process.env.ENABLE_DEFAULT_CATALOG_SEEDING = 'false';
const connection = await createConnection(uri, { serverSelectionTimeoutMS: 10000, autoIndex: false, autoCreate: false }).asPromise();
try {
  if (connection.name !== 'aslikaata_staging') throw new Error('Connected database identity mismatch.');
  const categoryModel = connection.model(ScrapCategory.name, ScrapCategorySchema);
  const productModel = connection.model(ScrapProduct.name, ScrapProductSchema);
  const categories = await categoryModel.find({ isActive: true, archivedAt: null }).lean();
  const products = await productModel.find({ isActive: true, archivedAt: null }).lean();
  const expectedCategories = new Set(FINAL_SCRAP_CATALOG.map((item) => item.code));
  const expectedProducts = new Set(FINAL_SCRAP_CATALOG.flatMap((category) => category.products.map((item) => item.code)));
  const unexpectedCategories = categories.filter((item) => !expectedCategories.has(item.code)).map((item) => item.code);
  const unexpectedProducts = products.filter((item) => !expectedProducts.has(item.code)).map((item) => item.code);
  if (categories.length !== 5 || products.length !== 43 || unexpectedCategories.length || unexpectedProducts.length) {
    throw new Error(`Active staging catalogue differs from the finalized set: ${JSON.stringify({
      categoryCount: categories.length, productCount: products.length, unexpectedCategories, unexpectedProducts,
      missingCategories: [...expectedCategories].filter((code) => !categories.some((item) => item.code === code)),
      missingProducts: [...expectedProducts].filter((code) => !products.some((item) => item.code === code)),
    })}`);
  }
  const response = await fetch('http://localhost:4000/api/v1/catalog', { signal: AbortSignal.timeout(10000) });
  if (!response.ok) throw new Error('Existing localhost backend catalog is unavailable.');
  const publicCatalog = (await response.json()).data;
  const publicIds = publicCatalog.flatMap((category) => [category.id, ...category.products.map((product) => product.id)]).sort();
  const connectedIds = [...categories.map((item) => String(item._id)), ...products.map((item) => String(item._id))].sort();
  if (JSON.stringify(publicIds) !== JSON.stringify(connectedIds)) throw new Error('Local backend and connected staging catalogue differ.');
  const keys = new Set();
  const plan = [];
  for (const [code, targetType, file] of assets) {
    const key = `${targetType}:${code}`;
    if (keys.has(key)) throw new Error(`Duplicate mapping ${key}`);
    keys.add(key);
    const record = (targetType === 'CATEGORY' ? categories : products).find((item) => item.code === code);
    if (!record) throw new Error(`Missing active target ${key}`);
    const info = await stat(file);
    if (info.size < 1 || info.size > 5 * 1024 * 1024) throw new Error(`Image size out of bounds: ${file}`);
    const header = (await readFile(file)).subarray(0, 12);
    const isWebp = header.toString('ascii', 0, 4) === 'RIFF' && header.toString('ascii', 8, 12) === 'WEBP';
    const isPng = header.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
    if (!isWebp && !isPng) throw new Error(`Unsupported image content: ${file}`);
    plan.push({ code, targetType, file, record, actualFormat: isPng ? 'png' : 'webp' });
  }
  const service = new CatalogService(categoryModel, productModel,
    connection.model(ScrapRate.name, ScrapRateSchema),
    connection.model(TimeSlot.name, TimeSlotSchema),
    connection.model(WeightRange.name, WeightRangeSchema), null,
    new TransactionRunner(connection), connection.model(AuditLog.name, AuditLogSchema));
  if (!service.getCatalogImageConfig().enabled) throw new Error('Existing Cloudinary catalogue storage is not configured.');
  const unmapped = products.filter((item) => !keys.has(`MATERIAL:${item.code}`)).map((item) => item.code);
  console.log(JSON.stringify({ mode: apply ? 'apply' : 'read-only', database: connection.name,
    categories: categories.length, products: products.length, mappedCategories: 5,
    mappedProducts: plan.length - 5, unmappedProducts: unmapped,
    actualFileFormats: [...new Set(plan.map((item) => item.actualFormat))],
    alreadyHasImage: plan.filter(({ targetType, record }) => Boolean(targetType === 'CATEGORY' ? record.iconUrl : record.imageUrl)).map(({ code }) => code) }));
  if (verify) {
    const refreshed = await fetch('http://localhost:4000/api/v1/catalog', { signal: AbortSignal.timeout(10000) });
    if (!refreshed.ok) throw new Error('Local public catalog verification failed.');
    const rows = (await refreshed.json()).data;
    const imageRows = rows.flatMap((category) => [
      { code: category.code, url: category.iconUrl },
      ...category.products.map((product) => ({ code: product.code, url: product.imageUrl })),
    ]).filter((row) => row.url);
    const failed = [];
    for (let index = 0; index < imageRows.length; index += 8) {
      const batch = imageRows.slice(index, index + 8);
      const results = await Promise.all(batch.map(async ({ code, url }) => {
        try {
          const response = await fetch(url, { method: 'HEAD', signal: AbortSignal.timeout(15000) });
          return { code, status: response.status };
        } catch { return { code, status: 'unreachable' }; }
      }));
      failed.push(...results.filter((item) => item.status !== 200));
    }
    console.log(JSON.stringify({ verification: 'public catalog and Cloudinary HEAD', categoryCount: rows.length,
      productCount: rows.reduce((count, category) => count + category.products.length, 0),
      imageCount: imageRows.length, failed }));
    if (failed.length) process.exitCode = 1;
  }
  if (apply) {
    for (const item of plan) {
      const current = await (item.targetType === 'CATEGORY' ? categoryModel : productModel).findById(item.record._id).lean();
      // A completed run is safe to repeat: existing verified provider assets are retained.
      const currentUrl = item.targetType === 'CATEGORY' ? current.iconUrl : current.imageUrl;
      const currentAsset = item.targetType === 'CATEGORY' ? current.iconAsset : current.imageAsset;
      if (currentUrl && currentAsset?.provider === 'CLOUDINARY' && currentAsset.publicId) {
        console.log(JSON.stringify({ skippedExisting: item.code, targetType: item.targetType }));
        continue;
      }
      const expectedUpdatedAt = new Date(current.updatedAt).toISOString();
      const signed = await service.signCatalogImage({ targetType: item.targetType, targetId: String(current._id), expectedUpdatedAt });
      const form = new FormData();
      form.set('file', new Blob([await readFile(item.file)], { type: `image/${item.actualFormat}` }),
        `${path.parse(item.file).name}.${item.actualFormat}`);
      form.set('api_key', signed.apiKey);
      form.set('timestamp', String(signed.timestamp));
      form.set('folder', signed.folder);
      form.set('public_id', signed.publicId);
      form.set('allowed_formats', signed.allowedFormats);
      form.set('signature', signed.signature);
      const upload = await fetch(signed.uploadUrl, { method: 'POST', body: form, signal: AbortSignal.timeout(45000) });
      const uploaded = await upload.json().catch(() => null);
      if (!upload.ok || !uploaded) throw new Error(`Cloudinary upload failed for ${item.code}: HTTP ${upload.status}`);
      await service.commitCatalogImage({ targetType: item.targetType, targetId: String(current._id), expectedUpdatedAt,
        publicId: uploaded.public_id, version: uploaded.version, signature: uploaded.signature,
        secureUrl: uploaded.secure_url, resourceType: uploaded.resource_type, format: uploaded.format,
        bytes: uploaded.bytes, width: uploaded.width, height: uploaded.height }, SYSTEM_USER_ID);
      console.log(JSON.stringify({ updated: item.code, targetType: item.targetType, bytes: uploaded.bytes }));
    }
  }
} finally {
  await connection.close();
}
