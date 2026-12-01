#!/usr/bin/env node
/*
 * Approved catalog import. Dry-run is the default. This script only talks to the
 * existing Admin API; it never connects to MongoDB directly. It creates missing
 * coded records, preserves every existing record and rate, uploads only missing
 * images through the catalog's signed Cloudinary flow, and publishes only rows
 * explicitly marked approved in the separate rate plan.
 */
const fs = require('node:fs');
const path = require('node:path');

const workspace = path.resolve(__dirname, '../..');
const evidenceDir = path.join(workspace, '.design-qa', 'staging-mvp-20261124');
const proposalPath = path.join(evidenceDir, 'catalog-population-proposal-20261124.json');
const imageManifestPath = path.join(evidenceDir, 'generated-image-manifest.json');

function parseArgs(argv) {
  const args = { apply: false, approvalRef: '', ratePlan: '', apiBase: process.env.ASLIKAATA_API_BASE || 'http://127.0.0.1:4000/api/v1' };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--apply') args.apply = true;
    else if (argv[i] === '--approval-ref') args.approvalRef = argv[++i] || '';
    else if (argv[i] === '--rate-plan') args.ratePlan = argv[++i] || '';
    else if (argv[i] === '--api-base') args.apiBase = argv[++i] || '';
    else if (argv[i] === '--help') args.help = true;
    else throw new Error(`Unknown argument: ${argv[i]}`);
  }
  return args;
}

function loopbackUrl(value) {
  const parsed = new URL(value);
  return ['127.0.0.1', 'localhost', '::1'].includes(parsed.hostname) && parsed.protocol === 'http:';
}

function unwrap(payload) {
  if (payload && payload.success === false) throw new Error(String(payload.error || 'Admin API request failed.'));
  return payload && Object.prototype.hasOwnProperty.call(payload, 'data') ? payload.data : payload;
}

async function createApi(apiBase, token) {
  async function request(method, route, body) {
    const options = {
      method,
      headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      signal: AbortSignal.timeout(20000),
    };
    if (body) options.body = JSON.stringify(body);
    const response = await fetch(`${apiBase.replace(/\/$/, '')}${route}`, options);
    const payload = await response.json().catch(() => null);
    if (!response.ok) throw new Error(`${method} ${route} returned HTTP ${response.status}: ${payload?.message || payload?.error || 'request failed'}`);
    return unwrap(payload);
  }
  return { get: route => request('GET', route), post: (route, body) => request('POST', route, body) };
}

function flattenAdminCatalog(categories) {
  const flat = [];
  for (const category of Array.isArray(categories) ? categories : []) {
    for (const product of category.products || []) flat.push({ ...product, categoryId: String(category.id), categoryCode: category.code });
  }
  return flat;
}

function indexByCode(items) {
  const result = new Map();
  for (const item of items) {
    const key = String(item.code || '').toUpperCase();
    if (!key) continue;
    if (result.has(key)) throw new Error(`Existing catalog contains duplicate code ${key}; stop for manual reconciliation.`);
    result.set(key, item);
  }
  return result;
}

function planImport(proposal, adminCategories) {
  const currentCategories = indexByCode(adminCategories);
  const currentProducts = indexByCode(flattenAdminCatalog(adminCategories));
  const categories = [];
  const products = [];
  const conflicts = [];
  const warnings = [];

  for (const group of proposal.groups) {
    let existing = currentCategories.get(group.code.toUpperCase());
    if (!existing) {
      for (const alias of group.legacyCodes || []) {
        if (currentCategories.has(alias.toUpperCase())) { existing = currentCategories.get(alias.toUpperCase()); break; }
      }
    }
    if (existing) {
      if (existing.name !== group.name) warnings.push({ type: 'CATEGORY_LABEL_PRESERVED', code: group.code, existing: existing.name, proposed: group.name });
      categories.push({ code: group.code, action: 'reuse', id: String(existing.id || existing._id), existingCode: existing.code, isActive: existing.isActive !== false });
    } else {
      categories.push({ code: group.code, action: 'create', isActive: group.proposedActive !== false });
    }
  }

  for (const record of proposal.products) {
    const group = proposal.groups.find(candidate => candidate.code === record.category.code);
    const parent = categories.find(category => category.code === group.code);
    const existingProduct = currentProducts.get(record.product.code.toUpperCase());
    if (existingProduct) {
      const oldCategoryId = String(existingProduct.categoryId || '');
      const categoryMismatch = (parent.id && oldCategoryId !== parent.id) || (!parent.id && oldCategoryId);
      if (categoryMismatch) {
        conflicts.push({ type: 'PRODUCT_PARENT_MISMATCH', code: record.product.code, action: 'preserve existing relationship; do not reparent' });
        products.push({ code: record.product.code, action: 'blocked', reason: 'Existing product has a different category relationship.' });
      } else {
        products.push({ code: record.product.code, action: 'reuse', id: String(existingProduct.id || existingProduct._id), imageUrl: existingProduct.imageUrl || null, currentRate: existingProduct.activeRate || null, preserveArchive: Boolean(existingProduct.archivedAt) });
      }
    } else if (!parent.isActive && record.product.proposedActive) {
      products.push({ code: record.product.code, action: 'blocked', reason: 'Proposed active product cannot be attached to an inactive category.' });
    } else {
      products.push({ code: record.product.code, action: 'create', categoryId: parent.id || null, categoryCode: group.code, isActive: record.product.proposedActive && parent.isActive, pricingModel: record.product.pricingModel });
    }
  }
  return { categories, products, conflicts, warnings };
}

