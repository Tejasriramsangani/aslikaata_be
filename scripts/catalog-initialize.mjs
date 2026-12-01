#!/usr/bin/env node
import 'reflect-metadata';
import dotenv from 'dotenv';
import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { Global, Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { getConnectionToken, getModelToken, MongooseModule } from '@nestjs/mongoose';

const BACKEND_ROOT = process.cwd();
const WORKSPACE_ROOT = path.resolve(BACKEND_ROOT, '..');
const EVIDENCE_ROOT = path.join(WORKSPACE_ROOT, '.design-qa', 'staging-mvp-20261124');
const EXPECTED_DATABASE = 'aslikaata_staging';
const APPROVAL_REFERENCE = 'ASLIKAATA-STAGING-APPROVAL-2026-11-24';
const PROPOSAL_FILE = path.join(EVIDENCE_ROOT, 'catalog-population-proposal-20261124.json');
const RATE_PLAN_FILE = path.join(EVIDENCE_ROOT, 'catalog-rates-for-approval-20261124.csv');
const IMAGE_MANIFEST_FILE = path.join(EVIDENCE_ROOT, 'generated-image-manifest.json');

function fail(message) { throw new Error(message); }

export function assertDevelopmentTarget({ nodeEnv, uri, deploymentIndicators = {} }) {
  if (nodeEnv !== 'development') fail('Refusing catalogue initialization: NODE_ENV must be exactly "development".');
  for (const [key, value] of Object.entries(deploymentIndicators)) {
    if (/prod|production/i.test(String(value ?? ''))) fail(`Refusing catalogue initialization: ${key} indicates a production environment.`);
  }
  if (typeof uri !== 'string' || !uri.trim()) fail('MONGODB_URI is not configured.');
  let parsed;
  try { parsed = new URL(uri); } catch { fail('MONGODB_URI is invalid; its value will not be printed.'); }
  if (/prod|production|live/i.test(parsed.hostname)) fail('Refusing catalogue initialization: database host identifies itself as production/live.');
  const database = decodeURIComponent(parsed.pathname.replace(/^\//, '').split('/')[0] || '');
  if (database !== EXPECTED_DATABASE) fail(`Refusing catalogue initialization: configured database name must be ${EXPECTED_DATABASE}.`);
  return { database };
}

function readArgs(argv) {
  const apply = argv.includes('--apply');
  if (!apply && !argv.includes('--dry-run')) fail('Choose --dry-run or --apply.');
  const refIndex = argv.indexOf('--approval-ref');
  const approvalRef = refIndex >= 0 ? argv[refIndex + 1] : '';
  if (apply && approvalRef !== APPROVAL_REFERENCE) fail(`Apply requires --approval-ref ${APPROVAL_REFERENCE}.`);
  if (argv.some((arg) => !['--apply', '--dry-run', '--approval-ref', approvalRef].includes(arg))) fail('Unknown command option.');
  return { apply, approvalRef };
}

function byCode(records, label, conflicts) {
  const index = new Map();
  for (const record of records) {
    const code = String(record.code || '').trim().toUpperCase();
    if (!code) continue;
    if (index.has(code)) conflicts.push(`Duplicate existing ${label} code: ${code}`);
    else index.set(code, record);
  }
  return index;
}

export function makePlan(proposal, current) {
  const conflicts = [];
  const categoriesByCode = byCode(current.categories, 'category', conflicts);
  const categoryCodeById = new Map(current.categories.map((category) => [String(category._id), String(category.code || '').toUpperCase()]));
  const productsByCode = byCode(current.products, 'product', conflicts);
  const categories = proposal.groups.map((wanted) => {
    const existing = categoriesByCode.get(wanted.code.toUpperCase()) || (wanted.legacyCodes || []).map((code) => categoriesByCode.get(code.toUpperCase())).find(Boolean);
    const archived = Boolean(existing?.archivedAt) || existing?.status === 'ARCHIVED';
    if (archived && wanted.proposedActive !== false) conflicts.push(`Category ${wanted.code} is archived but proposed active; preserve the archive until explicitly restored.`);
    return { wanted, existing, action: existing ? 'reuse' : 'create' };
  });
  const categoryForCode = new Map(categories.map((entry) => [entry.wanted.code, entry]));
  const products = [];
  for (const record of proposal.products) {
    const parent = categoryForCode.get(record.category.code);
    const existing = productsByCode.get(record.product.code.toUpperCase());
    const currentCategoryCode = existing ? categoryCodeById.get(String(existing.categoryId)) : null;
    const reassignCategory = Boolean(existing && currentCategoryCode && currentCategoryCode !== record.category.code.toUpperCase());
    if (existing && !currentCategoryCode) conflicts.push(`Product ${record.product.code} has no resolvable current category; preserve and reconcile before import.`);
    if (existing && (existing.pricingModel || 'FIXED_PER_KG') !== record.product.pricingModel) {
      conflicts.push(`Product ${record.product.code} has a different existing pricing model; existing model is preserved.`);
    }
    products.push({ record, parent, existing, currentCategoryCode, reassignCategory, preserveArchive: Boolean(existing?.archivedAt) || existing?.status === 'ARCHIVED', action: existing ? 'reuse' : 'create' });
  }
  return { categories, products, conflicts };
}

function missingMetadata(plan) {
  const fields = [];
  for (const row of plan.categories) {
    if (!row.existing || row.existing.archivedAt) continue;
    const missing = {};
    if (!String(row.existing.description || '').trim() && row.wanted.description) missing.description = row.wanted.description;
    if (!String(row.existing.emoji || '').trim() && row.wanted.emoji) missing.emoji = row.wanted.emoji;
    if (!Number.isInteger(row.existing.displayOrder)) missing.displayOrder = row.wanted.displayOrder;
    if (row.existing.isActive !== (row.wanted.proposedActive !== false)) missing.isActive = row.wanted.proposedActive !== false;
    if (Object.keys(missing).length) fields.push({ type: 'CATEGORY', code: row.wanted.code, changes: missing });
  }
  for (const row of plan.products) {
    if (!row.existing || row.existing.archivedAt) continue;
    const missing = {};
    if (!String(row.existing.description || '').trim() && row.record.product.description) missing.description = row.record.product.description;
    if (!Number.isInteger(row.existing.displayOrder)) missing.displayOrder = row.record.product.displayOrder;
    if (row.preserveArchive) continue;
    const proposedActive = Boolean(row.record.product.proposedActive && row.record.category.proposedActive);
    if (row.existing.isActive !== proposedActive) missing.isActive = proposedActive;
    if (Object.keys(missing).length) fields.push({ type: 'MATERIAL', code: row.record.product.code, changes: missing });
  }
  return fields;
}

function priceDto(entry, productId, existingRate, approvalRef, approvedRow) {
  const pricingModel = approvedRow.PricingModel;
  const reference = Number(approvedRow.ProposedReferenceRateRupees);
  const minimum = Number(approvedRow.IndicativeMinRupees);
  const maximum = Number(approvedRow.IndicativeMaxRupees);
  if (approvedRow.ProductCode !== entry.record.product.code || pricingModel !== entry.record.product.pricingModel ||
      !Number.isFinite(reference) || reference <= 0 || !Number.isFinite(minimum) || !Number.isFinite(maximum) ||
      minimum <= 0 || minimum > maximum || String(approvedRow.ReplaceExistingRate).toLowerCase() !== 'false') {
    fail(`Approved rate row for ${entry.record.product.code} is invalid or conflicts with the catalog proposal.`);
  }
  const midpoint = reference;
  const dto = {
    productId,
    pricingModel,
    reason: `Approved staging catalogue estimate (${approvalRef}); informational estimate, not a commercial offer.`,
  };
  if (pricingModel === 'FIXED_PER_KG') {
    if (approvedRow.Unit !== 'KG') fail(`Rate unit mismatch for ${entry.record.product.code}.`);
    dto.ratePerKg = Math.round(midpoint * 100);
    dto.indicativeMinPerKgPaise = Math.round(minimum * 100);
    dto.indicativeMaxPerKgPaise = Math.round(maximum * 100);
  } else if (pricingModel === 'RANGE_PER_PIECE') {
    if (approvedRow.Unit !== 'PIECE') fail(`Rate unit mismatch for ${entry.record.product.code}.`);
    dto.minimumPerPiece = Math.round(minimum * 100);
    dto.maximumPerPiece = Math.round(maximum * 100);
  } else {
    if (approvedRow.Unit !== 'PIECE') fail(`Rate unit mismatch for ${entry.record.product.code}.`);
    dto.ratePerPiece = Math.round(midpoint * 100);
  }
  if (existingRate) dto.expectedRateId = String(existingRate._id);
  return dto;
}

function parseCsvLine(line) {
  const cells = [];
  let value = '';
  let quoted = false;
  for (let i = 0; i < line.length; i += 1) {
    const char = line[i];
    if (char === '"' && quoted && line[i + 1] === '"') { value += '"'; i += 1; }
    else if (char === '"') quoted = !quoted;
    else if (char === ',' && !quoted) { cells.push(value); value = ''; }
    else value += char;
  }
  if (quoted) fail('The approved rate CSV contains an unterminated quoted field.');
  cells.push(value);
  return cells;
}

async function loadProposal() {
  const [proposalText, manifestText, rateCsv] = await Promise.all([
    fs.readFile(PROPOSAL_FILE, 'utf8'),
    fs.readFile(IMAGE_MANIFEST_FILE, 'utf8'),
    fs.readFile(RATE_PLAN_FILE, 'utf8'),
  ]);
  const proposal = JSON.parse(proposalText);
  const manifest = JSON.parse(manifestText);
  if (manifest.imageCount !== proposal.counts.imageAssets || manifest.assets.length !== 141) fail('Prepared image manifest does not match the approved catalogue proposal.');
  const [headers, ...lines] = rateCsv.trim().split(/\r?\n/).map(parseCsvLine);
  const rateRows = lines.map((values) => Object.fromEntries(headers.map((header, index) => [header, values[index] ?? ''])));
  const codes = new Set();
  for (const row of rateRows) {
    if (!row.ProductCode || codes.has(row.ProductCode)) fail('The approved rate CSV has a missing or duplicate product code.');
    codes.add(row.ProductCode);
    const product = proposal.products.find((entry) => entry.product.code === row.ProductCode);
    if (!product || product.product.pricingModel !== row.PricingModel) fail(`Approved rate code/model mismatch: ${row.ProductCode}.`);
  }
  if (rateRows.length !== 99 || proposal.groups.length !== 10 || proposal.products.length !== 100 ||
      rateRows.some((row) => !proposal.products.some((entry) => entry.product.code === row.ProductCode))) {
    fail('Approved catalogue proposal does not match the reviewed 10/100/99 Category → Product dataset.');
  }
  const unpricedProducts = proposal.products.filter((entry) => !codes.has(entry.product.code));
  if (unpricedProducts.length !== 1 || unpricedProducts[0].product.code !== 'OTHER_EXPLICITLY_APPROVED_RECYCLABLE_MATERIALS' || unpricedProducts[0].product.proposedActive !== false) {
    fail('Exactly one inactive, unpriced placeholder is expected outside the 99 approved rate rows.');
  }
  return { proposal, manifest, rateRows, unpricedProducts };
}

async function uploadCatalogImage({ catalog, targetType, record, manifestAsset, actorId }) {
  const expectedUpdatedAt = new Date(record.updatedAt).toISOString();
  const signed = await catalog.signCatalogImage({ targetType, targetId: String(record._id), expectedUpdatedAt });
  const imagePath = path.join(EVIDENCE_ROOT, 'catalog-images', manifestAsset.key);
  const bytes = await fs.readFile(imagePath);
  const form = new FormData();
  form.set('file', new Blob([bytes], { type: 'image/webp' }), path.basename(imagePath));
  form.set('api_key', signed.apiKey);
  form.set('timestamp', String(signed.timestamp));
  form.set('folder', signed.folder);
  form.set('public_id', signed.publicId);
  form.set('allowed_formats', signed.allowedFormats);
  form.set('signature', signed.signature);
  const response = await fetch(signed.uploadUrl, { method: 'POST', body: form, signal: AbortSignal.timeout(30000) });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result) fail(`Cloud image upload failed for ${manifestAsset.key}; provider response omitted.`);
  await catalog.commitCatalogImage({
    targetType, targetId: String(record._id), expectedUpdatedAt,
    publicId: result.public_id, version: result.version, signature: result.signature,
    secureUrl: result.secure_url, resourceType: result.resource_type, format: result.format,
    bytes: result.bytes, width: result.width, height: result.height,
  }, actorId);
}

async function main() {
  fail('The former 10-category / 100-product importer has been retired. Use the finalized 5-category / 43-product catalog implementation; the legacy importer is disabled to prevent catalog or price restoration.');
  // Load only the backend's existing local .env file; never print its values.
  dotenv.config({ path: path.join(BACKEND_ROOT, '.env'), quiet: true });
  const args = readArgs(process.argv.slice(2));
  const target = assertDevelopmentTarget({
    nodeEnv: process.env.NODE_ENV,
    uri: process.env.MONGODB_URI,
    deploymentIndicators: {
      APP_ENV: process.env.APP_ENV,
      DEPLOYMENT_ENV: process.env.DEPLOYMENT_ENV,
      NEXT_PUBLIC_ENV: process.env.NEXT_PUBLIC_ENV,
    },
  });
  // Prevent all legacy startup seeds and Mongoose index/collection creation.
  process.env.SKIP_STARTUP_SEEDING = 'true';
  process.env.ENABLE_DEFAULT_CATALOG_SEEDING = 'false';

  const { CatalogModule } = await import('../dist/modules/catalog/catalog.module.js');
  const { TransactionRunner } = await import('../dist/common/database/transaction-runner.js');
  const { CatalogService } = await import('../dist/modules/catalog/catalog.service.js');
  const { ScrapCategory } = await import('../dist/modules/catalog/schemas/scrap-category.schema.js');
  const { ScrapProduct } = await import('../dist/modules/catalog/schemas/scrap-product.schema.js');
  const { ScrapRate } = await import('../dist/modules/catalog/schemas/scrap-rate.schema.js');
  const { User } = await import('../dist/modules/identity/schemas/user.schema.js');
  const { AdminCredential } = await import('../dist/modules/identity/schemas/admin-credential.schema.js');
  const { EmployeeProfile, EmployeeProfileSchema } = await import('../dist/modules/employees/schemas/employee-profile.schema.js');
  const { Vehicle, VehicleSchema } = await import('../dist/modules/routing/schemas/vehicle.schema.js');
  const { Division } = await import('../dist/modules/routing/schemas/division.schema.js');

  class CatalogMaintenanceDatabaseModule {}
  Global()(CatalogMaintenanceDatabaseModule);
  Module({
    providers: [TransactionRunner],
    exports: [TransactionRunner],
  })(CatalogMaintenanceDatabaseModule);

  class CatalogMaintenanceModule {}
  Module({
    imports: [
      MongooseModule.forRoot(process.env.MONGODB_URI, {
        autoIndex: false,
        autoCreate: false,
        serverSelectionTimeoutMS: 8000,
        retryAttempts: 1,
        retryDelay: 0,
      }),
      CatalogMaintenanceDatabaseModule,
      CatalogModule,
      MongooseModule.forFeature([
        { name: EmployeeProfile.name, schema: EmployeeProfileSchema },
        { name: Vehicle.name, schema: VehicleSchema },
      ]),
    ],
  })(CatalogMaintenanceModule);

  let app;
  console.log('Preflight passed. Opening a read-only database connection for the catalogue dry-run; no URI or credentials will be printed.');
  const connectTimeout = setTimeout(() => {
    console.error('Database connection did not become ready within 20 seconds. No catalogue reads/writes completed; verify the existing terminal network and database availability.');
    process.exit(1);
  }, 20_000);
  try {
    app = await NestFactory.createApplicationContext(CatalogMaintenanceModule, { logger: ['error', 'warn'] });
  } catch {
    fail('Could not connect to the approved database from this terminal. No catalogue writes occurred; run the command in the existing Windows development environment and verify network access.');
  } finally {
    clearTimeout(connectTimeout);
  }
  try {
    const connection = app.get(getConnectionToken());
    if (connection.name !== EXPECTED_DATABASE) fail('Connected database identity does not match the approved staging database; no changes applied.');
    const catalog = app.get(CatalogService);
    const CategoryModel = app.get(getModelToken(ScrapCategory.name));
    const ProductModel = app.get(getModelToken(ScrapProduct.name));
    const RateModel = app.get(getModelToken(ScrapRate.name));
    const UserModel = app.get(getModelToken(User.name));
    const AdminModel = app.get(getModelToken(AdminCredential.name));
    const EmployeeModel = app.get(getModelToken(EmployeeProfile.name));
    const VehicleModel = app.get(getModelToken(Vehicle.name));
    const DivisionModel = app.get(getModelToken(Division.name));

    let actorId = null;
    if (args.apply) {
      const admins = await AdminModel.find({ role: 'SUPER_ADMIN' }).select('userId').lean();
      const eligible = [];
      for (const admin of admins) {
        const user = await UserModel.findOne({ _id: admin.userId, status: 'ACTIVE', roles: 'ADMIN' }).select('_id').lean();
        if (user) eligible.push(String(user._id));
      }
      const requestedActor = process.env.ASLIKAATA_CATALOG_ACTOR_ID;
      if (eligible.length === 1) actorId = eligible[0];
      else if (requestedActor && eligible.includes(requestedActor)) actorId = requestedActor;
      else fail(`Apply requires exactly one active Super Admin identity or ASLIKAATA_CATALOG_ACTOR_ID matching an active Super Admin; found ${eligible.length}. No catalogue changes applied.`);
    }

    const { proposal, manifest, rateRows, unpricedProducts } = await loadProposal();
    const [categories, products, rates, employeeProfiles, vehicles, activeEmployeeUsers, activeVehicles, cloudinaryReady, divisions, employeeProfilesForLocation, vehiclesForLocation] = await Promise.all([
      CategoryModel.find({}).lean(),
      ProductModel.find({}).lean(),
      RateModel.find({ effectiveTo: null }).lean(),
      EmployeeModel.countDocuments({}),
      VehicleModel.countDocuments({}),
      UserModel.find({ status: 'ACTIVE', roles: 'EMPLOYEE' }).select('_id').lean(),
      VehicleModel.countDocuments({ status: 'ACTIVE' }),
      Promise.resolve((await import('../dist/common/utils/cloudinary.util.js')).isCloudinaryConfigured()),
      DivisionModel.find({}).select('name code city isActive').lean(),
      EmployeeModel.find({}).select('userId divisionId status onDuty').lean(),
      VehicleModel.find({}).select('divisionId status').lean(),
    ]);
    const employeeUserIds = activeEmployeeUsers.map((user) => user._id);
    const linkedActiveEmployeeProfiles = employeeUserIds.length
      ? await EmployeeModel.countDocuments({ userId: { $in: employeeUserIds } })
      : 0;
    const eligibleOnDutyEmployeeProfiles = employeeUserIds.length
      ? await EmployeeModel.countDocuments({ userId: { $in: employeeUserIds }, status: 'APPROVED', onDuty: true })
      : 0;
    const activeUserIdSet = new Set(employeeUserIds.map(String));
    const activeDivisions = divisions.filter((division) => division.isActive);
    const vijaLocation = activeDivisions.find((division) => /vijayawada/i.test(`${division.name} ${division.code} ${division.city || ''}`)) ?? null;
    const vijaId = vijaLocation ? String(vijaLocation._id) : null;
    const approvedActiveProfiles = employeeProfilesForLocation.filter((profile) => profile.status === 'APPROVED' && activeUserIdSet.has(String(profile.userId)));
    const eligibleOnDutyProfiles = approvedActiveProfiles.filter((profile) => profile.onDuty === true);
    const plan = makePlan(proposal, { categories, products });
    const metadataToFill = missingMetadata(plan);
    const rateByProduct = new Map(rates.map((rate) => [String(rate.productId), rate]));
    const ratePlanByCode = new Map(rateRows.map((row) => [row.ProductCode, row]));
    const categoryIds = new Map(plan.categories.filter((row) => row.existing).map((row) => [row.wanted.code, String(row.existing._id)]));
    const productByCode = new Map(plan.products.filter((row) => row.existing).map((row) => [row.record.product.code, row.existing]));
    const proposedRates = [];
    let existingRateCount = 0;
    let inactiveRateCount = 0;
    for (const row of plan.products) {
      const currentProduct = row.existing;
      const activeAsProposed = row.record.product.proposedActive === true && row.record.category.proposedActive === true;
      const approvedRateRow = ratePlanByCode.get(row.record.product.code);
      if (!approvedRateRow) continue;
      if (!activeAsProposed) { inactiveRateCount += 1; continue; }
      if (currentProduct?.archivedAt) { inactiveRateCount += 1; continue; }
      const currentRate = currentProduct ? rateByProduct.get(String(currentProduct._id)) : null;
      if (currentRate) { existingRateCount += 1; continue; }
      const dto = priceDto(row, currentProduct ? String(currentProduct._id) : `pending:${row.record.product.code}`, null, APPROVAL_REFERENCE, approvedRateRow);
      if (dto) proposedRates.push({ productCode: row.record.product.code, model: dto.pricingModel, ...dto });
    }

    const imageByKey = new Map(manifest.assets.map((asset) => [asset.key, asset]));
    const proposedProductCodes = new Set(plan.products.map((row) => row.record.product.code.toUpperCase()));
    const missingImages = [];
    for (const row of plan.categories) if (row.existing && !row.existing.iconUrl) missingImages.push({ type: 'CATEGORY', code: row.wanted.code, key: row.wanted.imageKey });
    for (const row of plan.products) if (row.existing && !row.existing.imageUrl) missingImages.push({ type: 'MATERIAL', code: row.record.product.code, key: row.record.product.imageKey });
    for (const row of plan.categories.filter((entry) => entry.action === 'create')) missingImages.push({ type: 'CATEGORY', code: row.wanted.code, key: row.wanted.imageKey });
    for (const row of plan.products.filter((entry) => entry.action === 'create')) missingImages.push({ type: 'MATERIAL', code: row.record.product.code, key: row.record.product.imageKey });

    const report = {
      mode: args.apply ? 'APPLY' : 'READ_ONLY_DRY_RUN',
      database: connection.name,
      nodeEnvironment: process.env.NODE_ENV,
      actor: args.apply ? 'one active Super Admin selected for audit' : 'not required for dry-run',
      current: { categories: categories.length, products: products.length, employeeProfiles, vehicles },
      plan: {
        categories: { create: plan.categories.filter((row) => row.action === 'create').map((row) => row.wanted.code), reuse: plan.categories.filter((row) => row.existing).map((row) => row.wanted.code) },
        products: { create: plan.products.filter((row) => row.action === 'create').map((row) => row.record.product.code), reuse: plan.products.filter((row) => row.existing).map((row) => row.record.product.code), keptArchived: plan.products.filter((row) => row.preserveArchive).map((row) => row.record.product.code), categoryReassignments: plan.products.filter((row) => row.reassignCategory && !row.preserveArchive).map((row) => ({ code: row.record.product.code, from: row.currentCategoryCode, to: row.record.category.code, resultingActive: Boolean(row.record.product.proposedActive && row.record.category.proposedActive) })), unrelatedExistingPreserved: products.filter((product) => !proposedProductCodes.has(String(product.code || '').toUpperCase())).map((product) => product.code) },
        approvedMetadataAndStatusReconciliation: metadataToFill,
        unpricedInactivePlaceholder: unpricedProducts.map((entry) => entry.product.code),
        missingImages,
        rates: { approvedProposalRows: rateRows.length, activeProposalRowsExcludingPreservedArchives: rateRows.filter((rate) => {
          const product = plan.products.find((entry) => entry.record.product.code === rate.ProductCode);
          return product?.record.product.proposedActive === true && product.record.category.proposedActive === true && !product.preserveArchive;
        }).length, publishableMissingActive: proposedRates.length, existingRatesPreserved: existingRateCount, inactiveNotPublished: inactiveRateCount, archivedRateRowsNotPublished: plan.products.filter((entry) => entry.preserveArchive && ratePlanByCode.has(entry.record.product.code)).length, proposed: proposedRates },
        workforce: {
          profilesAlreadyPresent: employeeProfiles,
          activeEmployeeAccounts: activeEmployeeUsers.length,
          profilesLinkedToActiveAccounts: linkedActiveEmployeeProfiles,
          approvedAndOnDutyProfiles: eligibleOnDutyEmployeeProfiles,
          activeVehicles,
          vehicleRecords: vehicles,
          serviceLocations: { activeCount: activeDivisions.length, active: activeDivisions.map(({ name, code, city }) => ({ name, code, city })), inactiveCount: divisions.length - activeDivisions.length },
          locationAssignment: {
            activeVijayawadaFound: Boolean(vijaLocation),
            approvedProfilesWithActiveAccounts: approvedActiveProfiles.length,
            approvedProfilesAssignedToVijayawada: vijaId ? approvedActiveProfiles.filter((profile) => String(profile.divisionId || '') === vijaId).length : 0,
            eligibleOnDutyProfilesWithActiveAccounts: eligibleOnDutyProfiles.length,
            eligibleOnDutyAssignedToVijayawada: vijaId ? eligibleOnDutyProfiles.filter((profile) => String(profile.divisionId || '') === vijaId).length : 0,
            activeVehicles: vehiclesForLocation.filter((vehicle) => vehicle.status === 'ACTIVE').length,
            activeVehiclesAssignedToVijayawada: vijaId ? vehiclesForLocation.filter((vehicle) => vehicle.status === 'ACTIVE' && String(vehicle.divisionId || '') === vijaId).length : 0,
          },
          provisioning: 'No accounts, approvals, duty status, or vehicle compliance will be fabricated. A profile requires a verified account identity; dispatch-ready vehicles require supplied compliance records.',
        },
        conflicts: plan.conflicts,
        cloudinaryConfigured: cloudinaryReady,
        imagesInManifest: imageByKey.size,
      },
      writes: args.apply ? 'Create/reuse the approved 10 categories and 100 products, upload missing category/product images only, fill approved missing metadata, keep pre-archived products archived, and publish eligible approved rate estimates without replacing existing rates.' : 0,
    };
    if (!args.apply) { console.log(JSON.stringify(report, null, 2)); return; }
    if (plan.conflicts.length) fail('Relationship conflicts were found. No writes were started.');
    if (!cloudinaryReady && missingImages.length) fail('Cloudinary is not configured; no catalog writes were started.');
    const unavailableImageKeys = [];
    for (const key of new Set(missingImages.map((entry) => entry.key))) {
      if (!imageByKey.has(key)) { unavailableImageKeys.push(key); continue; }
      try { await fs.access(path.join(EVIDENCE_ROOT, 'catalog-images', key)); }
      catch { unavailableImageKeys.push(key); }
    }
    if (unavailableImageKeys.length) fail(`Approved image files are missing or unreadable (${unavailableImageKeys.length}); no catalog writes were started.`);
    for (const group of plan.categories.filter((row) => row.action === 'create')) {
      const created = await catalog.createCategory({
        name: group.wanted.name, code: group.wanted.code, description: group.wanted.description,
        emoji: group.wanted.emoji, displayOrder: group.wanted.displayOrder,
        isActive: group.wanted.proposedActive !== false,
      }, actorId);
      group.existing = created;
      categoryIds.set(group.wanted.code, String(created._id));
    }
    for (const row of plan.categories.filter((entry) => entry.action === 'reuse')) {
      const changes = metadataToFill.find((entry) => entry.type === 'CATEGORY' && entry.code === row.wanted.code)?.changes;
      if (changes) {
        row.existing = await catalog.updateCategory(String(row.existing._id), { expectedUpdatedAt: new Date(row.existing.updatedAt).toISOString(), ...changes }, actorId);
      }
    }
    for (const row of plan.products.filter((entry) => entry.action === 'create')) {
      const categoryId = categoryIds.get(row.record.category.code);
      const parent = await CategoryModel.findById(categoryId).lean();
      const created = await catalog.createProduct({
        categoryId, name: row.record.product.name, code: row.record.product.code,
        description: row.record.product.description, displayOrder: row.record.product.displayOrder,
        pricingModel: row.record.product.pricingModel,
        isActive: Boolean(row.record.product.proposedActive && parent?.isActive && !row.preserveArchive),
      }, actorId);
      row.existing = created;
      productByCode.set(row.record.product.code, created);
    }

    for (const row of plan.products.filter((entry) => entry.action === 'reuse')) {
      if (row.reassignCategory && !row.preserveArchive) {
        const current = await ProductModel.findById(row.existing._id).lean();
        if (!current) fail(`Product ${row.record.product.code} disappeared during import; stopping safely.`);
        const categoryId = categoryIds.get(row.record.category.code);
        if (!categoryId) fail(`Target category for ${row.record.product.code} was not created or resolved.`);
        row.existing = await catalog.updateProduct(String(row.existing._id), {
          expectedUpdatedAt: new Date(current.updatedAt).toISOString(), categoryId,
          isActive: Boolean(row.record.product.proposedActive && row.record.category.proposedActive),
        }, actorId);
        productByCode.set(row.record.product.code, row.existing);
      }
      const changes = metadataToFill.find((entry) => entry.type === 'MATERIAL' && entry.code === row.record.product.code)?.changes;
      if (changes) {
        const updated = await catalog.updateProduct(String(row.existing._id), { expectedUpdatedAt: new Date(row.existing.updatedAt).toISOString(), ...changes }, actorId);
        row.existing = updated;
        productByCode.set(row.record.product.code, updated);
      }
    }

    let imageUploads = 0;
    const imageTargets = [
      ...plan.categories.map((row) => ({ type: 'CATEGORY', model: CategoryModel, code: row.wanted.code, key: row.wanted.imageKey, record: row.existing })),
      ...plan.products.map((row) => ({ type: 'MATERIAL', model: ProductModel, code: row.record.product.code, key: row.record.product.imageKey, record: productByCode.get(row.record.product.code) })),
    ];
    for (const target of imageTargets) {
      if (!target.record) continue;
      const latest = await target.model.findById(target.record._id).lean();
      const currentImage = target.type === 'CATEGORY' ? latest?.iconUrl : latest?.imageUrl;
      if (!latest || currentImage) continue;
      const asset = imageByKey.get(target.key);
      if (!asset) fail(`Image manifest entry missing for ${target.key}; import stopped safely.`);
      await uploadCatalogImage({ catalog, targetType: target.type, record: latest, manifestAsset: asset, actorId });
      imageUploads += 1;
    }

    let ratesPublished = 0;
    for (const row of plan.products) {
      const isProposedActive = row.record.product.proposedActive === true && row.record.category.proposedActive === true;
      const product = productByCode.get(row.record.product.code) || row.existing;
      if (!product || !isProposedActive || !product.isActive || product.archivedAt || row.preserveArchive) continue;
      if (rateByProduct.has(String(product._id))) continue;
      const approvedRateRow = ratePlanByCode.get(row.record.product.code);
      if (!approvedRateRow) continue;
      const dto = priceDto(row, String(product._id), null, APPROVAL_REFERENCE, approvedRateRow);
      if (!dto) continue;
      await catalog.publishProductRate(dto, actorId, 'SUPER_ADMIN');
      ratesPublished += 1;
    }
    console.log(JSON.stringify({ ...report, result: 'APPLIED', created: { categories: plan.categories.filter((row) => row.action === 'create').length, products: plan.products.filter((row) => row.action === 'create').length, productsKeptArchived: plan.products.filter((row) => row.preserveArchive).length, metadataRecordsUpdated: metadataToFill.length, imageUploads, ratesPublished, existingRatesPreserved: existingRateCount, pcsOperationalGateChanged: false } }, null, 2));
  } finally {
    await app.close();
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : 'Catalogue initialization failed.');
    process.exitCode = 1;
  });
}
