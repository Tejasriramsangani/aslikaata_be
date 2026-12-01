var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __metadata = (this && this.__metadata) || function (k, v) {
    if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
};
var __param = (this && this.__param) || function (paramIndex, decorator) {
    return function (target, key) { decorator(target, key, paramIndex); }
};
var MarketRatesService_1;
import { BadRequestException, Injectable, Logger, NotFoundException, } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { InjectModel } from '@nestjs/mongoose';
import { Model, isValidObjectId } from 'mongoose';
import { MarketRate } from './schemas/market-rate.schema.js';
import { MarketRateFeedProvider } from './providers/market-rate-feed.provider.js';
import { CatalogService, DEFAULT_CATALOG_SEED, SYSTEM_USER_ID, } from '../catalog/catalog.service.js';
import { ScrapCategory } from '../catalog/schemas/scrap-category.schema.js';
import { ScrapProduct } from '../catalog/schemas/scrap-product.schema.js';
import { ScrapRate } from '../catalog/schemas/scrap-rate.schema.js';
export const MARKET = { key: 'VIJAYAWADA', label: 'Vijayawada, Andhra Pradesh' };
const DEFAULT_DISCOUNT_PERCENT = 10;
const MIN_RATE_PAISE = 50;
const EXTRA_MARKET_ITEMS = [
    { code: 'CAR_BODY', name: 'Car Body / MS Scrap', categoryCode: 'METAL', categoryName: 'Metal' },
    { code: 'RADIATOR', name: 'Radiator (Copper/Brass)', categoryCode: 'METAL', categoryName: 'Metal' },
    { code: 'AC_COMPRESSOR', name: 'AC Compressor', categoryCode: 'METAL', categoryName: 'Metal' },
    { code: 'TIN', name: 'Tin', categoryCode: 'METAL', categoryName: 'Metal' },
    { code: 'CATALYTIC_CONVERTER', name: 'Catalytic Converter', categoryCode: 'METAL', categoryName: 'Metal' },
    { code: 'INVERTER_BATTERY', name: 'Inverter Battery', categoryCode: 'E_WASTE', categoryName: 'E-Waste' },
    { code: 'UPS_BATTERY', name: 'UPS Battery', categoryCode: 'E_WASTE', categoryName: 'E-Waste' },
    { code: 'TWO_WHEELER_BATTERY', name: 'Two Wheeler Battery', categoryCode: 'E_WASTE', categoryName: 'E-Waste' },
    { code: 'LITHIUM_ION_BATTERY', name: 'Lithium Ion Battery', categoryCode: 'E_WASTE', categoryName: 'E-Waste' },
];
const CATEGORY_EMOJI = Object.fromEntries(DEFAULT_CATALOG_SEED.map((g) => [g.category.code, g.category.emoji]));
const toRupees = (paise) => Number(((paise || 0) / 100).toFixed(2));
const slugCode = (name) => name
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
function priceFromBenchmark(benchmarkPaise, marginType, delta) {
    const raw = marginType.toUpperCase().startsWith('PERCENT')
        ? benchmarkPaise * (1 + delta / 100)
        : benchmarkPaise + delta;
    return Math.max(MIN_RATE_PAISE, Math.round(raw));
}
function describeMargin(marginType, delta) {
    if (!delta)
        return 'No margin';
    const sign = delta < 0 ? '−' : '+';
    return marginType.toUpperCase().startsWith('PERCENT')
        ? `${sign}${Math.abs(delta).toFixed(1).replace(/\.0$/, '')}%`
        : `${sign}₹${(Math.abs(delta) / 100).toFixed(2)}`;
}
let MarketRatesService = MarketRatesService_1 = class MarketRatesService {
    marketModel;
    categoryModel;
    productModel;
    rateModel;
    catalogService;
    feed;
    logger = new Logger(MarketRatesService_1.name);
    lastRefresh = null;
    constructor(marketModel, categoryModel, productModel, rateModel, catalogService, feed) {
        this.marketModel = marketModel;
        this.categoryModel = categoryModel;
        this.productModel = productModel;
        this.rateModel = rateModel;
        this.catalogService = catalogService;
        this.feed = feed;
    }
    async onModuleInit() {
        try {
            const created = await this.ensureSeed();
            if (created > 0)
                this.logger.log(`Seeded ${created} ${MARKET.label} market rate rows`);
        }
        catch (err) {
            this.logger.warn(`Market rate seed deferred: ${err.message}`);
        }
    }
    async ensureSeed() {
        const seedRows = [
            ...DEFAULT_CATALOG_SEED.flatMap((group) => group.products.map((p) => ({
                code: p.code,
                name: p.name,
                categoryCode: group.category.code,
                categoryName: group.category.name,
                ratePerKgPaise: p.ratePaise,
            }))),
            ...EXTRA_MARKET_ITEMS.map((i) => ({ ...i, ratePerKgPaise: 0 })),
        ];
        let created = 0;
        for (const row of seedRows) {
            const result = await this.marketModel.updateOne({ marketKey: MARKET.key, code: row.code }, { $setOnInsert: { ...row, marketKey: MARKET.key, source: 'SEED', rateUpdatedAt: null } }, { upsert: true });
            if (result.upsertedCount)
                created += 1;
        }
        return created;
    }
    async list(opts = {}) {
        const [rows, products, categories, activeRates] = await Promise.all([
            this.marketModel.find({ marketKey: MARKET.key }).lean(),
            this.productModel.find().lean(),
            this.categoryModel.find().lean(),
            this.rateModel.find({ effectiveTo: null }).lean(),
        ]);
        const productByCode = new Map(products.map((p) => [String(p.code).toUpperCase(), p]));
        const categoryById = new Map(categories.map((c) => [String(c._id), c]));
        const rateByProduct = new Map(activeRates.map((r) => [String(r.productId), r]));
        const q = (opts.search || '').trim().toLowerCase();
        const searched = rows.filter((r) => !q ||
            r.name.toLowerCase().includes(q) ||
            r.code.toLowerCase().includes(q) ||
            r.categoryName.toLowerCase().includes(q));
        const mapped = searched.map((r) => {
            const product = productByCode.get(r.code);
            const category = product ? categoryById.get(String(product.categoryId)) : undefined;
            const enabled = Boolean(product?.isActive !== false && product && category?.isActive !== false);
            const active = product ? rateByProduct.get(String(product._id)) : undefined;
            const hasBenchmark = Boolean(active?.marketBenchmarkRate && active.marketBenchmarkRate > 0);
            const changePct = r.previousRatePerKgPaise > 0 && r.ratePerKgPaise > 0
                ? Number((((r.ratePerKgPaise - r.previousRatePerKgPaise) / r.previousRatePerKgPaise) * 100).toFixed(1))
                : null;
            return {
                id: String(r._id),
                code: r.code,
                name: r.name,
                categoryCode: r.categoryCode,
                categoryName: r.categoryName,
                marketRatePerKg: toRupees(r.ratePerKgPaise),
                previousRatePerKg: r.previousRatePerKgPaise ? toRupees(r.previousRatePerKgPaise) : null,
                changePct,
                source: r.source,
                updatedAt: r.rateUpdatedAt ?? null,
                enabled,
                productId: product ? String(product._id) : null,
                customerRatePerKg: enabled && active ? toRupees(active.ratePerKg) : null,
                margin: enabled && active
                    ? {
                        type: active.marginType || 'FLAT',
                        value: active.marginDelta || 0,
                        label: hasBenchmark
                            ? describeMargin(active.marginType || 'FLAT', active.marginDelta || 0)
                            : 'Not set',
                    }
                    : null,
            };
        });
        const pillMap = new Map();
        for (const item of mapped) {
            const pill = pillMap.get(item.categoryCode) ?? {
                code: item.categoryCode,
                name: item.categoryName,
                count: 0,
                enabledCount: 0,
            };
            pill.count += 1;
            if (item.enabled)
                pill.enabledCount += 1;
            pillMap.set(item.categoryCode, pill);
        }
        const filtered = opts.category
            ? mapped.filter((i) => i.categoryCode === opts.category.toUpperCase())
            : mapped;
        filtered.sort((a, b) => Number(b.enabled) - Number(a.enabled) ||
            a.categoryName.localeCompare(b.categoryName) ||
            a.name.localeCompare(b.name));
        return {
            market: MARKET,
            feed: {
                configured: this.feed.isConfigured(),
                lastRefresh: this.lastRefresh,
            },
            categories: Array.from(pillMap.values()).sort((a, b) => a.name.localeCompare(b.name)),
            totals: {
                items: mapped.length,
                enabled: mapped.filter((i) => i.enabled).length,
            },
            items: filtered,
        };
    }
    async updateRate(id, ratePerKgRupees, userId) {
        const market = await this.getOrThrow(id);
        const paise = Math.round(ratePerKgRupees * 100);
        if (paise !== market.ratePerKgPaise) {
            market.previousRatePerKgPaise = market.ratePerKgPaise;
            market.ratePerKgPaise = paise;
        }
        market.source = 'MANUAL';
        market.rateUpdatedAt = new Date();
        await market.save();
        const product = await this.productModel.findOne({ code: market.code });
        if (product?.isActive && paise > 0) {
            await this.applyBenchmark(product, paise, userId, DEFAULT_DISCOUNT_PERCENT);
        }
        return this.itemByCode(market.code);
    }
    async enable(id, userId, discountPercent) {
        const market = await this.getOrThrow(id);
        if (market.ratePerKgPaise <= 0) {
            throw new BadRequestException(`Set a market rate for ${market.name} before enabling it for customers.`);
        }
        const category = await this.ensureCategory(market.categoryCode, market.categoryName);
        let product = await this.productModel.findOne({ code: market.code });
        if (!product) {
            product = await this.productModel.create({
                categoryId: category._id.toString(),
                name: market.name,
                code: market.code,
                isActive: true,
            });
        }
        else {
            if (!product.isActive) {
                product.isActive = true;
                await product.save();
            }
            const ownCategory = await this.categoryModel.findById(product.categoryId);
            if (ownCategory && !ownCategory.isActive) {
                ownCategory.isActive = true;
                await ownCategory.save();
            }
        }
        await this.applyBenchmark(product, market.ratePerKgPaise, userId, discountPercent ?? DEFAULT_DISCOUNT_PERCENT);
        return this.itemByCode(market.code);
    }
    async disable(id) {
        const market = await this.getOrThrow(id);
        const product = await this.productModel.findOne({ code: market.code });
        if (product && product.isActive) {
            product.isActive = false;
            await product.save();
        }
        return this.itemByCode(market.code);
    }
    async refreshFromFeed(userId) {
        if (!this.feed.isConfigured()) {
            throw new BadRequestException('No live rate feed is configured. Set MARKET_RATES_FEED_URL on the backend, or edit market rates manually.');
        }
        try {
            const items = await this.feed.fetchRates();
            const categories = await this.categoryModel.find().lean();
            let created = 0;
            let updated = 0;
            let repriced = 0;
            for (const item of items) {
                const code = (item.code ? item.code.trim().toUpperCase() : slugCode(item.name)) || slugCode(item.name);
                const paise = Math.round(item.ratePerKg * 100);
                let market = await this.marketModel.findOne({ marketKey: MARKET.key, code });
                if (!market) {
                    const wanted = (item.category || '').trim().toLowerCase();
                    const cat = categories.find((c) => c.name.toLowerCase() === wanted || c.code.toLowerCase() === wanted) ??
                        categories.find((c) => c.code === 'OTHERS');
                    market = await this.marketModel.create({
                        marketKey: MARKET.key,
                        code,
                        name: item.name,
                        categoryCode: cat?.code ?? 'OTHERS',
                        categoryName: cat?.name ?? 'Others',
                        ratePerKgPaise: paise,
                        source: 'FEED',
                        rateUpdatedAt: new Date(),
                    });
                    created += 1;
                }
                else if (market.ratePerKgPaise !== paise) {
                    market.previousRatePerKgPaise = market.ratePerKgPaise;
                    market.ratePerKgPaise = paise;
                    market.source = 'FEED';
                    market.rateUpdatedAt = new Date();
                    await market.save();
                    updated += 1;
                }
                const product = await this.productModel.findOne({ code });
                if (product?.isActive && (await this.applyBenchmark(product, paise, userId, DEFAULT_DISCOUNT_PERCENT))) {
                    repriced += 1;
                }
            }
            const message = `Feed synced: ${items.length} rows, ${created} new, ${updated} changed, ${repriced} customer rates updated`;
            this.lastRefresh = { at: new Date(), ok: true, message };
            this.logger.log(message);
            return { success: true, message, created, updated, repriced };
        }
        catch (err) {
            this.lastRefresh = { at: new Date(), ok: false, message: err.message };
            this.logger.error(`Market rate feed sync failed: ${err.message}`);
            throw new BadRequestException(`Live feed sync failed: ${err.message}`);
        }
    }
    async scheduledRefresh() {
        if (!this.feed.isConfigured())
            return;
        try {
            await this.refreshFromFeed(SYSTEM_USER_ID);
        }
        catch {
        }
    }
    async getOrThrow(id) {
        const market = isValidObjectId(id) ? await this.marketModel.findById(id) : null;
        if (!market)
            throw new NotFoundException('Market rate not found');
        return market;
    }
    async itemByCode(code) {
        const { items } = await this.list();
        return items.find((i) => i.code === code) ?? null;
    }
    async ensureCategory(code, name) {
        let category = await this.categoryModel.findOne({ code });
        if (!category) {
            const last = await this.categoryModel.findOne().sort({ displayOrder: -1 }).lean();
            category = await this.categoryModel.create({
                name,
                code,
                emoji: CATEGORY_EMOJI[code] || '📦',
                displayOrder: (last?.displayOrder ?? 0) + 1,
                isActive: true,
            });
        }
        else if (!category.isActive) {
            category.isActive = true;
            await category.save();
        }
        return category;
    }
    async applyBenchmark(product, benchmarkPaise, userId, discountPercent) {
        const active = await this.rateModel
            .findOne({ productId: product._id.toString(), effectiveTo: null })
            .sort({ effectiveFrom: -1 });
        let marginType;
        let delta;
        let ratePaise;
        if (active && (active.marketBenchmarkRate ?? 0) > 0) {
            marginType = active.marginType || 'FLAT';
            delta = active.marginDelta ?? 0;
            ratePaise = priceFromBenchmark(benchmarkPaise, marginType, delta);
            if (active.ratePerKg === ratePaise && active.marketBenchmarkRate === benchmarkPaise)
                return false;
        }
        else if (active) {
            marginType = 'FLAT';
            delta = active.ratePerKg - benchmarkPaise;
            ratePaise = active.ratePerKg;
        }
        else {
            marginType = 'PERCENTAGE';
            delta = -Math.abs(discountPercent);
            ratePaise = priceFromBenchmark(benchmarkPaise, marginType, delta);
        }
        await this.catalogService.setProductRate({
            productId: product._id.toString(),
            expectedRateId: active?._id?.toString(),
            pricingUnit: 'KG',
            ratePerKg: ratePaise,
            marketBenchmarkRate: benchmarkPaise,
            marginDelta: delta,
            marginType,
        }, isValidObjectId(userId) ? userId : SYSTEM_USER_ID);
        return true;
    }
};
__decorate([
    Cron(CronExpression.EVERY_HOUR),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", Promise)
], MarketRatesService.prototype, "scheduledRefresh", null);
MarketRatesService = MarketRatesService_1 = __decorate([
    Injectable(),
    __param(0, InjectModel(MarketRate.name)),
    __param(1, InjectModel(ScrapCategory.name)),
    __param(2, InjectModel(ScrapProduct.name)),
    __param(3, InjectModel(ScrapRate.name)),
    __metadata("design:paramtypes", [Model,
        Model,
        Model,
        Model,
        CatalogService,
        MarketRateFeedProvider])
], MarketRatesService);
export { MarketRatesService };
//# sourceMappingURL=market-rates.service.js.map