function countActions(items) {
  return items.reduce((result, item) => { result[item.action] = (result[item.action] || 0) + 1; return result; }, {});
}

async function getAllAdminMaterials(api) {
  const all = [];
  let total = Infinity;
  for (let page = 1; all.length < total; page += 1) {
    const result = await api.get(`/admin/catalog/materials?page=${page}&limit=50`);
    if (!result || !Array.isArray(result.items) || !Number.isFinite(Number(result.total))) throw new Error('Admin materials endpoint returned an unexpected response.');
    total = Number(result.total);
    all.push(...result.items);
    if (page > 100) throw new Error('Admin materials pagination exceeded the safety limit.');
  }
  return all;
}

function attachCurrentRates(categories, materials) {
  const byCode = new Map(materials.map(item => [String(item.code || '').toUpperCase(), item]));
  return categories.map(category => ({
    ...category,
    products: (category.products || []).map(product => {
      const current = byCode.get(String(product.code || '').toUpperCase());
      return current ? { ...product, ...current, id: current.id, activeRate: current.activeRateId ? {
        id: current.activeRateId, pricingModel: current.pricingModel,
        ratePerKgPaise: current.ratePerKgPaise, ratePerPiecePaise: current.ratePerPiecePaise,
        minimumPerPiecePaise: current.minimumPerPiecePaise, maximumPerPiecePaise: current.maximumPerPiecePaise,
        indicativeMinPerKgPaise: current.indicativeMinPerKgPaise, indicativeMaxPerKgPaise: current.indicativeMaxPerKgPaise,
      } : null } : product;
    }),
  }));
}

