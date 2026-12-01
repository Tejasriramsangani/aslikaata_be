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
var CatalogService_1;
import { Injectable, NotFoundException, BadRequestException, ConflictException, Logger, ServiceUnavailableException, } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types, isValidObjectId } from 'mongoose';
import { ScrapCategory } from './schemas/scrap-category.schema.js';
import { ScrapProduct } from './schemas/scrap-product.schema.js';
import { ScrapRate } from './schemas/scrap-rate.schema.js';
import { TimeSlot } from './schemas/time-slot.schema.js';
import { WeightRange } from './schemas/weight-range.schema.js';
import { DEFAULT_WEIGHT_RANGES } from './default-weight-ranges.js';
import { visibleCustomerRanges } from './customer-weight-visibility.js';
import { AppSetting } from '../routing/schemas/app-setting.schema.js';
import { TransactionRunner } from '../../common/database/transaction-runner.js';
import { AuditLog } from '../../common/audit/audit-log.schema.js';
import { isCloudinaryConfigured, MAX_CATALOG_IMAGE_MB, destroyCatalogImage, signCatalogImageUpload, verifyCatalogImageUpload, } from '../../common/utils/cloudinary.util.js';
const DEFAULT_BULK_LIMIT_KG = 0;
export const SYSTEM_USER_ID = '000000000000000000000001';
export const DEFAULT_CATALOG_SEED = [
    {
        category: { name: 'Paper', code: 'PAPER', displayOrder: 1, emoji: '📄' },
        products: [
            { name: 'Newspaper', code: 'NEWSPAPER', ratePaise: 1400 },
            { name: 'Cardboard / Carton', code: 'CARDBOARD', ratePaise: 900 },
            { name: 'White Office Paper', code: 'WHITE_PAPER', ratePaise: 1200 },
            { name: 'Magazines & Books', code: 'MAGAZINES', ratePaise: 1000 },
        ],
    },
    {
        category: { name: 'Metal', code: 'METAL', displayOrder: 2, emoji: '⚙️' },
        products: [
            { name: 'Iron / Loha', code: 'IRON', ratePaise: 2800 },
            { name: 'Copper / Tamba', code: 'COPPER', ratePaise: 65000 },
            { name: 'Brass / Peetal', code: 'BRASS', ratePaise: 42000 },
            { name: 'Aluminium', code: 'ALUMINIUM', ratePaise: 14000 },
            { name: 'Stainless Steel', code: 'STEEL', ratePaise: 4500 },
        ],
    },
    {
        category: { name: 'Plastic', code: 'PLASTIC', displayOrder: 3, emoji: '🍾' },
        products: [
            { name: 'PET Bottles', code: 'PET_BOTTLE', ratePaise: 1500 },
            { name: 'Hard Plastic', code: 'HARD_PLASTIC', ratePaise: 1200 },
            { name: 'Polythene & Soft Plastic', code: 'SOFT_PLASTIC', ratePaise: 600 },
        ],
    },
    {
        category: { name: 'E-Waste', code: 'E_WASTE', displayOrder: 4, emoji: '💻' },
        products: [
            { name: 'E-Waste / Electronics', code: 'ELECTRONICS', ratePaise: 3000 },
            { name: 'Lead Acid Batteries', code: 'BATTERY', ratePaise: 8000 },
        ],
    },
    {
        category: { name: 'Rubber', code: 'RUBBER', displayOrder: 5, emoji: '🛞' },
        products: [
            { name: 'Tyres & Tubes', code: 'TYRES', ratePaise: 500 },
            { name: 'General Rubber', code: 'GEN_RUBBER', ratePaise: 400 },
        ],
    },
    {
        category: { name: 'Others', code: 'OTHERS', displayOrder: 6, emoji: '📦' },
        products: [
            { name: 'Beer / Glass Bottles', code: 'GLASS_BOTTLES', ratePaise: 250 },
            { name: 'Mixed Scrap', code: 'MIXED_SCRAP', ratePaise: 300 },
        ],
    },
];
let CatalogService = CatalogService_1 = class CatalogService {
    categoryModel;
    productModel;
    rateModel;
    slotModel;
    weightRangeModel;
    appSettingModel;
    transactionRunner;
    auditLogModel;
    logger = new Logger(CatalogService_1.name);
    constructor(categoryModel, productModel, rateModel, slotModel, weightRangeModel, appSettingModel, transactionRunner, auditLogModel) {
        this.categoryModel = categoryModel;
        this.productModel = productModel;
        this.rateModel = rateModel;
        this.slotModel = slotModel;
        this.weightRangeModel = weightRangeModel;
        this.appSettingModel = appSettingModel;
        this.transactionRunner = transactionRunner;
        this.auditLogModel = auditLogModel;
    }
    async recordCatalogAudit(action, resource, resourceId, actorId, metadata, session) {
        if (!this.auditLogModel)
            return;
        await this.auditLogModel.create([{
                actorId,
                actorRole: 'ADMIN',
                action,
                resource,
                resourceId,
                metadata,
            }], { session });
    }
    getCatalogImageConfig() {
        return {
            enabled: isCloudinaryConfigured(),
            provider: isCloudinaryConfigured() ? 'CLOUDINARY' : null,
            maxMb: MAX_CATALOG_IMAGE_MB,
            acceptedMimeTypes: ['image/png', 'image/jpeg', 'image/webp'],
        };
    }
    async assertCatalogImageTarget(dto) {
        const model = dto.targetType === 'CATEGORY' ? this.categoryModel : this.productModel;
        const record = await model.findById(dto.targetId).select('updatedAt').lean();
        if (!record)
            throw new NotFoundException(dto.targetType === 'CATEGORY' ? 'Category not found' : 'Material not found');
        if (!record.updatedAt || new Date(record.updatedAt).getTime() !== new Date(dto.expectedUpdatedAt).getTime()) {
            throw new ConflictException('Catalog record changed since it was loaded. Refresh and try again.');
        }
    }
    async signCatalogImage(dto) {
        await this.assertCatalogImageTarget(dto);
        const signed = signCatalogImageUpload(dto.targetType, dto.targetId);
        if (!signed)
            throw new ServiceUnavailableException('Catalog image publishing is disabled because durable storage is not configured.');
        return signed;
    }
    async cleanupRetiredCatalogImage(publicId) {
        if (!publicId)
            return;
        try {
            const [categoryReferences, productReferences] = await Promise.all([
                this.categoryModel.countDocuments({ 'iconAsset.publicId': publicId }),
                this.productModel.countDocuments({ 'imageAsset.publicId': publicId }),
            ]);
            if (categoryReferences + productReferences > 0)
                return;
            if (!await destroyCatalogImage(publicId))
                this.logger?.warn(`Deferred cleanup for retired catalog image ${publicId}`);
        }
        catch (error) {
            this.logger?.warn(`Deferred cleanup for retired catalog image ${publicId}: ${error?.message || 'unknown error'}`);
        }
    }
    async commitCatalogImage(dto, adminUserId) {
        const verified = verifyCatalogImageUpload(dto, dto.targetType, dto.targetId);
        if (!verified.valid)
            throw new BadRequestException(verified.reason);
        const expected = new Date(dto.expectedUpdatedAt);
        let outcome;
        try {
            outcome = await this.transactionRunner.runInTransaction(async (session) => {
                const isCategory = dto.targetType === 'CATEGORY';
                const model = isCategory ? this.categoryModel : this.productModel;
                const current = await model.findById(dto.targetId).session(session);
                if (!current)
                    throw new NotFoundException(isCategory ? 'Category not found' : 'Material not found');
                if (!current.updatedAt || new Date(current.updatedAt).getTime() !== expected.getTime()) {
                    throw new ConflictException('Catalog record changed since upload began. The previous image remains published.');
                }
                const previousUrl = isCategory ? current.iconUrl : current.imageUrl;
                const previousAsset = isCategory ? current.iconAsset : current.imageAsset;
                const fields = isCategory
                    ? { iconUrl: dto.secureUrl, iconAsset: verified.asset }
                    : { imageUrl: dto.secureUrl, imageAsset: verified.asset };
                const updated = await model.findOneAndUpdate({ _id: dto.targetId, updatedAt: expected }, { $set: fields }, { new: true, runValidators: true, session });
                if (!updated)
                    throw new ConflictException('Catalog record changed since upload began. The previous image remains published.');
                await this.recordCatalogAudit(isCategory ? 'SCRAP_CATEGORY_IMAGE_CHANGED' : 'SCRAP_MATERIAL_IMAGE_CHANGED', isCategory ? 'scrapcategories' : 'scrapproducts', dto.targetId, adminUserId, { previousUrl, previousAsset: previousAsset || null, nextUrl: dto.secureUrl, nextAsset: verified.asset }, session);
                return { updated, retiredPublicId: previousAsset?.publicId };
            });
        }
        catch (error) {
            await this.cleanupRetiredCatalogImage(verified.asset.publicId);
            throw error;
        }
        await this.cleanupRetiredCatalogImage(outcome.retiredPublicId);
        return outcome.updated;
    }
    async removeCatalogImage(dto, adminUserId) {
        const expected = new Date(dto.expectedUpdatedAt);
        const outcome = await this.transactionRunner.runInTransaction(async (session) => {
            const isCategory = dto.targetType === 'CATEGORY';
            const model = isCategory ? this.categoryModel : this.productModel;
            const current = await model.findById(dto.targetId).session(session);
            if (!current)
                throw new NotFoundException(isCategory ? 'Category not found' : 'Material not found');
            if (!current.updatedAt || new Date(current.updatedAt).getTime() !== expected.getTime()) {
                throw new ConflictException('Catalog record changed since it was loaded. The image was not removed.');
            }
            const previousUrl = isCategory ? current.iconUrl : current.imageUrl;
            const previousAsset = isCategory ? current.iconAsset : current.imageAsset;
            const fields = isCategory ? { iconUrl: null, iconAsset: null } : { imageUrl: null, imageAsset: null };
            const updated = await model.findOneAndUpdate({ _id: dto.targetId, updatedAt: expected }, { $set: fields }, { new: true, runValidators: true, session });
            if (!updated)
                throw new ConflictException('Catalog record changed since it was loaded. The image was not removed.');
            await this.recordCatalogAudit(isCategory ? 'SCRAP_CATEGORY_IMAGE_REMOVED' : 'SCRAP_MATERIAL_IMAGE_REMOVED', isCategory ? 'scrapcategories' : 'scrapproducts', dto.targetId, adminUserId, { previousUrl, previousAsset: previousAsset || null, cleanupRequestedAfterCommit: true }, session);
            return { updated, retiredPublicId: previousAsset?.publicId };
        });
        await this.cleanupRetiredCatalogImage(outcome.retiredPublicId);
        return outcome.updated;
    }
    async onModuleInit() {
        try {
            const count = await this.categoryModel.countDocuments();
            if (count === 0) {
                this.logger.log('Catalog empty on boot. Seeding default scrap catalog...');
            }
            else {
                this.logger.log('Verifying default catalog on boot (top-up missing entries)...');
            }
            const message = await this.ensureDefaultCatalog('system_bootstrap');
            this.logger.log(message);
        }
        catch (err) {
            this.logger.warn(`Catalog auto-seed deferred: ${err.message}`);
        }
    }
    async ensureWeightRangesAndSlots() {
        await this.weightRangeModel.updateMany({ $or: [{ isActive: { $exists: false } }, { isActive: null }] }, { $set: { isActive: true } });
        await this.slotModel.updateMany({ $or: [{ isActive: { $exists: false } }, { isActive: null }] }, { $set: { isActive: true } });
        const [rangeCount, slotCount] = await Promise.all([
            this.weightRangeModel.countDocuments(),
            this.slotModel.countDocuments(),
        ]);
        if (rangeCount === 0) {
            const ranges = DEFAULT_WEIGHT_RANGES;
            await this.weightRangeModel.insertMany(ranges);
            this.logger.log(`Seeded ${ranges.length} default weight ranges`);
        }
        if (slotCount === 0) {
            const slots = [
                { startTime: '09:00', endTime: '11:00', displayLabel: '9:00 AM – 11:00 AM', maxPickups: 15, displayOrder: 1, isActive: true },
                { startTime: '11:00', endTime: '13:00', displayLabel: '11:00 AM – 1:00 PM', maxPickups: 15, displayOrder: 2, isActive: true },
                { startTime: '13:00', endTime: '15:00', displayLabel: '1:00 PM – 3:00 PM', maxPickups: 15, displayOrder: 3, isActive: true },
                { startTime: '15:00', endTime: '17:00', displayLabel: '3:00 PM – 5:00 PM', maxPickups: 15, displayOrder: 4, isActive: true },
                { startTime: '17:00', endTime: '19:00', displayLabel: '5:00 PM – 7:00 PM', maxPickups: 15, displayOrder: 5, isActive: true },
                { startTime: '19:00', endTime: '20:00', displayLabel: '7:00 PM – 8:00 PM', maxPickups: 15, displayOrder: 6, isActive: true },
            ];
            await this.slotModel.insertMany(slots);
            this.logger.log(`Seeded ${slots.length} default time slots`);
        }
    }
    async createCategory(dto, adminUserId) {
        const existing = await this.categoryModel.findOne({ code: dto.code.toUpperCase() });
        if (existing) {
            throw new BadRequestException(`Category with code ${dto.code} already exists`);
        }
        return this.transactionRunner.runInTransaction(async (session) => {
            const [category] = await this.categoryModel.create([{
                    name: dto.name.trim(),
                    code: dto.code.toUpperCase(),
                    iconUrl: null,
                    emoji: dto.emoji || '',
                    displayOrder: dto.displayOrder || 0,
                    isActive: true,
                }], { session });
            await this.recordCatalogAudit('SCRAP_CATEGORY_CREATED', 'scrapcategories', category._id.toString(), adminUserId, {
                name: category.name, code: category.code, isActive: category.isActive,
            }, session);
            return category;
        });
    }
    async updateCategory(id, dto, adminUserId) {
        if (!isValidObjectId(id))
            throw new NotFoundException('Category not found');
        return this.transactionRunner.runInTransaction(async (session) => {
            const category = await this.categoryModel.findById(id).session(session);
            if (!category)
                throw new NotFoundException('Category not found');
            const previous = { name: category.name, iconUrl: category.iconUrl, emoji: category.emoji, displayOrder: category.displayOrder, isActive: category.isActive };
            const expected = new Date(dto.expectedUpdatedAt);
            if (!category.updatedAt || new Date(category.updatedAt).getTime() !== expected.getTime()) {
                throw new ConflictException('Category changed since it was loaded. Refresh and try again.');
            }
            const changes = {};
            if (dto.name !== undefined)
                changes.name = dto.name.trim();
            if (dto.emoji !== undefined)
                changes.emoji = dto.emoji;
            if (dto.displayOrder !== undefined)
                changes.displayOrder = dto.displayOrder;
            if (dto.isActive !== undefined)
                changes.isActive = dto.isActive;
            const updated = await this.categoryModel.findOneAndUpdate({ _id: id, updatedAt: expected }, { $set: changes }, { new: true, runValidators: true, session });
            if (!updated)
                throw new ConflictException('Category changed since it was loaded. Refresh and try again.');
            await this.recordCatalogAudit('SCRAP_CATEGORY_UPDATED', 'scrapcategories', id, adminUserId, {
                previous,
                next: { name: updated.name, iconUrl: updated.iconUrl, emoji: updated.emoji, displayOrder: updated.displayOrder, isActive: updated.isActive },
            }, session);
            return updated;
        });
    }
    async updateProduct(id, dto, adminUserId) {
        if (!isValidObjectId(id))
            throw new NotFoundException('Product not found');
        return this.transactionRunner.runInTransaction(async (session) => {
            const product = await this.productModel.findById(id).session(session);
            if (!product)
                throw new NotFoundException('Product not found');
            const previous = { name: product.name, description: product.description, imageUrl: product.imageUrl, emoji: product.emoji, isActive: product.isActive };
            const expected = new Date(dto.expectedUpdatedAt);
            if (!product.updatedAt || new Date(product.updatedAt).getTime() !== expected.getTime()) {
                throw new ConflictException('Material changed since it was loaded. Refresh and try again.');
            }
            const changes = {};
            if (dto.name !== undefined)
                changes.name = dto.name.trim();
            if (dto.description !== undefined)
                changes.description = dto.description;
            if (dto.emoji !== undefined)
                changes.emoji = dto.emoji;
            if (dto.isActive !== undefined)
                changes.isActive = dto.isActive;
            const updated = await this.productModel.findOneAndUpdate({ _id: id, updatedAt: expected }, { $set: changes }, { new: true, runValidators: true, session });
            if (!updated)
                throw new ConflictException('Material changed since it was loaded. Refresh and try again.');
            await this.recordCatalogAudit('SCRAP_MATERIAL_UPDATED', 'scrapproducts', id, adminUserId, {
                previous,
                next: { name: updated.name, description: updated.description, imageUrl: updated.imageUrl, emoji: updated.emoji, isActive: updated.isActive },
            }, session);
            return updated;
        });
    }
    async listCategories(activeOnly = true) {
        const filter = activeOnly ? { isActive: true } : {};
        return this.categoryModel.find(filter).sort({ displayOrder: 1, name: 1 });
    }
    async createProduct(dto, adminUserId) {
        const category = await this.categoryModel.findById(dto.categoryId);
        if (!category) {
            throw new NotFoundException('Category not found');
        }
        const existing = await this.productModel.findOne({ code: dto.code.toUpperCase() });
        if (existing) {
            throw new BadRequestException(`Product with code ${dto.code} already exists`);
        }
        return this.transactionRunner.runInTransaction(async (session) => {
            const [product] = await this.productModel.create([{
                    categoryId: dto.categoryId,
                    name: dto.name.trim(),
                    code: dto.code.toUpperCase(),
                    description: dto.description || '',
                    imageUrl: null,
                    isActive: true,
                }], { session });
            await this.recordCatalogAudit('SCRAP_MATERIAL_CREATED', 'scrapproducts', product._id.toString(), adminUserId, {
                categoryId: dto.categoryId, name: product.name, code: product.code, isActive: product.isActive,
            }, session);
            return product;
        });
    }
    async listProducts(categoryId, activeOnly = true) {
        const filter = activeOnly ? { isActive: true } : {};
        if (activeOnly) {
            const activeCategoryIds = await this.categoryModel.distinct('_id', { isActive: true });
            filter.categoryId = { $in: activeCategoryIds };
        }
        if (categoryId && !activeOnly) {
            filter.categoryId = categoryId;
        }
        else if (categoryId) {
            filter.categoryId = { $eq: categoryId, $in: filter.categoryId.$in };
        }
        return this.productModel.find(filter).sort({ name: 1 });
    }
    async setProductRate(dto, adminUserId) {
        const product = await this.productModel.findById(dto.productId);
        if (!product) {
            throw new NotFoundException('Product not found');
        }
        const now = new Date();
        return this.transactionRunner.runInTransaction(async (session) => {
            const activeRate = await this.rateModel.findOne({
                productId: dto.productId,
                effectiveTo: null,
            }, null, { session });
            if (activeRate) {
                if (!dto.expectedRateId || activeRate._id.toString() !== dto.expectedRateId) {
                    throw new ConflictException('The active rate changed since it was loaded. Refresh and try again.');
                }
                if (activeRate.ratePerKg === dto.ratePerKg &&
                    (activeRate.marketBenchmarkRate ?? 0) === (dto.marketBenchmarkRate ?? 0) &&
                    (activeRate.marginDelta ?? 0) === (dto.marginDelta ?? 0) &&
                    (activeRate.marginType ?? 'FLAT') === (dto.marginType ?? 'FLAT')) {
                    throw new BadRequestException('Enter a changed rate or margin before saving.');
                }
                activeRate.effectiveTo = now;
                await activeRate.save({ session });
            }
            else if (dto.expectedRateId) {
                throw new ConflictException('The active rate changed since it was loaded. Refresh and try again.');
            }
            const [newRate] = await this.rateModel.create([
                {
                    productId: dto.productId,
                    ratePerKg: dto.ratePerKg,
                    marketBenchmarkRate: dto.marketBenchmarkRate,
                    marginDelta: dto.marginDelta,
                    marginType: dto.marginType,
                    effectiveFrom: now,
                    effectiveTo: null,
                    createdById: adminUserId,
                },
            ], { session });
            await this.recordCatalogAudit('SCRAP_RATE_CHANGED', 'scraprates', newRate._id.toString(), adminUserId, {
                productId: dto.productId,
                pricingUnit: 'KG',
                previous: activeRate ? { rateId: activeRate._id.toString(), ratePerKg: activeRate.ratePerKg } : null,
                next: { rateId: newRate._id.toString(), ratePerKg: newRate.ratePerKg },
            }, session);
            return newRate;
        });
    }
    async getActiveRateForProduct(productId) {
        const rate = await this.rateModel
            .findOne({
            productId,
            effectiveTo: null,
        })
            .sort({ effectiveFrom: -1 });
        if (!rate) {
            throw new NotFoundException(`No active rate configured for product ${productId}`);
        }
        return rate;
    }
    async getActiveRates() {
        return this.rateModel.find({ effectiveTo: null });
    }
    async getRateHistory(productId) {
        return this.rateModel.find({ productId }).sort({ effectiveFrom: -1 });
    }
    async getAdminRateHistory(productId, pageValue, limitValue) {
        if (!isValidObjectId(productId))
            throw new NotFoundException('Product not found');
        const page = Number(pageValue ?? '1');
        const limit = Number(limitValue ?? '15');
        if (!Number.isInteger(page) || page < 1 || page > 1000 || !Number.isInteger(limit) || limit < 1 || limit > 50) {
            throw new BadRequestException('Invalid rate history pagination.');
        }
        const [result] = await this.rateModel.aggregate([
            { $match: { productId: new Types.ObjectId(productId) } },
            { $lookup: { from: 'admincredentials', localField: 'createdById', foreignField: 'userId', as: 'admin' } },
            { $sort: { effectiveFrom: -1, _id: -1 } },
            { $facet: {
                    total: [{ $count: 'count' }],
                    items: [
                        { $skip: (page - 1) * limit }, { $limit: limit },
                        { $project: {
                                _id: 0, id: { $toString: '$_id' }, ratePerKgPaise: '$ratePerKg', pricingUnit: { $literal: 'KG' },
                                effectiveFrom: 1, effectiveTo: 1,
                                actor: {
                                    id: { $toString: '$createdById' },
                                    name: { $ifNull: [{ $arrayElemAt: ['$admin.name', 0] }, 'System or unavailable'] },
                                    role: { $ifNull: [{ $arrayElemAt: ['$admin.role', 0] }, 'SYSTEM'] },
                                },
                            } },
                    ],
                } },
        ]);
        return { items: result?.items ?? [], total: result?.total?.[0]?.count ?? 0, page, limit };
    }
    async listAdminMaterials(query) {
        const page = Number(query.page ?? '1');
        const limit = Number(query.limit ?? '15');
        if (!Number.isInteger(page) || page < 1 || page > 1000 || !Number.isInteger(limit) || limit < 1 || limit > 50) {
            throw new BadRequestException('Invalid material pagination.');
        }
        if ((query.q?.length ?? 0) > 80)
            throw new BadRequestException('Material search is too long.');
        if (query.status && !['ACTIVE', 'INACTIVE'].includes(query.status))
            throw new BadRequestException('Invalid material status.');
        if (query.categoryId && !isValidObjectId(query.categoryId))
            throw new BadRequestException('Invalid category filter.');
        if (query.sort && !['name', 'rate-high', 'rate-low', 'updated-newest'].includes(query.sort)) {
            throw new BadRequestException('Invalid material sort.');
        }
        const pipeline = [
            { $lookup: { from: 'scrapcategories', localField: 'categoryId', foreignField: '_id', as: 'category' } },
            { $unwind: '$category' },
            { $lookup: {
                    from: 'scraprates', let: { productId: '$_id' },
                    pipeline: [
                        { $match: { $expr: { $and: [{ $eq: ['$productId', '$$productId'] }, { $eq: ['$effectiveTo', null] }] } } },
                        { $sort: { effectiveFrom: -1, _id: -1 } }, { $limit: 1 },
                    ],
                    as: 'rates',
                } },
            { $set: {
                    activeRate: { $arrayElemAt: ['$rates', 0] },
                    effectiveActive: { $and: ['$isActive', '$category.isActive'] },
                } },
        ];
        if (query.categoryId)
            pipeline.push({ $match: { categoryId: new Types.ObjectId(query.categoryId) } });
        if (query.status)
            pipeline.push({ $match: { effectiveActive: query.status === 'ACTIVE' } });
        if (query.q?.trim()) {
            const escaped = query.q.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            pipeline.push({ $match: { $or: ['name', 'code', 'category.name', 'category.code'].map((field) => ({ [field]: { $regex: escaped, $options: 'i' } })) } });
        }
        const sort = query.sort === 'rate-high'
            ? { 'activeRate.ratePerKg': -1, name: 1, _id: 1 }
            : query.sort === 'rate-low'
                ? { 'activeRate.ratePerKg': 1, name: 1, _id: 1 }
                : query.sort === 'updated-newest'
                    ? { updatedAt: -1, _id: -1 }
                    : { name: 1, _id: 1 };
        pipeline.push({ $facet: {
                summary: [{ $group: {
                            _id: null,
                            total: { $sum: 1 },
                            active: { $sum: { $cond: ['$effectiveActive', 1, 0] } },
                            inactive: { $sum: { $cond: ['$effectiveActive', 0, 1] } },
                            unpriced: { $sum: { $cond: [{ $eq: [{ $type: '$activeRate._id' }, 'missing'] }, 1, 0] } },
                        } }],
                items: [
                    { $sort: sort }, { $skip: (page - 1) * limit }, { $limit: limit },
                    { $project: {
                            _id: 0, id: { $toString: '$_id' }, name: 1, code: 1, isActive: 1,
                            imageUrl: 1,
                            categoryId: { $toString: '$category._id' }, categoryName: '$category.name', categoryCode: '$category.code',
                            categoryActive: '$category.isActive', categoryUpdatedAt: '$category.updatedAt', categoryIconUrl: '$category.iconUrl',
                            pricingUnit: { $literal: 'KG' }, activeRateId: { $toString: '$activeRate._id' },
                            ratePerKgPaise: '$activeRate.ratePerKg', rateEffectiveFrom: '$activeRate.effectiveFrom',
                            updatedAt: 1,
                        } },
                ],
            } });
        const [result, categories] = await Promise.all([
            this.productModel.aggregate(pipeline),
            this.categoryModel.find({}).select('name code iconUrl isActive updatedAt displayOrder').sort({ displayOrder: 1, name: 1 }).limit(200).lean(),
        ]);
        const row = result?.[0];
        return {
            items: row?.items ?? [], total: row?.summary?.[0]?.total ?? 0, page, limit,
            summary: row?.summary?.[0] ?? { total: 0, active: 0, inactive: 0, unpriced: 0 },
            categories: categories.map((category) => ({
                id: String(category._id), name: category.name, code: category.code,
                iconUrl: category.iconUrl || null, isActive: category.isActive, updatedAt: category.updatedAt, displayOrder: category.displayOrder,
            })),
        };
    }
    async getFullCatalog() {
        const categories = await this.listCategories(true);
        const products = await this.listProducts(undefined, true);
        const activeRates = await this.getActiveRates();
        const rateMap = new Map();
        for (const rate of activeRates) {
            rateMap.set(rate.productId.toString(), rate);
        }
        return categories.map((cat) => {
            const catProducts = products
                .filter((p) => p.categoryId.toString() === cat._id.toString())
                .map((p) => {
                const rate = rateMap.get(p._id.toString());
                return {
                    id: p._id.toString(),
                    name: p.name,
                    code: p.code,
                    description: p.description,
                    imageUrl: p.imageUrl,
                    emoji: p.emoji || cat.emoji || '',
                    activeRate: rate
                        ? {
                            id: rate._id.toString(),
                            ratePerKgPaise: rate.ratePerKg,
                            ratePerKgRupees: (rate.ratePerKg / 100).toFixed(2),
                            effectiveFrom: rate.effectiveFrom,
                        }
                        : null,
                };
            });
            const pricedRates = catProducts
                .map((p) => p.activeRate?.ratePerKgPaise)
                .filter((r) => typeof r === 'number');
            const minRate = pricedRates.length ? Math.min(...pricedRates) : null;
            return {
                id: cat._id.toString(),
                name: cat.name,
                code: cat.code,
                iconUrl: cat.iconUrl,
                emoji: cat.emoji || '',
                startingRatePerKgPaise: minRate,
                startingRatePerKgRupees: minRate != null ? (minRate / 100).toFixed(2) : null,
                products: catProducts,
            };
        });
    }
    async getAdminCatalog() {
        const [categories, products, activeRates] = await Promise.all([
            this.listCategories(false),
            this.listProducts(undefined, false),
            this.getActiveRates(),
        ]);
        const rateMap = new Map();
        for (const rate of activeRates)
            rateMap.set(rate.productId.toString(), rate);
        return categories.map((cat) => ({
            id: cat._id.toString(),
            name: cat.name,
            code: cat.code,
            iconUrl: cat.iconUrl,
            emoji: cat.emoji || '',
            displayOrder: cat.displayOrder,
            isActive: cat.isActive,
            updatedAt: cat.updatedAt,
            products: products
                .filter((p) => p.categoryId.toString() === cat._id.toString())
                .map((p) => {
                const rate = rateMap.get(p._id.toString());
                return {
                    id: p._id.toString(),
                    name: p.name,
                    code: p.code,
                    description: p.description,
                    imageUrl: p.imageUrl,
                    emoji: p.emoji || '',
                    isActive: p.isActive,
                    updatedAt: p.updatedAt,
                    activeRate: rate
                        ? {
                            id: rate._id.toString(),
                            ratePerKgPaise: rate.ratePerKg,
                            marketBenchmarkRatePaise: rate.marketBenchmarkRate || 0,
                            marginDeltaPaise: rate.marginDelta || 0,
                            marginType: rate.marginType || 'FLAT',
                            effectiveFrom: rate.effectiveFrom,
                        }
                        : null,
                };
            }),
        }));
    }
    async createTimeSlot(dto) {
        const time = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
        if (!time.test(dto.startTime) || !time.test(dto.endTime) || dto.startTime >= dto.endTime)
            throw new BadRequestException('Enter a valid start and end time.');
        return this.transactionRunner.runInTransaction(async (session) => {
            if (!session)
                throw new ConflictException('A transaction is required');
            await this.appSettingModel.findOneAndUpdate({ key: 'slotConfigurationVersion' }, { $inc: { value: 1 } }, { upsert: true, session, returnDocument: 'after' });
            const overlap = await this.slotModel.findOne({ isActive: true, startTime: { $lt: dto.endTime }, endTime: { $gt: dto.startTime } }).session(session);
            if (overlap)
                throw new ConflictException('The slot overlaps an existing active slot.');
            const [created] = await this.slotModel.create([{
                    startTime: dto.startTime,
                    endTime: dto.endTime,
                    displayLabel: dto.displayLabel,
                    maxPickups: dto.maxPickups ?? 10,
                    displayOrder: dto.displayOrder ?? 0,
                    isActive: true,
                }], { session });
            return created;
        });
    }
    async listTimeSlots(activeOnly = true) {
        const filter = activeOnly ? { isActive: true } : {};
        return this.slotModel.find(filter).sort({ displayOrder: 1, startTime: 1 });
    }
    async createWeightRange(dto) {
        if (dto.maxGrams <= dto.minGrams) {
            throw new BadRequestException('maxGrams must be greater than minGrams');
        }
        return this.weightRangeModel.create({
            name: dto.name,
            displayLabel: dto.displayLabel,
            minGrams: dto.minGrams,
            maxGrams: dto.maxGrams,
            displayOrder: dto.displayOrder || 0,
            isActive: true,
        });
    }
    async updateWeightRange(id, dto) {
        const existing = await this.weightRangeModel.findById(id);
        if (!existing) {
            throw new NotFoundException(`Weight range ${id} not found`);
        }
        const nextMin = dto.minGrams ?? existing.minGrams;
        const nextMax = dto.maxGrams ?? existing.maxGrams;
        if (nextMax <= nextMin) {
            throw new BadRequestException('maxGrams must be greater than minGrams');
        }
        if (dto.name !== undefined)
            existing.name = dto.name;
        if (dto.displayLabel !== undefined)
            existing.displayLabel = dto.displayLabel;
        if (dto.minGrams !== undefined)
            existing.minGrams = dto.minGrams;
        if (dto.maxGrams !== undefined)
            existing.maxGrams = dto.maxGrams;
        if (dto.displayOrder !== undefined)
            existing.displayOrder = dto.displayOrder;
        if (dto.isActive !== undefined)
            existing.isActive = dto.isActive;
        await existing.save();
        return existing;
    }
    async deleteWeightRange(id) {
        const existing = await this.weightRangeModel.findById(id);
        if (!existing) {
            throw new NotFoundException(`Weight range ${id} not found`);
        }
        existing.isActive = false;
        await existing.save();
        return { success: true };
    }
    async listWeightRanges(activeOnly = true) {
        await this.ensureWeightRangesAndSlots();
        const filter = activeOnly ? { isActive: true } : {};
        return this.weightRangeModel.find(filter).sort({ displayOrder: 1, minGrams: 1 });
    }
    async migrateDefaultWeightRanges() {
        return this.transactionRunner.runInTransaction(async (session) => {
            if (!session)
                throw new ConflictException('A transaction is required');
            const marker = 'weightRangesSevenV1';
            const already = await this.appSettingModel.findOne({ key: marker }).session(session).lean();
            if (already?.value === true)
                return { migrated: false };
            const ranges = await this.weightRangeModel.find({ isActive: true }).session(session).lean();
            const legacy = ranges.find((r) => r.name === 'BULK' && r.minGrams === 50000 && r.maxGrams === 10000000);
            const firstFour = DEFAULT_WEIGHT_RANGES.slice(0, 4);
            if (!legacy || ranges.length !== 5 || firstFour.some((expected) => !ranges.some((r) => r.name === expected.name && r.minGrams === expected.minGrams && r.maxGrams === expected.maxGrams))) {
                throw new ConflictException('Catalog differs from the supported five-range configuration; review it before migrating.');
            }
            await this.appSettingModel.create([{ key: marker, value: true, description: 'Seven ranges enabled; legacy BULK remains available by ID' }], { session });
            await this.weightRangeModel.insertMany(DEFAULT_WEIGHT_RANGES.slice(4), { session });
            return { migrated: true };
        });
    }
    async getBulkLimitKg() {
        const setting = await this.appSettingModel.findOne({ key: 'bulkLimitKg' }).lean();
        const value = setting?.value;
        const n = typeof value === 'number' ? value : Number(value);
        return Number.isFinite(n) && n >= 0 ? n : DEFAULT_BULK_LIMIT_KG;
    }
    async getShowBulkRanges() {
        const setting = await this.appSettingModel.findOne({ key: 'showBulkRanges' }).lean();
        return setting?.value === true;
    }
    async listCustomerWeightRanges() {
        const [allRanges, bulkLimitKg, showBulk, migration] = await Promise.all([
            this.listWeightRanges(true),
            this.getBulkLimitKg(),
            this.getShowBulkRanges(),
            this.appSettingModel.findOne({ key: 'weightRangesSevenV1' }).lean(),
        ]);
        const ranges = visibleCustomerRanges(allRanges, showBulk, migration?.value === true);
        return {
            bulkLimitKg,
            ranges: ranges.map((r) => {
                const minKg = (r.minGrams || 0) / 1000;
                const maxKg = (r.maxGrams || 0) / 1000;
                const isBulk = minKg >= bulkLimitKg;
                return {
                    _id: r._id,
                    id: r._id.toString(),
                    name: r.name,
                    displayLabel: r.displayLabel,
                    minGrams: r.minGrams,
                    maxGrams: r.maxGrams,
                    minKg,
                    maxKg,
                    displayOrder: r.displayOrder,
                    isActive: r.isActive,
                    isBulk,
                };
            }),
        };
    }
    async ensureDefaultCatalog(systemUserId) {
        let createdCategories = 0;
        let createdProducts = 0;
        let createdRates = 0;
        for (const group of DEFAULT_CATALOG_SEED) {
            let category = await this.categoryModel.findOne({ code: group.category.code });
            if (!category) {
                category = await this.categoryModel.create({
                    ...group.category,
                    isActive: true,
                });
                createdCategories += 1;
            }
            else if (!category.emoji) {
                category.emoji = group.category.emoji;
                await category.save();
            }
            for (const productSeed of group.products) {
                let product = await this.productModel.findOne({ code: productSeed.code });
                if (!product) {
                    product = await this.productModel.create({
                        categoryId: category._id.toString(),
                        name: productSeed.name,
                        code: productSeed.code,
                        isActive: true,
                    });
                    createdProducts += 1;
                }
                const activeRate = await this.rateModel.findOne({
                    productId: product._id.toString(),
                    effectiveTo: null,
                });
                if (!activeRate) {
                    await this.rateModel.create({
                        productId: product._id.toString(),
                        ratePerKg: productSeed.ratePaise,
                        effectiveFrom: new Date(),
                        effectiveTo: null,
                        createdById: isValidObjectId(systemUserId) ? systemUserId : SYSTEM_USER_ID,
                    });
                    createdRates += 1;
                }
            }
        }
        await this.ensureWeightRangesAndSlots();
        if (createdCategories === 0 && createdProducts === 0 && createdRates === 0) {
            return 'Default catalog already complete';
        }
        return `Default catalog topped up: ${createdCategories} categories, ${createdProducts} products, ${createdRates} rates created`;
    }
    async seedDefaultCatalog(systemUserId) {
        return this.ensureDefaultCatalog(systemUserId);
    }
};
CatalogService = CatalogService_1 = __decorate([
    Injectable(),
    __param(0, InjectModel(ScrapCategory.name)),
    __param(1, InjectModel(ScrapProduct.name)),
    __param(2, InjectModel(ScrapRate.name)),
    __param(3, InjectModel(TimeSlot.name)),
    __param(4, InjectModel(WeightRange.name)),
    __param(5, InjectModel(AppSetting.name)),
    __param(7, InjectModel(AuditLog.name)),
    __metadata("design:paramtypes", [Model,
        Model,
        Model,
        Model,
        Model,
        Model,
        TransactionRunner,
        Model])
], CatalogService);
export { CatalogService };
//# sourceMappingURL=catalog.service.js.map