function approvedRateRows(filePath) {
  if (!filePath) return [];
  const resolved = path.resolve(filePath);
  const doc = JSON.parse(fs.readFileSync(resolved, 'utf8'));
  return (doc.rates || []).filter(row => row.approvedForPublishing === true);
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log('Dry-run (default): node scripts/import-approved-catalog.cjs');
    console.log('Apply only after consolidated approval: node scripts/import-approved-catalog.cjs --apply --approval-ref <reference> [--rate-plan <approved-json>]');
    return;
  }
  if (!loopbackUrl(args.apiBase)) throw new Error('Catalog importer only permits HTTP loopback API URLs.');
  const token = process.env.ASLIKAATA_ADMIN_TOKEN;
  if (!token) throw new Error('Set ASLIKAATA_ADMIN_TOKEN in the current PowerShell session; never paste the token into chat or a command transcript.');
  if (args.apply && (!args.approvalRef.trim() || process.env.ASLIKAATA_CATALOG_IMPORT_APPROVED !== 'YES')) {
    throw new Error('Writes require --approval-ref and ASLIKAATA_CATALOG_IMPORT_APPROVED=YES after the single consolidated approval.');
  }
  const proposal = JSON.parse(fs.readFileSync(proposalPath, 'utf8'));
  const imageManifest = JSON.parse(fs.readFileSync(imageManifestPath, 'utf8'));
  if (imageManifest.imageCount !== proposal.counts.imageAssets) throw new Error('Generated image manifest does not match proposal image count.');
  const api = await createApi(args.apiBase, token);
  const currentCatalog = await api.get('/admin/catalog');
  const rawCategories = Array.isArray(currentCatalog) ? currentCatalog : [];
  const currentCategories = attachCurrentRates(rawCategories, await getAllAdminMaterials(api));
  const plan = planImport(proposal, currentCategories);
  const imageConfig = await api.get('/admin/catalog/images/config');
  const rates = approvedRateRows(args.ratePlan);
  const report = {
    mode: args.apply ? 'APPLY' : 'DRY_RUN',
    approvalRef: args.apply ? args.approvalRef : undefined,
    proposed: proposal.counts,
    existing: { categories: currentCategories.length, products: flattenAdminCatalog(currentCategories).length },
    plan: { categories: countActions(plan.categories), products: countActions(plan.products), conflicts: plan.conflicts.length, warnings: plan.warnings.length, approvedRateRows: rates.length },
    cloudinary: { enabled: Boolean(imageConfig?.enabled), provider: imageConfig?.provider || null, localAssets: imageManifest.imageCount, plannedUploads: null, uploaded: 0 },
    conflicts: plan.conflicts,
    warnings: plan.warnings,
  };
  if (!args.apply) { console.log(JSON.stringify(report, null, 2)); return; }
  if (!imageConfig?.enabled) throw new Error('Cloudinary catalog image publishing is not configured; no catalog writes were started.');
  if (plan.conflicts.length) throw new Error('Catalog code or parent-link conflicts require manual reconciliation; no catalog writes were started.');

  const imageByKey = new Map(imageManifest.assets.map(asset => [asset.key, asset]));
  const categoryIds = new Map(plan.categories.filter(item => item.id).map(item => [item.code, item.id]));
  const categoryProposalByCode = new Map(proposal.groups.map(group => [group.code, group]));
  for (const item of plan.categories.filter(entry => entry.action === 'create')) {
    const group = categoryProposalByCode.get(item.code);
    const created = await api.post('/admin/catalog/categories', {
      name: group.name, code: group.code, description: group.description || '', emoji: group.emoji || '', displayOrder: group.displayOrder || 0, isActive: group.proposedActive !== false,
    });
    categoryIds.set(item.code, String(created.id || created._id));
  }
  const categoryResponse = await api.get('/admin/catalog');
  const categoriesAfterCreate = Array.isArray(categoryResponse) ? categoryResponse : [];
  for (const group of proposal.groups) {
    if (categoryIds.has(group.code)) continue;
    const category = categoriesAfterCreate.find(entry => entry.code === group.code || (group.legacyCodes || []).includes(entry.code));
    if (category) categoryIds.set(group.code, String(category.id || category._id));
  }

  const productsNow = flattenAdminCatalog(categoriesAfterCreate);
  const productByCode = indexByCode(productsNow);
  for (const entry of proposal.products) {
    if (productByCode.has(entry.product.code.toUpperCase())) continue;
    const categoryId = categoryIds.get(entry.category.code);
    const group = categoryProposalByCode.get(entry.category.code);
    const plannedProduct = plan.products.find(item => item.code === entry.product.code);
    if (!plannedProduct || plannedProduct.action === 'blocked') continue;
    const isActive = Boolean(plannedProduct?.isActive && entry.product.proposedActive && group.proposedActive !== false);
    const created = await api.post('/admin/catalog/products', {
      categoryId, name: entry.product.name, code: entry.product.code,
      description: entry.product.description, displayOrder: entry.product.displayOrder || 0,
      pricingModel: entry.product.pricingModel, isActive,
    });
    productByCode.set(entry.product.code.toUpperCase(), { ...created, categoryId });
  }

  const refreshed = await api.get('/admin/catalog');
  const rawRefreshedCategories = Array.isArray(refreshed) ? refreshed : [];
  const refreshedCategories = attachCurrentRates(rawRefreshedCategories, await getAllAdminMaterials(api));
  const categoryByCode = indexByCode(refreshedCategories);
  const refreshedProducts = indexByCode(flattenAdminCatalog(refreshedCategories));
  const uploadTargets = [];
  for (const group of proposal.groups) {
    const cat = categoryByCode.get(group.code) || (group.legacyCodes || []).map(code => categoryByCode.get(code)).find(Boolean);
    if (cat && !cat.iconUrl) uploadTargets.push({ type: 'CATEGORY', id: String(cat.id || cat._id), updatedAt: cat.updatedAt, key: group.imageKey });
  }
  for (const entry of proposal.products) {
    const record = refreshedProducts.get(entry.product.code);
    const plannedProduct = plan.products.find(item => item.code === entry.product.code);
    if (record && plannedProduct?.action !== 'blocked' && !record.imageUrl) uploadTargets.push({ type: 'MATERIAL', id: String(record.id || record._id), updatedAt: record.updatedAt, key: entry.product.imageKey });
  }
  report.cloudinary.plannedUploads = uploadTargets.length;
  for (const target of uploadTargets) {
    const asset = imageByKey.get(target.key);
    if (!asset || !fs.existsSync(asset.file)) throw new Error(`Missing local image asset ${target.key}. Import can be safely rerun; no existing image was overwritten.`);
    const targetDto = { targetType: target.type, targetId: target.id, expectedUpdatedAt: new Date(target.updatedAt).toISOString() };
    const signed = await api.post('/admin/catalog/images/sign', targetDto);
    const form = new FormData();
    form.append('file', new Blob([fs.readFileSync(asset.file)], { type: 'image/webp' }), path.basename(asset.file));
    form.append('api_key', signed.apiKey); form.append('timestamp', String(signed.timestamp)); form.append('folder', signed.folder);
    form.append('public_id', signed.publicId); form.append('allowed_formats', signed.allowedFormats); form.append('signature', signed.signature);
    const cloudResponse = await fetch(signed.uploadUrl, { method: 'POST', body: form, signal: AbortSignal.timeout(60000) });
    const uploaded = await cloudResponse.json().catch(() => null);
    if (!cloudResponse.ok) throw new Error(`Cloudinary upload failed for ${target.key}: ${uploaded?.error?.message || cloudResponse.status}.`);
    await api.post('/admin/catalog/images/commit', {
      ...targetDto, publicId: uploaded.public_id, version: uploaded.version, signature: uploaded.signature,
      secureUrl: uploaded.secure_url, resourceType: uploaded.resource_type, format: uploaded.format,
      bytes: uploaded.bytes, width: uploaded.width, height: uploaded.height,
    });
    report.cloudinary.uploaded += 1;
  }

  let publishedRates = 0;
  let preservedRates = 0;
  let skippedInactiveRates = 0;
  for (const row of rates) {
    const product = refreshedProducts.get(String(row.productCode || '').toUpperCase());
    if (!product) throw new Error(`Approved rate references unknown product code ${row.productCode}.`);
    const model = row.pricingModel || product.pricingModel || 'FIXED_PER_KG';
    const current = product.activeRate || null;
    const planned = plan.products.find(item => item.code.toUpperCase() === String(row.productCode || '').toUpperCase());
    if (product.isActive === false || product.archivedAt || planned?.preserveArchive) { skippedInactiveRates += 1; continue; }
    if (current && row.replaceExistingRate !== true) { preservedRates += 1; continue; }
    const dto = {
      productId: String(product.id || product._id), expectedRateId: current?.id,
      pricingModel: model, reason: `Approved initial catalog rate set (${args.approvalRef})`,
    };
    if (model === 'FIXED_PER_KG') {
      dto.ratePerKg = Math.round(Number(row.proposedRateRupees) * 100);
      if (Number.isFinite(Number(row.minimumRupees)) && Number.isFinite(Number(row.maximumRupees))) {
        dto.indicativeMinPerKgPaise = Math.round(Number(row.minimumRupees) * 100);
        dto.indicativeMaxPerKgPaise = Math.round(Number(row.maximumRupees) * 100);
      }
    } else if (model === 'RANGE_PER_PIECE') {
      dto.minimumPerPiece = Math.round(Number(row.minimumRupees) * 100);
      dto.maximumPerPiece = Math.round(Number(row.maximumRupees) * 100);
    } else {
      dto.ratePerPiece = Math.round(Number(row.proposedRateRupees) * 100);
    }
    await api.post('/admin/catalog/rates/publish', dto);
    publishedRates += 1;
  }
  report.rates = { approvedRows: rates.length, published: publishedRates, preservedExisting: preservedRates, inactiveSkipped: skippedInactiveRates };
  report.result = 'Catalog API records and missing images imported. Existing names, active rates, images, historical records, and PCS operational gates were not modified.';
  console.log(JSON.stringify(report, null, 2));
}

if (require.main === module) main().catch(error => { console.error(error.message); process.exitCode = 1; });
module.exports = { parseArgs, loopbackUrl, flattenAdminCatalog, indexByCode, planImport };
