import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
  ConflictException,
  Logger,
  OnModuleInit,
  ServiceUnavailableException,
  Optional,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types, isValidObjectId, type ClientSession } from 'mongoose';

import { ScrapCategory, ScrapCategoryDocument } from './schemas/scrap-category.schema.js';
import { ScrapProduct, ScrapProductDocument } from './schemas/scrap-product.schema.js';
import {
  FINAL_SCRAP_CATALOG,
  planFinalCatalogReplacement,
  type ExistingCatalogCategory,
  type ExistingCatalogProduct,
} from './final-scrap-catalog.js';
import { ScrapRate, ScrapRateDocument } from './schemas/scrap-rate.schema.js';
import { formatTimeSlotLabel, parseTimeToMinutes } from '../../common/utils/time-slot-format.util.js';
import { TimeSlot, TimeSlotDocument } from './schemas/time-slot.schema.js';
import { WeightRange, WeightRangeDocument } from './schemas/weight-range.schema.js';
import { DEFAULT_WEIGHT_RANGES } from './default-weight-ranges.js';
import { AppSetting, AppSettingDocument } from '../routing/schemas/app-setting.schema.js';
import {
  CreateCategoryDto,
  UpdateCategoryDto,
  CreateProductDto,
  UpdateProductDto,
  SetProductRateDto,
  PublishProductRateDto,
  CreateTimeSlotDto,
  CreateWeightRangeDto,
  UpdateWeightRangeDto,
  CatalogImageTargetDto,
  CommitCatalogImageDto,
  BulkPublishProductRatesDto,
} from './dto/catalog.dto.js';
import { TransactionRunner } from '../../common/database/transaction-runner.js';
import { AuditLog, AuditLogDocument } from '../../common/audit/audit-log.schema.js';
import { Pickup, PickupDocument } from '../pickups/schemas/pickup.schema.js';
import { PickupStatus } from '../pickups/schemas/pickup-status.enum.js';
import { AdminCredential } from '../identity/schemas/admin-credential.schema.js';
import { RealtimeGateway } from '../realtime/realtime.gateway.js';
import {
  isCloudinaryConfigured,
  MAX_CATALOG_IMAGE_MB,
  destroyCatalogImage,
  signCatalogImageUpload,
  verifyCatalogImageUpload,
} from '../../common/utils/cloudinary.util.js';

// 0 = every order is slot-booked (customer picks date + slot, admin assigns a picker). Matches AppSettingsService.
const DEFAULT_BULK_LIMIT_KG = 0;

/**
 * ScrapRate.createdById is a required ObjectId. Automated actors (boot seeding,
 * scheduled market-rate sync) have no User document, so they use this fixed id.
 * Passing a non-ObjectId string (e.g. 'system_bootstrap') made every seed rate
 * insert throw a CastError and abort the whole default-catalog seed.
 */
export const SYSTEM_USER_ID = '000000000000000000000001';

export const DEFAULT_CATALOG_SEED: Array<{
  category: { name: string; code: string; displayOrder: number; emoji: string };
  products: Array<{ name: string; code: string; ratePaise?: number }>;
}> = FINAL_SCRAP_CATALOG.map((category) => ({
  category: {
    name: category.name,
    code: category.code,
    displayOrder: category.displayOrder,
    emoji: category.emoji,
  },
  // Rates are intentionally absent; only previously published rates are valid.
  products: category.products.map((product) => ({ ...product, ratePaise: undefined })),
}));
@Injectable()
export class CatalogService implements OnModuleInit {
  private readonly logger = new Logger(CatalogService.name);

  constructor(
    @InjectModel(ScrapCategory.name)
    private readonly categoryModel: Model<ScrapCategoryDocument>,
    @InjectModel(ScrapProduct.name)
    private readonly productModel: Model<ScrapProductDocument>,
    @InjectModel(ScrapRate.name)
    private readonly rateModel: Model<ScrapRateDocument>,
    @InjectModel(TimeSlot.name)
    private readonly slotModel: Model<TimeSlotDocument>,
    @InjectModel(WeightRange.name)
    private readonly weightRangeModel: Model<WeightRangeDocument>,
    @InjectModel(AppSetting.name)
    private readonly appSettingModel: Model<AppSettingDocument>,
    private readonly transactionRunner: TransactionRunner,
    @InjectModel(AuditLog.name)
    private readonly auditLogModel?: Model<AuditLogDocument>,
    @Optional() @InjectModel(Pickup.name)
    private readonly pickupModel?: Model<PickupDocument>,
    @Optional() @InjectModel(AdminCredential.name)
    private readonly adminCredentialModel?: Model<AdminCredential>,
    @Optional() private readonly realtimeGateway?: RealtimeGateway,
  ) {}

  private async beginCatalogMutation(session: ClientSession, revisionKey: string): Promise<number> {
    // A shared write serializes configuration validation and mutation across
    // concurrent Admin requests and booking creation transactions.
    await this.appSettingModel.findOneAndUpdate(
      { key: 'catalogConfigurationMutationLock' },
      { $inc: { value: 1 } },
      { upsert: true, session, returnDocument: 'after' },
    );
    const revision = await this.appSettingModel.findOneAndUpdate(
      { key: revisionKey },
      { $inc: { value: 1 } },
      { upsert: true, session, returnDocument: 'after' },
    );
    const value = Number(revision?.value);
    return Number.isSafeInteger(value) && value > 0 ? value : 1;
  }

  private async publishCatalogMutation(catalog: 'weight-ranges' | 'time-slots', revision: number) {
    await this.realtimeGateway?.emitCatalogConfigurationChanged(catalog, revision);
  }

  private async recordCatalogAudit(
    action: string,
    resource: string,
    resourceId: string,
    actorId: string,
    metadata: Record<string, unknown>,
    session: any,
  ) {
    if (!this.auditLogModel) return;
    await this.auditLogModel.create([{
      actorId,
      actorRole: actorId === SYSTEM_USER_ID ? 'SYSTEM' : 'ADMIN',
      action,
      resource,
      resourceId,
      metadata,
    }], { session, ordered: true });
  }

  getCatalogImageConfig() {
    return {
      enabled: isCloudinaryConfigured(),
      provider: isCloudinaryConfigured() ? 'CLOUDINARY' : null,
      maxMb: MAX_CATALOG_IMAGE_MB,
      acceptedMimeTypes: ['image/png', 'image/jpeg', 'image/webp'],
    };
  }

  private async assertCatalogImageTarget(dto: CatalogImageTargetDto) {
    const model: any = dto.targetType === 'CATEGORY' ? this.categoryModel : this.productModel;
    const record = await model.findById(dto.targetId).select('updatedAt').lean() as any;
    if (!record) throw new NotFoundException(dto.targetType === 'CATEGORY' ? 'Category not found' : 'Material not found');
    if (!record.updatedAt || new Date(record.updatedAt).getTime() !== new Date(dto.expectedUpdatedAt).getTime()) {
      throw new ConflictException('Catalog record changed since it was loaded. Refresh and try again.');
    }
  }

  async signCatalogImage(dto: CatalogImageTargetDto) {
    await this.assertCatalogImageTarget(dto);
    const signed = signCatalogImageUpload(dto.targetType, dto.targetId);
    if (!signed) throw new ServiceUnavailableException('Catalog image publishing is disabled because durable storage is not configured.');
    return signed;
  }

  private async cleanupRetiredCatalogImage(publicId?: string | null) {
    if (!publicId) return;
    try {
      const [categoryReferences, productReferences] = await Promise.all([
        this.categoryModel.countDocuments({ 'iconAsset.publicId': publicId }),
        this.productModel.countDocuments({ 'imageAsset.publicId': publicId }),
      ]);
      if (categoryReferences + productReferences > 0) return;
      if (!await destroyCatalogImage(publicId)) this.logger?.warn(`Deferred cleanup for retired catalog image ${publicId}`);
    } catch (error: any) {
      this.logger?.warn(`Deferred cleanup for retired catalog image ${publicId}: ${error?.message || 'unknown error'}`);
    }
  }

  async commitCatalogImage(dto: CommitCatalogImageDto, adminUserId: string) {
    const verified = verifyCatalogImageUpload(dto, dto.targetType, dto.targetId);
    if (!verified.valid) throw new BadRequestException(verified.reason);
    const expected = new Date(dto.expectedUpdatedAt);
    let outcome: { updated: any; retiredPublicId?: string };
    try {
      outcome = await this.transactionRunner.runInTransaction(async (session) => {
      const isCategory = dto.targetType === 'CATEGORY';
      const model: any = isCategory ? this.categoryModel : this.productModel;
      const current = await model.findById(dto.targetId).session(session) as any;
      if (!current) throw new NotFoundException(isCategory ? 'Category not found' : 'Material not found');
      if (!current.updatedAt || new Date(current.updatedAt).getTime() !== expected.getTime()) {
        throw new ConflictException('Catalog record changed since upload began. The previous image remains published.');
      }
      const previousUrl = isCategory ? current.iconUrl : current.imageUrl;
      const previousAsset = isCategory ? current.iconAsset : current.imageAsset;
      const fields = isCategory
        ? { iconUrl: dto.secureUrl, iconAsset: verified.asset }
        : { imageUrl: dto.secureUrl, imageAsset: verified.asset };
      const updated = await model.findOneAndUpdate(
        { _id: dto.targetId, updatedAt: expected }, { $set: fields }, { new: true, runValidators: true, session },
      ) as any;
      if (!updated) throw new ConflictException('Catalog record changed since upload began. The previous image remains published.');
      await this.recordCatalogAudit(
        isCategory ? 'SCRAP_CATEGORY_IMAGE_CHANGED' : 'SCRAP_MATERIAL_IMAGE_CHANGED',
        isCategory ? 'scrapcategories' : 'scrapproducts', dto.targetId, adminUserId,
        { previousUrl, previousAsset: previousAsset || null, nextUrl: dto.secureUrl, nextAsset: verified.asset }, session,
      );
      return { updated, retiredPublicId: previousAsset?.publicId as string | undefined };
      });
    } catch (error) {
      // The new target-specific asset was never published. Remove it only after a reference check.
      await this.cleanupRetiredCatalogImage(verified.asset.publicId);
      throw error;
    }
    await this.cleanupRetiredCatalogImage(outcome.retiredPublicId);
    return outcome.updated;
  }

  async removeCatalogImage(dto: CatalogImageTargetDto, adminUserId: string) {
    const expected = new Date(dto.expectedUpdatedAt);
    const outcome = await this.transactionRunner.runInTransaction(async (session) => {
      const isCategory = dto.targetType === 'CATEGORY';
      const model: any = isCategory ? this.categoryModel : this.productModel;
      const current = await model.findById(dto.targetId).session(session) as any;
      if (!current) throw new NotFoundException(isCategory ? 'Category not found' : 'Material not found');
      if (!current.updatedAt || new Date(current.updatedAt).getTime() !== expected.getTime()) {
        throw new ConflictException('Catalog record changed since it was loaded. The image was not removed.');
      }
      const previousUrl = isCategory ? current.iconUrl : current.imageUrl;
      const previousAsset = isCategory ? current.iconAsset : current.imageAsset;
      const fields = isCategory ? { iconUrl: null, iconAsset: null } : { imageUrl: null, imageAsset: null };
      const updated = await model.findOneAndUpdate(
        { _id: dto.targetId, updatedAt: expected }, { $set: fields }, { new: true, runValidators: true, session },
      ) as any;
      if (!updated) throw new ConflictException('Catalog record changed since it was loaded. The image was not removed.');
      await this.recordCatalogAudit(
        isCategory ? 'SCRAP_CATEGORY_IMAGE_REMOVED' : 'SCRAP_MATERIAL_IMAGE_REMOVED',
        isCategory ? 'scrapcategories' : 'scrapproducts', dto.targetId, adminUserId,
        { previousUrl, previousAsset: previousAsset || null, cleanupRequestedAfterCommit: true }, session,
      );
      return { updated, retiredPublicId: previousAsset?.publicId as string | undefined };
    });
    await this.cleanupRetiredCatalogImage(outcome.retiredPublicId);
    return outcome.updated;
  }

  async onModuleInit() {
    const startupSeedingEnabled =
      process.env.ENABLE_DEFAULT_CATALOG_SEEDING === 'true' &&
      process.env.SKIP_STARTUP_SEEDING !== 'true' &&
      process.env.NODE_ENV !== 'production';
    if (!startupSeedingEnabled) {
      this.logger.log(
        'Catalog startup seeding is disabled. Set ENABLE_DEFAULT_CATALOG_SEEDING=true in a non-production environment to opt in.',
      );
      return;
    }
    try {
      const count = await this.categoryModel.countDocuments();
      if (count === 0) {
        this.logger.log('Catalog empty on boot. Applying finalized scrap catalog...');
      } else {
        this.logger.log('Reconciling active catalog against the finalized scrap catalog...');
      }
      const message = await this.ensureDefaultCatalog('system_bootstrap');
      this.logger.log(message);
    } catch (err: any) {
      this.logger.warn(`Catalog auto-seed deferred: ${err.message}`);
    }
  }

  // --- Category Management ---

  async createCategory(dto: CreateCategoryDto, adminUserId: string): Promise<ScrapCategoryDocument> {
    const existing = await this.categoryModel.findOne({ code: dto.code.toUpperCase() });
    if (existing) {
      throw new BadRequestException(`Category with code ${dto.code} already exists`);
    }

    return this.transactionRunner.runInTransaction(async (session) => {
      const [category] = await this.categoryModel.create([{
        name: dto.name.trim(),
        code: dto.code.toUpperCase(),
        description: dto.description?.trim() ?? '',
        iconUrl: null,
        emoji: dto.emoji || '',
        displayOrder: dto.displayOrder || 0,
        isActive: dto.isActive ?? true,
      }], { session, ordered: true });
      await this.recordCatalogAudit('SCRAP_CATEGORY_CREATED', 'scrapcategories', category._id.toString(), adminUserId, {
        name: category.name, code: category.code, isActive: category.isActive,
      }, session);
      return category;
    });
  }

  async updateCategory(id: string, dto: UpdateCategoryDto, adminUserId: string): Promise<ScrapCategoryDocument> {
    if (!isValidObjectId(id)) throw new NotFoundException('Category not found');
    return this.transactionRunner.runInTransaction(async (session) => {
      const category = await this.categoryModel.findById(id).session(session);
      if (!category) throw new NotFoundException('Category not found');
      const previous = { name: category.name, description: category.description, iconUrl: category.iconUrl, emoji: category.emoji, displayOrder: category.displayOrder, isActive: category.isActive, archivedAt: category.archivedAt };
      const expected = new Date(dto.expectedUpdatedAt);
      if (!(category as any).updatedAt || new Date((category as any).updatedAt).getTime() !== expected.getTime()) {
        throw new ConflictException('Category changed since it was loaded. Refresh and try again.');
      }
      const changes: Record<string, unknown> = {};
      if (dto.name !== undefined) changes.name = dto.name.trim();
      if (dto.description !== undefined) changes.description = dto.description.trim();
      if (dto.emoji !== undefined) changes.emoji = dto.emoji;
      if (dto.displayOrder !== undefined) changes.displayOrder = dto.displayOrder;
      if (dto.isActive !== undefined) changes.isActive = dto.isActive;
      if (dto.archived !== undefined) {
        changes.archivedAt = dto.archived ? new Date() : null;
        if (dto.archived) changes.isActive = false;
      }
      const updated = await this.categoryModel.findOneAndUpdate(
        { _id: id, updatedAt: expected }, { $set: changes }, { new: true, runValidators: true, session },
      );
      if (!updated) throw new ConflictException('Category changed since it was loaded. Refresh and try again.');
      await this.recordCatalogAudit('SCRAP_CATEGORY_UPDATED', 'scrapcategories', id, adminUserId, {
        previous,
        next: { name: updated.name, description: updated.description, iconUrl: updated.iconUrl, emoji: updated.emoji, displayOrder: updated.displayOrder, isActive: updated.isActive, archivedAt: updated.archivedAt },
      }, session);
      return updated;
    });
  }

  async updateProduct(id: string, dto: UpdateProductDto, adminUserId: string): Promise<ScrapProductDocument> {
    if (!isValidObjectId(id)) throw new NotFoundException('Product not found');
    return this.transactionRunner.runInTransaction(async (session) => {
      const product = await this.productModel.findById(id).session(session);
      if (!product) throw new NotFoundException('Product not found');
      const previous = { categoryId: product.categoryId, name: product.name, description: product.description, imageUrl: product.imageUrl, emoji: product.emoji, isActive: product.isActive, pricingModel: product.pricingModel ?? 'FIXED_PER_KG' };
      const expected = new Date(dto.expectedUpdatedAt);
      if (!(product as any).updatedAt || new Date((product as any).updatedAt).getTime() !== expected.getTime()) {
        throw new ConflictException('Material changed since it was loaded. Refresh and try again.');
      }
      const currentPricingModel = product.pricingModel ?? 'FIXED_PER_KG';
      const changingPricingModel = dto.pricingModel !== undefined && dto.pricingModel !== currentPricingModel;
      const changes: Record<string, unknown> = {};
      if (dto.name !== undefined) changes.name = dto.name.trim();
      if (dto.description !== undefined) changes.description = dto.description;
      if (dto.emoji !== undefined) changes.emoji = dto.emoji;
      if (dto.isActive !== undefined) changes.isActive = dto.isActive;
      if (dto.displayOrder !== undefined) changes.displayOrder = dto.displayOrder;
      if (dto.categoryId !== undefined) {
        const parent = await this.categoryModel.findById(dto.categoryId).session(session);
        const resultingActive = dto.isActive ?? product.isActive;
        if (!parent || parent.archivedAt) throw new BadRequestException('Choose a non-archived parent category.');
        if (!parent.isActive && resultingActive) throw new BadRequestException('An active product requires an active parent category.');
        changes.categoryId = dto.categoryId;
      }
      if (dto.archived !== undefined) {
        changes.archivedAt = dto.archived ? new Date() : null;
        if (dto.archived) changes.isActive = false;
      }
      if (dto.pricingModel !== undefined && !changingPricingModel && (
        dto.ratePerKg !== undefined || dto.ratePerPiece !== undefined || dto.minimumPerPiece !== undefined ||
        dto.maximumPerPiece !== undefined || dto.expectedRateId !== undefined || dto.pricingChangeReason !== undefined
      )) throw new BadRequestException('A new rate revision is required only when changing the pricing model. Use the rate editor to update a rate in the current model.');
      if (changingPricingModel) {
        const reason = dto.pricingChangeReason?.trim();
        if (!reason) throw new BadRequestException('A reason is required when changing the pricing model.');
        const otherRateFieldsPresent = dto.pricingModel === 'FIXED_PER_KG'
          ? dto.ratePerKg == null || dto.ratePerPiece !== undefined || dto.minimumPerPiece !== undefined || dto.maximumPerPiece !== undefined
          : dto.pricingModel === 'FIXED_PER_PIECE'
            ? dto.ratePerPiece == null || dto.ratePerKg !== undefined || dto.minimumPerPiece !== undefined || dto.maximumPerPiece !== undefined
            : dto.minimumPerPiece == null || dto.maximumPerPiece == null || dto.minimumPerPiece > dto.maximumPerPiece || dto.ratePerKg !== undefined || dto.ratePerPiece !== undefined;
        if (otherRateFieldsPresent) throw new BadRequestException('Enter valid rates for the selected pricing model.');
        if (!product.isActive || product.archivedAt) throw new BadRequestException('Only active products can receive a new published pricing model.');
        const inUse = this.pickupModel && await this.pickupModel.exists({
          status: { $nin: [PickupStatus.COMPLETED, PickupStatus.CANCELLED, PickupStatus.FAILED] },
          $or: [{ requestedProducts: id }, { 'items.productId': id }],
        }).session(session);
        if (inUse) throw new ConflictException('This product is selected for an active pickup. Finish or cancel those pickups before changing its pricing model.');
        await this.publishRateInSession({
          productId: id,
          expectedRateId: dto.expectedRateId,
          pricingModel: dto.pricingModel!,
          ratePerKg: dto.ratePerKg,
          ratePerPiece: dto.ratePerPiece,
          minimumPerPiece: dto.minimumPerPiece,
          maximumPerPiece: dto.maximumPerPiece,
          reason,
        }, adminUserId, 'ADMIN', reason, session, true);
        changes.pricingModel = dto.pricingModel;
      }
      const updated = await this.productModel.findOneAndUpdate(
        { _id: id, updatedAt: expected }, { $set: changes }, { new: true, runValidators: true, session },
      );
      if (!updated) throw new ConflictException('Material changed since it was loaded. Refresh and try again.');
      await this.recordCatalogAudit('SCRAP_MATERIAL_UPDATED', 'scrapproducts', id, adminUserId, {
        previous,
        next: { categoryId: updated.categoryId, name: updated.name, description: updated.description, imageUrl: updated.imageUrl, emoji: updated.emoji, isActive: updated.isActive, pricingModel: updated.pricingModel },
      }, session);
      return updated;
    });
  }

  async listCategories(activeOnly: boolean = true): Promise<ScrapCategoryDocument[]> {
    const filter = activeOnly ? { isActive: true, archivedAt: null } : {};
    return this.categoryModel.find(filter).sort({ displayOrder: 1, name: 1 });
  }

  async listAdminCategories(query: { page?: string; limit?: string; q?: string; status?: string; sort?: string }) {
    const page = Number(query.page ?? '1');
    const limit = Number(query.limit ?? '15');
    if (!Number.isInteger(page) || page < 1 || page > 1000 || !Number.isInteger(limit) || limit < 1 || limit > 50) {
      throw new BadRequestException('Invalid category pagination.');
    }
    if ((query.q?.length ?? 0) > 80) throw new BadRequestException('Category search is too long.');
    if (query.status && !['ACTIVE', 'INACTIVE', 'ARCHIVED'].includes(query.status)) throw new BadRequestException('Invalid category status.');
    if (query.sort && !['name', 'display-order', 'updated-newest'].includes(query.sort)) throw new BadRequestException('Invalid category sort.');
    const filter: Record<string, any> = {};
    if (query.status === 'ARCHIVED') filter.archivedAt = { $ne: null };
    else if (query.status === 'ACTIVE') Object.assign(filter, { isActive: true, archivedAt: null });
    else if (query.status === 'INACTIVE') Object.assign(filter, { isActive: false, archivedAt: null });
    if (query.q?.trim()) {
      const escaped = query.q.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      filter.$or = ['name', 'code', 'description'].map((field) => ({ [field]: { $regex: escaped, $options: 'i' } }));
    }
    const sort: Record<string, 1 | -1> = query.sort === 'updated-newest' ? { updatedAt: -1, _id: -1 } : query.sort === 'display-order' ? { displayOrder: 1, name: 1, _id: 1 } : { name: 1, _id: 1 };
    const [items, total] = await Promise.all([
      this.categoryModel.find(filter).sort(sort).skip((page - 1) * limit).limit(limit).lean(),
      this.categoryModel.countDocuments(filter),
    ]);
    const ids = items.map((item: any) => item._id);
    const productCounts = await this.productModel.aggregate([{ $match: { categoryId: { $in: ids } } }, { $group: { _id: '$categoryId', count: { $sum: 1 } } }]);
    const products = new Map(productCounts.map((row: any) => [String(row._id), row.count]));
    return {
      items: items.map((item: any) => ({
        id: String(item._id), name: item.name, code: item.code, description: item.description || '',
        iconUrl: item.iconUrl || null, isActive: item.isActive, archivedAt: item.archivedAt ?? null,
        updatedAt: item.updatedAt, displayOrder: item.displayOrder,
        productCount: products.get(String(item._id)) ?? 0,
      })), total, page, limit,
    };
  }

  async deleteCategory(id: string, actorId: string) {
    if (!isValidObjectId(id)) throw new NotFoundException('Category not found');
    return this.transactionRunner.runInTransaction(async (session) => {
      const category = await this.categoryModel.findById(id).session(session);
      if (!category) throw new NotFoundException('Category not found');
      const [products, pickups] = await Promise.all([
        this.productModel.exists({ categoryId: id }).session(session),
        this.pickupModel ? this.pickupModel.exists({ categories: id }).session(session) : Promise.resolve(null),
      ]);
      if (products || pickups) throw new ConflictException('This category has products or pickup history. Archive it instead.');
      await this.recordCatalogAudit('SCRAP_CATEGORY_DELETED', 'scrapcategories', id, actorId, { name: category.name, code: category.code }, session);
      await category.deleteOne({ session });
      return { success: true };
    });
  }

  async deleteProduct(id: string, actorId: string) {
    if (!isValidObjectId(id)) throw new NotFoundException('Product not found');
    return this.transactionRunner.runInTransaction(async (session) => {
      const product = await this.productModel.findById(id).session(session);
      if (!product) throw new NotFoundException('Product not found');
      const [rates, pickups] = await Promise.all([
        this.rateModel.exists({ productId: id }).session(session),
        this.pickupModel ? this.pickupModel.exists({ $or: [{ requestedProducts: id }, { 'items.productId': id }] }).session(session) : Promise.resolve(null),
      ]);
      if (rates || pickups) throw new ConflictException('This product has rate or pickup history. Archive it instead.');
      await this.recordCatalogAudit('SCRAP_PRODUCT_DELETED', 'scrapproducts', id, actorId, { name: product.name, code: product.code }, session);
      await product.deleteOne({ session });
      return { success: true };
    });
  }

  // --- Product Management ---

  async createProduct(dto: CreateProductDto, adminUserId: string): Promise<ScrapProductDocument> {
    const category = await this.categoryModel.findById(dto.categoryId);
    if (!category) {
      throw new NotFoundException('Category not found');
    }
    if (category.isActive === false && dto.isActive !== false) throw new BadRequestException('Choose an active category or create this product inactive.');
    if (category.isActive === false && dto.isActive === true) throw new BadRequestException('An active product requires an active category.');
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
        displayOrder: dto.displayOrder ?? 0,
        pricingModel: dto.pricingModel ?? 'FIXED_PER_KG',
        imageUrl: null,
        isActive: dto.isActive ?? true,
      }], { session, ordered: true });
      await this.recordCatalogAudit('SCRAP_MATERIAL_CREATED', 'scrapproducts', product._id.toString(), adminUserId, {
        categoryId: dto.categoryId, name: product.name, code: product.code, isActive: product.isActive,
      }, session);
      return product;
    });
  }

  async listProducts(categoryId?: string, activeOnly: boolean = true): Promise<ScrapProductDocument[]> {
    const filter: Record<string, any> = activeOnly ? { isActive: true } : {};
    if (activeOnly) {
      const activeCategoryIds = await this.categoryModel.distinct('_id', { isActive: true });
      filter.categoryId = { $in: activeCategoryIds };
    }
    if (categoryId && !activeOnly) {
      filter.categoryId = categoryId;
    } else if (categoryId) {
      filter.categoryId = { $eq: categoryId, $in: filter.categoryId.$in };
    }
    // Honor the ordering configured by Admin consistently in both public
    // Customer and Employee catalogues; use name as a stable tie-breaker.
    return this.productModel.find(filter).sort({ displayOrder: 1, name: 1 });
  }

  // --- Immutable Rate Engine (Rule 5.4) ---

  async publishProductRate(dto: PublishProductRateDto, actorId: string, actorRole = 'ADMIN') {
    const reason = dto.reason?.trim();
    if (!reason) throw new BadRequestException('A rate-change reason is required.');
    return this.transactionRunner.runInTransaction((session) => this.publishRateInSession(dto, actorId, actorRole, reason, session));
  }

  async bulkPublishProductRates(dto: BulkPublishProductRatesDto, actorId: string, actorRole = 'ADMIN') {
    const reason = dto.reason?.trim();
    if (!reason) throw new BadRequestException('A rate-change reason is required.');
    const ids = dto.updates.map((update) => update.productId);
    if (new Set(ids).size !== ids.length) throw new BadRequestException('A product can appear only once in a bulk rate update.');
    return this.transactionRunner.runInTransaction(async (session) => {
      const published = [];
      for (const update of dto.updates) {
        published.push(await this.publishRateInSession({ ...update, reason }, actorId, actorRole, reason, session));
      }
      await this.recordCatalogAudit('SCRAP_RATES_BULK_PUBLISHED', 'scraprates', published.map((rate) => rate._id.toString()).join(','), actorId, {
        reason, productIds: ids, revisionIds: published.map((rate) => rate._id.toString()), actorRole,
      }, session);
      return { items: published, total: published.length };
    });
  }

  private async publishRateInSession(dto: PublishProductRateDto, actorId: string, actorRole: string, reason: string, session: ClientSession | null, allowPricingModelChange = false) {
    const isValidPaise = (v: unknown) => Number.isSafeInteger(v) && Number(v) > 0 && Number(v) <= 100_000_000;
    const only = (required: Array<keyof PublishProductRateDto>, optional: Array<keyof PublishProductRateDto> = []) =>
      (['ratePerKg', 'indicativeMinPerKgPaise', 'indicativeMaxPerKgPaise', 'ratePerPiece', 'minimumPerPiece', 'maximumPerPiece'] as const)
        .every((key) => required.includes(key) ? isValidPaise(dto[key]) : optional.includes(key) ? (dto[key] === undefined || isValidPaise(dto[key])) : dto[key] === undefined);
    const minKg = dto.indicativeMinPerKgPaise;
    const maxKg = dto.indicativeMaxPerKgPaise;
    if (dto.pricingModel === 'FIXED_PER_KG' && (!only(['ratePerKg'], ['indicativeMinPerKgPaise', 'indicativeMaxPerKgPaise']) ||
        ((minKg === undefined) !== (maxKg === undefined)) || (minKg !== undefined && maxKg !== undefined && minKg > maxKg)) ||
        dto.pricingModel === 'FIXED_PER_PIECE' && !only(['ratePerPiece']) ||
        dto.pricingModel === 'RANGE_PER_PIECE' && (!only(['minimumPerPiece', 'maximumPerPiece']) || dto.minimumPerPiece! > dto.maximumPerPiece!)) {
      throw new BadRequestException('Please enter a valid scrap rate greater than ₹0 for the selected pricing model.');
    }
    const product = await this.productModel.findById(dto.productId).session(session);
    if (!product || !product.isActive || product.archivedAt) throw new BadRequestException('Choose an active product.');
    if (!allowPricingModelChange && (product.pricingModel ?? 'FIXED_PER_KG') !== dto.pricingModel) throw new BadRequestException('Rate model does not match the product pricing model.');
    const current = await this.rateModel.findOne({ productId: dto.productId, effectiveTo: null }, null, { session });
    if (current && current._id.toString() !== dto.expectedRateId || !current && dto.expectedRateId) {
      throw new ConflictException('The published rate changed. Refresh and try again.');
    }
    const nextMinKg = minKg ?? current?.indicativeMinPerKgPaise ?? null;
    const nextMaxKg = maxKg ?? current?.indicativeMaxPerKgPaise ?? null;
    if (current && (current.pricingModel ?? 'FIXED_PER_KG') === dto.pricingModel && (current.ratePerKg ?? null) === (dto.ratePerKg ?? null) &&
      (current.ratePerPiece ?? null) === (dto.ratePerPiece ?? null) && (current.minimumPerPiece ?? null) === (dto.minimumPerPiece ?? null) &&
      (current.maximumPerPiece ?? null) === (dto.maximumPerPiece ?? null) &&
      (current.indicativeMinPerKgPaise ?? null) === nextMinKg && (current.indicativeMaxPerKgPaise ?? null) === nextMaxKg) throw new ConflictException('This rate is already published.');
    const now = new Date();
    if (current) { current.effectiveTo = now; await current.save({ session }); }
    const [published] = await this.rateModel.create([{
      productId: dto.productId, pricingModel: dto.pricingModel, ratePerKg: dto.ratePerKg ?? null,
      indicativeMinPerKgPaise: dto.pricingModel === 'FIXED_PER_KG' ? nextMinKg : null,
      indicativeMaxPerKgPaise: dto.pricingModel === 'FIXED_PER_KG' ? nextMaxKg : null,
      ratePerPiece: dto.ratePerPiece ?? null, minimumPerPiece: dto.minimumPerPiece ?? null,
      maximumPerPiece: dto.maximumPerPiece ?? null, changeReason: reason,
      categoryIdSnapshot: product.categoryId,
      previousRateId: current?._id.toString() ?? null,
      previousRateSnapshot: current ? { pricingModel: current.pricingModel ?? 'FIXED_PER_KG',
        ratePerKg: current.ratePerKg ?? null, indicativeMinPerKgPaise: current.indicativeMinPerKgPaise ?? null,
        indicativeMaxPerKgPaise: current.indicativeMaxPerKgPaise ?? null, ratePerPiece: current.ratePerPiece ?? null,
        minimumPerPiece: current.minimumPerPiece ?? null, maximumPerPiece: current.maximumPerPiece ?? null } : null,
      measurementUnit: dto.pricingModel === 'FIXED_PER_KG' ? 'KG' : 'PIECE',
      publishingSource: 'ADMIN', actorRoleSnapshot: actorRole, createdById: actorId,
      effectiveFrom: now, effectiveTo: null,
    }], { session, ordered: true });
    await this.recordCatalogAudit('SCRAP_RATE_CHANGED', 'scraprates', published._id.toString(), actorId, {
      productId: dto.productId, pricingModel: dto.pricingModel, reason, actorRole,
      previousRateId: current?._id.toString() ?? null, revisionId: published._id.toString(),
    }, session);
    return published;
  }

  /**
   * Sets a new rate for a product according to Rule 5.4.
   * Rates are immutable. This never edits or deletes an existing row.
   * Closes the active rate by setting effectiveTo = now, and creates a new rate row.
   */
  async setProductRate(
    dto: SetProductRateDto,
    adminUserId: string,
  ): Promise<ScrapRateDocument> {
    const product = await this.productModel.findById(dto.productId);
    if (!product) {
      throw new NotFoundException('Product not found');
    }
    if ((product.pricingModel ?? 'FIXED_PER_KG') !== 'FIXED_PER_KG') {
      throw new BadRequestException('The kilogram rate endpoint cannot publish a piece-priced product.');
    }

    const now = new Date();

    return this.transactionRunner.runInTransaction(async (session) => {
      // Find currently active rate
      const activeRate = await this.rateModel.findOne(
        {
          productId: dto.productId,
          effectiveTo: null,
        },
        null,
        { session },
      );
      const previousPublishedRate = activeRate?.isSyntheticTestRate ? null : activeRate;

      if (activeRate) {
        if (!activeRate.isSyntheticTestRate && (!dto.expectedRateId || activeRate._id.toString() !== dto.expectedRateId)) {
          throw new ConflictException('The active rate changed since it was loaded. Refresh and try again.');
        }
        if (!activeRate.isSyntheticTestRate &&
          activeRate.ratePerKg === dto.ratePerKg &&
          (activeRate.marketBenchmarkRate ?? 0) === (dto.marketBenchmarkRate ?? 0) &&
          (activeRate.marginDelta ?? 0) === (dto.marginDelta ?? 0) &&
          (activeRate.marginType ?? 'FLAT') === (dto.marginType ?? 'FLAT')
        ) {
          throw new BadRequestException('Enter a changed rate or margin before saving.');
        }
        activeRate.effectiveTo = now;
        await activeRate.save({ session });
      } else if (dto.expectedRateId) {
        throw new ConflictException('The active rate changed since it was loaded. Refresh and try again.');
      }

      const [newRate] = await this.rateModel.create(
        [
          {
            productId: dto.productId,
            categoryIdSnapshot: product.categoryId,
            previousRateId: previousPublishedRate?._id.toString() ?? null,
            previousRateSnapshot: previousPublishedRate ? { pricingModel: 'FIXED_PER_KG',
              ratePerKg: previousPublishedRate.ratePerKg ?? null, indicativeMinPerKgPaise: previousPublishedRate.indicativeMinPerKgPaise ?? null,
              indicativeMaxPerKgPaise: previousPublishedRate.indicativeMaxPerKgPaise ?? null, ratePerPiece: null,
              minimumPerPiece: null, maximumPerPiece: null } : null,
            pricingModel: 'FIXED_PER_KG',
            measurementUnit: 'KG',
            publishingSource: 'LEGACY_KG',
            ratePerKg: dto.ratePerKg,
            indicativeMinPerKgPaise: previousPublishedRate?.indicativeMinPerKgPaise ?? null,
            indicativeMaxPerKgPaise: previousPublishedRate?.indicativeMaxPerKgPaise ?? null,
            marketBenchmarkRate: dto.marketBenchmarkRate,
            marginDelta: dto.marginDelta,
            marginType: dto.marginType,
            effectiveFrom: now,
            effectiveTo: null,
            createdById: adminUserId,
          },
        ],
        { session, ordered: true },
      );

      await this.recordCatalogAudit('SCRAP_RATE_CHANGED', 'scraprates', newRate._id.toString(), adminUserId, {
        productId: dto.productId,
        pricingUnit: 'KG',
        previous: previousPublishedRate ? { rateId: previousPublishedRate._id.toString(), ratePerKg: previousPublishedRate.ratePerKg } : null,
        next: { rateId: newRate._id.toString(), ratePerKg: newRate.ratePerKg },
      }, session);

      return newRate;
    });
  }

  /**
   * Returns the currently active rate for a single product.
   */
  async getActiveRateForProduct(productId: string): Promise<ScrapRateDocument> {
    const rate = await this.rateModel
      .findOne({
        productId,
        effectiveTo: null,
        isSyntheticTestRate: { $ne: true },
      })
      .sort({ effectiveFrom: -1 });

    if (!rate) {
      throw new NotFoundException(`No active rate configured for product ${productId}`);
    }

    return rate;
  }

  /**
   * Returns all active rates.
   */
  async getActiveRates(options: { includeSyntheticTestRates?: boolean } = {}): Promise<ScrapRateDocument[]> {
    const filter: Record<string, unknown> = { effectiveTo: null };
    if (!options.includeSyntheticTestRates) filter.isSyntheticTestRate = { $ne: true };
    return this.rateModel.find(filter);
  }

  /**
   * Returns the complete audit history of all rates ever configured for a product.
   */
  async getRateHistory(productId: string): Promise<ScrapRateDocument[]> {
    return this.rateModel.find({ productId }).sort({ effectiveFrom: -1 });
  }

  async getAdminRateHistory(productId: string, pageValue?: string, limitValue?: string) {
    if (!isValidObjectId(productId)) throw new NotFoundException('Product not found');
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
            _id: 0, id: { $toString: '$_id' }, ratePerKgPaise: '$ratePerKg', ratePerPiecePaise: '$ratePerPiece',
            minimumPerPiecePaise: '$minimumPerPiece', maximumPerPiecePaise: '$maximumPerPiece',
            pricingModel: { $ifNull: ['$pricingModel', 'FIXED_PER_KG'] }, changeReason: 1,
            measurementUnit: { $ifNull: ['$measurementUnit', 'KG'] },
            previousRateSnapshot: 1, categoryIdSnapshot: 1, subcategoryIdSnapshot: 1,
            publishingSource: 1, publishedAt: '$createdAt',
            previousRateId: { $convert: { input: '$previousRateId', to: 'string', onError: null, onNull: null } },
            effectiveFrom: 1, effectiveTo: 1,
            actor: {
              id: { $toString: '$createdById' },
              name: { $ifNull: [{ $arrayElemAt: ['$admin.name', 0] }, 'System or unavailable'] },
              role: { $ifNull: ['$actorRoleSnapshot', { $ifNull: [{ $arrayElemAt: ['$admin.role', 0] }, 'SYSTEM'] }] },
            },
          } },
        ],
      } },
    ]);
    return { items: result?.items ?? [], total: result?.total?.[0]?.count ?? 0, page, limit };
  }

  async getAdminProductAnalytics(productId: string, range = 'ALL') {
    if (!isValidObjectId(productId)) throw new NotFoundException('Product not found');
    if (!['7D', '30D', '90D', '6M', '1Y', 'ALL'].includes(range)) throw new BadRequestException('Invalid chart range.');
    const product = await this.productModel.findById(productId).lean();
    if (!product) throw new NotFoundException('Product not found');
    const [category, rates] = await Promise.all([
      this.categoryModel.findById(product.categoryId).select('name code').lean(),
      this.rateModel.aggregate([
        { $match: { productId: new Types.ObjectId(productId) } },
        { $lookup: { from: 'admincredentials', localField: 'createdById', foreignField: 'userId', as: 'publisher' } },
        { $sort: { effectiveFrom: 1, _id: 1 } },
        { $project: { pricingModel: 1, ratePerKg: 1, ratePerPiece: 1, minimumPerPiece: 1, maximumPerPiece: 1, effectiveFrom: 1, effectiveTo: 1, changeReason: 1, createdById: 1, actorRoleSnapshot: 1, actorName: { $ifNull: [{ $arrayElemAt: ['$publisher.name', 0] }, 'System or unavailable'] } } },
      ]),
    ]);
    const current = [...rates].reverse().find((rate: any) => rate.effectiveTo == null) ?? rates.at(-1) ?? null;
    const currentIndex = current ? rates.findIndex((rate: any) => String(rate._id) === String(current._id)) : -1;
    const previous = currentIndex > 0 ? rates[currentIndex - 1] : null;
    const rangeMs: Record<string, number> = { '7D': 7 * 86400000, '30D': 30 * 86400000, '90D': 90 * 86400000, '6M': 183 * 86400000, '1Y': 365 * 86400000 };
    const windowStart = range === 'ALL' ? null : new Date(Date.now() - rangeMs[range]);
    const baseline = windowStart ? [...rates].reverse().find((rate: any) => new Date(rate.effectiveFrom) <= windowStart) : null;
    const chartRates = rates.filter((rate: any) => !windowStart || new Date(rate.effectiveFrom) > windowStart);
    const revisions = baseline ? [baseline, ...chartRates] : chartRates;
    const value = (rate: any) => rate?.pricingModel === 'RANGE_PER_PIECE'
      ? { minimumPaise: rate.minimumPerPiece ?? null, maximumPaise: rate.maximumPerPiece ?? null }
      : { minimumPaise: rate?.pricingModel === 'FIXED_PER_PIECE' ? rate.ratePerPiece ?? null : rate?.ratePerKg ?? null, maximumPaise: null };
    const currentValue = value(current), previousValue = value(previous);
    const unit = current?.pricingModel === 'FIXED_PER_KG' || (!current && (product as any).pricingModel === 'FIXED_PER_KG') ? 'KG' : 'PCS';
    const high = currentValue.maximumPaise ?? currentValue.minimumPaise;
    const oldHigh = previousValue.maximumPaise ?? previousValue.minimumPaise;
    const deltaPaise = high != null && oldHigh != null ? high - oldHigh : null;
    const deltaPercent = deltaPaise != null && oldHigh ? deltaPaise / oldHigh * 100 : null;
    const maxDeltaPaise = currentValue.maximumPaise != null && previousValue.maximumPaise != null ? currentValue.maximumPaise - previousValue.maximumPaise : null;
    const maxDeltaPercent = maxDeltaPaise != null && previousValue.maximumPaise ? maxDeltaPaise / previousValue.maximumPaise * 100 : null;
    return {
      product: { id: String(product._id), name: product.name, code: product.code, description: product.description || '', imageUrl: product.imageUrl || null,
        categoryId: String(product.categoryId), categoryName: category?.name ?? 'Unavailable',
        status: (product as any).archivedAt ? 'ARCHIVED' : product.isActive ? 'ACTIVE' : 'INACTIVE', pricingModel: (product as any).pricingModel ?? 'FIXED_PER_KG', unit },
      currentRate: current ? { id: String(current._id), pricingModel: current.pricingModel ?? 'FIXED_PER_KG', ...currentValue, effectiveFrom: current.effectiveFrom, actorId: String(current.createdById ?? ''), actorName: current.actorName ?? 'System or unavailable', actorRole: current.actorRoleSnapshot ?? null } : null,
      previousRate: previous ? { id: String(previous._id), pricingModel: previous.pricingModel ?? 'FIXED_PER_KG', ...previousValue, effectiveFrom: previous.effectiveFrom, actorId: String(previous.createdById ?? ''), actorName: previous.actorName ?? 'System or unavailable', actorRole: previous.actorRoleSnapshot ?? null } : null,
      change: { amountPaise: deltaPaise, percent: deltaPercent, maximumAmountPaise: maxDeltaPaise, maximumPercent: maxDeltaPercent, direction: deltaPaise == null ? 'UNKNOWN' : deltaPaise > 0 ? 'INCREASE' : deltaPaise < 0 ? 'DECREASE' : 'UNCHANGED' },
      chart: { range, windowStart, windowEnd: new Date(), revisions: revisions.map((rate: any) => { const old = rates.find((candidate: any) => String(candidate._id) === String(rate.previousRateId)) ?? rates[rates.indexOf(rate)-1] ?? null; const oldValue = value(old); const nextValue = value(rate); const previousAmount = oldValue.minimumPaise; const nextAmount = nextValue.minimumPaise; const maximumChange = oldValue.maximumPaise != null && nextValue.maximumPaise != null ? nextValue.maximumPaise-oldValue.maximumPaise : null; return { id: String(rate._id), pricingModel: rate.pricingModel ?? 'FIXED_PER_KG', ...nextValue, oldMinimumPaise: oldValue.minimumPaise, oldMaximumPaise: oldValue.maximumPaise, changeAmountPaise: nextAmount != null && previousAmount != null ? nextAmount-previousAmount : null, changePercent: previousAmount ? ((nextAmount??previousAmount)-previousAmount)/previousAmount*100 : null, maximumChangeAmountPaise: maximumChange, maximumChangePercent: maximumChange != null && oldValue.maximumPaise ? maximumChange/oldValue.maximumPaise*100 : null, effectiveFrom: rate.effectiveFrom, chartEffectiveFrom: baseline && String(rate._id) === String(baseline._id) ? windowStart : rate.effectiveFrom, effectiveTo: rate.effectiveTo ?? null, reason: rate.changeReason ?? null, actorId: String(rate.createdById ?? ''), actorName: rate.actorName ?? 'System or unavailable', actorRole: rate.actorRoleSnapshot ?? null }; }) },
    };
  }

  async getCompletedProductTransactions(productId: string, query: {
    page?: string; limit?: string; q?: string; from?: string; to?: string; serviceLocationId?: string; sort?: string;
  } = {}, requesterUserId?: string) {
    if (!isValidObjectId(productId) || !await this.productModel.exists({ _id: productId })) throw new NotFoundException('Product not found');
    const page = Number(query.page ?? '1');
    const limit = Number(query.limit ?? '15');
    if (!Number.isInteger(page) || page < 1 || page > 1000 || !Number.isInteger(limit) || limit < 1 || limit > 50) throw new BadRequestException('Invalid transaction pagination.');
    if (query.q && query.q.length > 80) throw new BadRequestException('Search text is too long.');
    if (query.serviceLocationId && !isValidObjectId(query.serviceLocationId)) throw new BadRequestException('Invalid Service Location.');
    if (query.sort && !['newest', 'oldest', 'amountHigh', 'amountLow'].includes(query.sort)) throw new BadRequestException('Invalid transaction sort.');
    const from = query.from ? new Date(query.from) : null;
    const to = query.to ? new Date(query.to) : null;
    if (from && Number.isNaN(from.getTime()) || to && Number.isNaN(to.getTime()) || from && to && from > to) throw new BadRequestException('Invalid completion date range.');
    const filter: Record<string, any> = {};
    if (requesterUserId) {
      const credential = await this.adminCredentialModel?.findOne({ userId: requesterUserId }).select('role divisionId productAnalyticsRead').lean() as any;
      if (!credential) throw new ForbiddenException('Admin analytics access is not configured for this account.');
      if (credential.role !== 'SUPER_ADMIN') {
        if (!['ADMIN', 'ACCOUNTANT'].includes(credential.role) || credential.productAnalyticsRead !== true) {
          throw new ForbiddenException('Product analytics permission is required.');
        }
        if (!credential.divisionId) throw new ForbiddenException('A Service Location must be assigned before viewing product transactions.');
        const assignedLocationId = String(credential.divisionId);
        if (query.serviceLocationId && query.serviceLocationId !== assignedLocationId) throw new ForbiddenException('You cannot view transactions outside your assigned Service Location.');
        filter.divisionId = new Types.ObjectId(assignedLocationId);
      }
    }
    if (query.serviceLocationId) filter.divisionId = new Types.ObjectId(query.serviceLocationId);
    if (from || to) filter['timestamps.completedAt'] = { ...(from ? { $gte: from } : {}), ...(to ? { $lte: to } : {}) };
    if (query.q?.trim()) {
      const escaped = Array.from(query.q.trim()).map((char) => '^$.*+?()[]{}|\\'.includes(char) ? '\\' + char : char).join('');
      filter.$or = [
        { pickupCode: { $regex: escaped, $options: 'i' } },
        { 'customer.fullName': { $regex: escaped, $options: 'i' } },
        { 'employee.fullName': { $regex: escaped, $options: 'i' } },
        { 'location.name': { $regex: escaped, $options: 'i' } },
      ];
    }
    const sort: Record<string, 1 | -1> = query.sort === 'oldest' ? { 'timestamps.completedAt': 1, _id: 1 }
      : query.sort === 'amountHigh' ? { 'items.amount': -1, _id: -1 }
      : query.sort === 'amountLow' ? { 'items.amount': 1, _id: 1 }
      : { 'timestamps.completedAt': -1, _id: -1 };
    const productObjectId = new Types.ObjectId(productId);
    const [result] = await this.pickupModel!.aggregate([
      { $match: { status: 'COMPLETED', 'items.productId': productObjectId } },
      { $unwind: '$items' },
      { $lookup: { from: 'customerprofiles', localField: 'customerId', foreignField: 'userId', as: 'customer' } },
      { $lookup: { from: 'employeeprofiles', localField: 'assignment.employeeProfileId', foreignField: '_id', as: 'employee' } },
      { $lookup: { from: 'divisions', localField: 'divisionId', foreignField: '_id', as: 'location' } },
      { $match: { 'items.productId': productObjectId, ...filter } },
      { $lookup: { from: 'settlements', localField: '_id', foreignField: 'pickupId', pipeline: [{ $sort: { settledAt: -1, createdAt: -1 } }], as: 'settlementRows' } },
      { $facet: {
        summary: [{ $group: {
          _id: null,
          pickupIds: { $addToSet: '$_id' }, customerIds: { $addToSet: '$customerId' },
          totalWeightGrams: { $sum: { $cond: [{ $eq: [{ $ifNull: ['$items.unit', 'KG'] }, 'KG'] }, '$items.netWeightGrams', 0] } },
          totalPieces: { $sum: { $cond: [{ $in: ['$items.unit', ['PCS', 'PIECE']] }, '$items.pieceCount', 0] } },
          totalPaidPaise: { $sum: '$items.amount' },
          unvaluedLineCount: { $sum: { $cond: [{ $isNumber: '$items.amount' }, 0, 1] } },
          unvaluedKgLineCount: { $sum: { $cond: [{ $and: [{ $eq: [{ $ifNull: ['$items.unit', 'KG'] }, 'KG'] }, { $not: [{ $isNumber: '$items.amount' }] }] }, 1, 0] } },
          unvaluedPieceLineCount: { $sum: { $cond: [{ $and: [{ $in: ['$items.unit', ['PCS', 'PIECE']] }, { $not: [{ $isNumber: '$items.amount' }] }] }, 1, 0] } },
          kgAmountPaise: { $sum: { $cond: [{ $eq: [{ $ifNull: ['$items.unit', 'KG'] }, 'KG'] }, '$items.amount', 0] } },
          pieceAmountPaise: { $sum: { $cond: [{ $in: ['$items.unit', ['PCS', 'PIECE']] }, '$items.amount', 0] } },
          latestCollectionAt: { $max: '$timestamps.completedAt' },
        } }, { $project: { _id: 0, completedPickups: { $size: '$pickupIds' }, uniqueCustomers: { $size: { $filter: { input: '$customerIds', as: 'customerId', cond: { $ne: ['$$customerId', null] } } } }, totalWeightGrams: 1, totalPieces: 1, totalPaidPaise: 1, unvaluedLineCount: 1, unvaluedKgLineCount: 1, unvaluedPieceLineCount: 1, kgAmountPaise: 1, pieceAmountPaise: 1, latestCollectionAt: 1 } }],
        byLocation: [{ $group: { _id: '$divisionId', pickupIds: { $addToSet: '$_id' }, customerIds: { $addToSet: '$customerId' },
          totalWeightGrams: { $sum: { $cond: [{ $eq: [{ $ifNull: ['$items.unit', 'KG'] }, 'KG'] }, '$items.netWeightGrams', 0] } },
          totalPieces: { $sum: { $cond: [{ $in: ['$items.unit', ['PCS', 'PIECE']] }, '$items.pieceCount', 0] } },
          totalPaidPaise: { $sum: '$items.amount' } } },
          { $lookup: { from: 'divisions', localField: '_id', foreignField: '_id', as: 'location' } },
          { $project: { _id: 0, serviceLocationId: { $convert: { input: '$_id', to: 'string', onNull: null, onError: null } }, serviceLocationName: { $arrayElemAt: ['$location.name', 0] }, uniqueCustomers: { $size: { $filter: { input: '$customerIds', as: 'customerId', cond: { $ne: ['$$customerId', null] } } } },
            completedPickups: { $size: '$pickupIds' }, totalWeightGrams: 1, totalPieces: 1, totalPaidPaise: 1 } }],
        byEmployee: [{ $group: { _id: '$assignment.employeeProfileId', pickupIds: { $addToSet: '$_id' }, totalWeightGrams: { $sum: { $cond: [{ $eq: [{ $ifNull: ['$items.unit', 'KG'] }, 'KG'] }, '$items.netWeightGrams', 0] } }, totalPieces: { $sum: { $cond: [{ $in: ['$items.unit', ['PCS', 'PIECE']] }, '$items.pieceCount', 0] } }, totalPaidPaise: { $sum: '$items.amount' } } }, { $lookup: { from: 'employeeprofiles', localField: '_id', foreignField: '_id', as: 'employee' } }, { $project: { _id: 0, employeeId: { $convert: { input: '$_id', to: 'string', onNull: null, onError: null } }, employeeName: { $arrayElemAt: ['$employee.fullName', 0] }, completedPickups: { $size: '$pickupIds' }, totalWeightGrams: 1, totalPieces: 1, totalPaidPaise: 1 } }],
        collectionTrend: [{ $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: '$timestamps.completedAt', timezone: 'Asia/Kolkata' } }, pickupIds: { $addToSet: '$_id' }, totalWeightGrams: { $sum: { $cond: [{ $eq: [{ $ifNull: ['$items.unit', 'KG'] }, 'KG'] }, '$items.netWeightGrams', 0] } }, totalPieces: { $sum: { $cond: [{ $in: ['$items.unit', ['PCS', 'PIECE']] }, '$items.pieceCount', 0] } }, totalPaidPaise: { $sum: '$items.amount' } } }, { $sort: { _id: 1 } }, { $project: { _id: 0, date: '$_id', completedPickups: { $size: '$pickupIds' }, totalWeightGrams: 1, totalPieces: 1, totalPaidPaise: 1 } }],
        paymentBreakdown: [{ $group: { _id: { status: { $ifNull: [{ $arrayElemAt: ['$settlementRows.status', 0] }, 'UNAVAILABLE'] }, paymentType: { $ifNull: [{ $arrayElemAt: ['$settlementRows.type', 0] }, 'UNKNOWN'] } }, pickupIds: { $addToSet: '$_id' }, totalPaidPaise: { $sum: { $ifNull: ['$items.amount', 0] } } } }, { $project: { _id: 0, status: '$_id.status', paymentType: '$_id.paymentType', count: { $size: '$pickupIds' }, totalPaidPaise: 1 } }],
        total: [{ $count: 'count' }],
        items: [
          { $sort: sort }, { $skip: (page - 1) * limit }, { $limit: limit },
          { $lookup: { from: 'settlements', localField: '_id', foreignField: 'pickupId', pipeline: [{ $sort: { settledAt: -1, createdAt: -1 } }], as: 'settlement' } },
          { $lookup: { from: 'invoices', localField: '_id', foreignField: 'pickupId', as: 'invoice' } },
          { $lookup: { from: 'operations_pickup_receipts', localField: '_id', foreignField: 'pickupId', as: 'receipt' } },
          { $lookup: { from: 'divisions', localField: 'divisionId', foreignField: '_id', as: 'location' } },
          { $lookup: { from: 'customerprofiles', localField: 'customerId', foreignField: 'userId', as: 'customer' } },
          { $lookup: { from: 'employeeprofiles', localField: 'assignment.employeeProfileId', foreignField: '_id', as: 'employee' } },
          { $project: { _id: 0, pickupId: { $toString: '$_id' }, pickupCode: 1, customerId: { $toString: '$customerId' }, customerName: { $arrayElemAt: ['$customer.fullName', 0] }, employeeName: { $arrayElemAt: ['$employee.fullName', 0] }, serviceLocationId: { $convert: { input: '$divisionId', to: 'string', onNull: null, onError: null } }, serviceLocationName: { $arrayElemAt: ['$location.name', 0] }, completedAt: '$timestamps.completedAt', pickupStatus: '$status', settlementStatus: { $arrayElemAt: ['$settlement.status', 0] }, settlementReference: { $ifNull: [{ $arrayElemAt: ['$settlement.upiReference', 0] }, { $arrayElemAt: ['$settlement.receiptNumber', 0] }] }, invoiceNumber: { $arrayElemAt: ['$invoice.invoiceNumber', 0] }, receiptId: { $convert: { input: { $arrayElemAt: ['$receipt._id', 0] }, to: 'string', onNull: null, onError: null } }, receiptReference: { $arrayElemAt: ['$receipt.pickupCode', 0] }, productNameSnapshot: '$items.productName', quantityGrams: '$items.netWeightGrams', pieceCount: { $ifNull: ['$items.pieceCount', 0] }, unit: { $ifNull: ['$items.unit', 'KG'] }, pricingModel: { $ifNull: ['$items.pricingModel', 'FIXED_PER_KG'] }, rateId: { $convert: { input: '$items.rateId', to: 'string', onNull: null, onError: null } }, appliedUnitRatePaise: { $ifNull: ['$items.appliedUnitRatePaise', '$items.ratePerKgSnapshot'] }, paidPaise: '$items.amount', employeeId: { $convert: { input: '$assignment.employeeProfileId', to: 'string', onNull: null, onError: null } } } },
        ],
      } },
    ]);
    const summary = result?.summary?.[0] ?? { completedPickups: 0, uniqueCustomers: 0, totalWeightGrams: 0, totalPieces: 0, totalPaidPaise: 0, unvaluedLineCount: 0, unvaluedKgLineCount: 0, unvaluedPieceLineCount: 0, kgAmountPaise: 0, pieceAmountPaise: 0, latestCollectionAt: null };
    return { summary: { ...summary,
      averageRealizedRatePerKgPaise: !summary.unvaluedKgLineCount && summary.totalWeightGrams > 0 ? Math.round(summary.kgAmountPaise * 1000 / summary.totalWeightGrams) : null,
      averageRealizedRatePerPiecePaise: !summary.unvaluedPieceLineCount && summary.totalPieces > 0 ? Math.round(summary.pieceAmountPaise / summary.totalPieces) : null,
    }, serviceLocationBreakdown: result?.byLocation ?? [], employeeBreakdown: result?.byEmployee ?? [], collectionTrend: result?.collectionTrend ?? [], paymentBreakdown: result?.paymentBreakdown ?? [], items: result?.items ?? [], total: result?.total?.[0]?.count ?? 0, page, limit };
  }

  async listAdminMaterials(query: {
    page?: string; limit?: string; q?: string; status?: string; categoryId?: string; sort?: string;
  }) {
    const page = Number(query.page ?? '1');
    const limit = Number(query.limit ?? '15');
    if (!Number.isInteger(page) || page < 1 || page > 1000 || !Number.isInteger(limit) || limit < 1 || limit > 50) {
      throw new BadRequestException('Invalid material pagination.');
    }
    if ((query.q?.length ?? 0) > 80) throw new BadRequestException('Material search is too long.');
    if (query.status && !['ACTIVE', 'INACTIVE', 'ARCHIVED'].includes(query.status)) throw new BadRequestException('Invalid material status.');
    if (query.categoryId && !isValidObjectId(query.categoryId)) throw new BadRequestException('Invalid category filter.');
    if (query.sort && !['name', 'display-order', 'rate-high', 'rate-low', 'updated-newest'].includes(query.sort)) {
      throw new BadRequestException('Invalid material sort.');
    }
    const pipeline: any[] = [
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
        archived: { $or: [{ $ne: [{ $ifNull: ['$archivedAt', null] }, null] }, { $ne: [{ $ifNull: ['$category.archivedAt', null] }, null] }] },
        effectiveActive: { $and: ['$isActive', '$category.isActive', { $eq: [{ $ifNull: ['$archivedAt', null] }, null] }, { $eq: [{ $ifNull: ['$category.archivedAt', null] }, null] }] },
      } },
    ];
    if (query.categoryId) pipeline.push({ $match: { categoryId: new Types.ObjectId(query.categoryId) } });
    if (query.status === 'ARCHIVED') pipeline.push({ $match: { archived: true } });
    else if (query.status) pipeline.push({ $match: { effectiveActive: query.status === 'ACTIVE', archived: false } });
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
          : query.sort === 'display-order'
            ? { 'category.displayOrder': 1, displayOrder: 1, _id: 1 }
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
          _id: 0, id: { $toString: '$_id' }, name: 1, code: 1, description: 1, isActive: 1, archivedAt: 1, displayOrder: 1,
          imageUrl: 1,
          pricingModel: { $ifNull: ['$pricingModel', 'FIXED_PER_KG'] },
          categoryId: { $toString: '$category._id' }, categoryName: '$category.name', categoryCode: '$category.code',
          categoryActive: '$category.isActive', categoryUpdatedAt: '$category.updatedAt', categoryIconUrl: '$category.iconUrl',
          pricingUnit: { $cond: [{ $eq: [{ $ifNull: ['$activeRate.pricingModel', '$pricingModel'] }, 'FIXED_PER_KG'] }, 'KG', 'PIECE'] }, activeRateId: { $toString: '$activeRate._id' },
          ratePerKgPaise: '$activeRate.ratePerKg', ratePerPiecePaise: '$activeRate.ratePerPiece',
          indicativeMinPerKgPaise: '$activeRate.indicativeMinPerKgPaise', indicativeMaxPerKgPaise: '$activeRate.indicativeMaxPerKgPaise',
          minimumPerPiecePaise: '$activeRate.minimumPerPiece', maximumPerPiecePaise: '$activeRate.maximumPerPiece',
          isSyntheticTestRate: { $eq: ['$activeRate.isSyntheticTestRate', true] },
          rateEffectiveFrom: '$activeRate.effectiveFrom',
          updatedAt: 1,
        } },
      ],
    } });
    const [result, categories, productCounts] = await Promise.all([
      this.productModel.aggregate(pipeline),
      this.categoryModel.find({}).select('name code description iconUrl isActive archivedAt updatedAt displayOrder').sort({ displayOrder: 1, name: 1 }).limit(200).lean(),
      this.productModel.aggregate([{ $group: { _id: '$categoryId', count: { $sum: 1 } } }]),
    ]);
    const row = result?.[0];
    const productCountByCategory = new Map(productCounts.map((count: any) => [String(count._id), count.count]));
    return {
      items: row?.items ?? [], total: row?.summary?.[0]?.total ?? 0, page, limit,
      summary: row?.summary?.[0] ?? { total: 0, active: 0, inactive: 0, unpriced: 0 },
      categories: categories.map((category: any) => ({
        id: String(category._id), name: category.name, code: category.code,
        description: category.description || '', iconUrl: category.iconUrl || null, isActive: category.isActive,
        archivedAt: category.archivedAt ?? null, updatedAt: category.updatedAt, displayOrder: category.displayOrder,
        productCount: productCountByCategory.get(String(category._id)) ?? 0,
      })),
    };
  }

  // --- Hierarchical Catalog for Public & Client Apps ---

  /**
   * Returns full catalog with categories, products, and their currently active rates.
   */
  async getFullCatalog() {
    const categories = await this.listCategories(true);
    const products = await this.listProducts(undefined, true);
    const activeRates = await this.getActiveRates({ includeSyntheticTestRates: true });
    const rateMap = new Map<string, ScrapRateDocument>();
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
            pricingModel: rate?.pricingModel ?? p.pricingModel ?? 'FIXED_PER_KG',
            description: p.description,
            imageUrl: p.imageUrl,
            emoji: p.emoji || cat.emoji || '',
            activeRate: rate
              ? {
                  id: rate._id.toString(),
                  isSyntheticTestRate: rate.isSyntheticTestRate === true,
                  pricingModel: rate.pricingModel ?? 'FIXED_PER_KG',
                  unit: rate.pricingModel === 'FIXED_PER_PIECE' || rate.pricingModel === 'RANGE_PER_PIECE' ? 'PCS' : 'KG',
                  ratePerKgPaise: rate.ratePerKg ?? null,
                  ratePerKgRupees: rate.ratePerKg != null ? (rate.ratePerKg / 100).toFixed(2) : null,
                  indicativeMinPerKgPaise: rate.indicativeMinPerKgPaise ?? null,
                  indicativeMaxPerKgPaise: rate.indicativeMaxPerKgPaise ?? null,
                  ratePerPiecePaise: rate.ratePerPiece ?? null,
                  minimumPerPiecePaise: rate.minimumPerPiece ?? null,
                  maximumPerPiecePaise: rate.maximumPerPiece ?? null,
                  effectiveFrom: rate.effectiveFrom,
                }
              : null,
          };
        });

      const pricedRates = catProducts
        .map((p) => p.activeRate?.ratePerKgPaise)
        .filter((r): r is number => typeof r === 'number');
      const minRate = pricedRates.length ? Math.min(...pricedRates) : null;

      return {
        id: cat._id.toString(),
        name: cat.name,
        code: cat.code,
        iconUrl: cat.iconUrl,
        emoji: cat.emoji || '',
        // Lowest customer rate (margin already applied) so apps can show "from ₹X/kg".
        startingRatePerKgPaise: minRate,
        startingRatePerKgRupees: minRate != null ? (minRate / 100).toFixed(2) : null,
        products: catProducts,
      };
    });
  }

  /**
   * Admin view of the catalog: every category and product (including hidden
   * ones) with the full active rate record (benchmark, margin, final rate).
   */
  async getAdminCatalog() {
    const [categories, products, activeRates] = await Promise.all([
      this.listCategories(false),
      this.listProducts(undefined, false),
      this.getActiveRates({ includeSyntheticTestRates: true }),
    ]);
    const rateMap = new Map<string, ScrapRateDocument>();
    for (const rate of activeRates) rateMap.set(rate.productId.toString(), rate);

    return categories.map((cat) => ({
      id: cat._id.toString(),
      name: cat.name,
      code: cat.code,
      iconUrl: cat.iconUrl,
      emoji: cat.emoji || '',
      displayOrder: cat.displayOrder,
      isActive: cat.isActive,
      updatedAt: (cat as any).updatedAt,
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
            updatedAt: (p as any).updatedAt,
            activeRate: rate
              ? {
                  id: rate._id.toString(),
                  isSyntheticTestRate: rate.isSyntheticTestRate === true,
                  ratePerKgPaise: rate.ratePerKg,
                  indicativeMinPerKgPaise: rate.indicativeMinPerKgPaise ?? null,
                  indicativeMaxPerKgPaise: rate.indicativeMaxPerKgPaise ?? null,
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

  // --- Time Slots & Weight Ranges ---

  async createTimeSlot(dto: CreateTimeSlotDto): Promise<TimeSlotDocument> {
    const startMinutes = parseTimeToMinutes(dto.startTime);
    const endMinutes = parseTimeToMinutes(dto.endTime);
    if (startMinutes === null || endMinutes === null || startMinutes >= endMinutes) {
      throw new BadRequestException('Enter a valid start and end time.');
    }
    const result = await this.transactionRunner.runInTransaction(async (session) => {
      const catalogRevision = await this.beginCatalogMutation(session, 'slotConfigurationVersion');
      const overlap = await this.slotModel.findOne({
        isActive: true, isArchived: { $ne: true },
        startTime: { $lt: dto.endTime }, endTime: { $gt: dto.startTime },
      }).session(session);
      if (overlap) throw new ConflictException(`The slot overlaps ${overlap.displayLabel || 'an existing active slot'}.`);
      const [created] = await this.slotModel.create([{
        startTime: dto.startTime,
        endTime: dto.endTime,
        startMinutes,
        endMinutes,
        timezone: 'Asia/Kolkata',
        displayLabel: formatTimeSlotLabel(dto.startTime, dto.endTime),
        maxPickups: dto.maxPickups ?? 10,
        displayOrder: dto.displayOrder ?? 0,
        isActive: true,
        isArchived: false,
        revision: 1,
      }], { session, ordered: true });
      return { created, catalogRevision };
    });
    await this.publishCatalogMutation('time-slots', result.catalogRevision);
    return result.created;
  }

  async listTimeSlots(activeOnly: boolean = true): Promise<TimeSlotDocument[]> {
    const filter = activeOnly ? { isActive: true, isArchived: { $ne: true } } : {};
    const slots = await this.slotModel.find(filter);
    slots.sort((a, b) =>
      (parseTimeToMinutes(a.startTime) ?? Number.MAX_SAFE_INTEGER) - (parseTimeToMinutes(b.startTime) ?? Number.MAX_SAFE_INTEGER) ||
      (parseTimeToMinutes(a.endTime) ?? Number.MAX_SAFE_INTEGER) - (parseTimeToMinutes(b.endTime) ?? Number.MAX_SAFE_INTEGER) ||
      String(a._id).localeCompare(String(b._id)),
    );
    for (const slot of slots) slot.displayLabel = formatTimeSlotLabel(slot.startTime, slot.endTime);
    return slots;
  }

  async updateTimeSlot(
    id: string,
    dto: { startTime?: string; endTime?: string; maxPickups?: number; isActive?: boolean; isArchived?: boolean; expectedRevision?: number },
  ): Promise<TimeSlotDocument> {
    const result = await this.transactionRunner.runInTransaction(async (session) => {
      const catalogRevision = await this.beginCatalogMutation(session, 'slotConfigurationVersion');
      const existing = await this.slotModel.findById(id).session(session);
      if (!existing) throw new NotFoundException(`Time slot ${id} not found`);
      if (dto.expectedRevision !== undefined && (existing.revision ?? 1) !== dto.expectedRevision) {
        throw new ConflictException('Time slot changed since it was loaded. Refresh and try again.');
      }
      const nextStart = dto.startTime ?? existing.startTime;
      const nextEnd = dto.endTime ?? existing.endTime;
      const startMinutes = parseTimeToMinutes(nextStart);
      const endMinutes = parseTimeToMinutes(nextEnd);
      if (startMinutes === null || endMinutes === null || startMinutes >= endMinutes) {
        throw new BadRequestException('Enter a valid start and end time.');
      }
      const nextArchived = dto.isArchived ?? existing.isArchived;
      if (dto.isActive === true && nextArchived) throw new BadRequestException('Unarchive this slot before activating it.');
      const nextActive = nextArchived ? false : dto.isActive ?? existing.isActive;
      if (nextActive && !nextArchived) {
        const overlap = await this.slotModel.findOne({
          _id: { $ne: existing._id }, isActive: true, isArchived: { $ne: true },
          startTime: { $lt: nextEnd }, endTime: { $gt: nextStart },
        }).session(session);
        if (overlap) throw new ConflictException(`The slot overlaps ${overlap.displayLabel || 'an existing active slot'}.`);
      }
      existing.startTime = nextStart;
      existing.endTime = nextEnd;
      existing.startMinutes = startMinutes;
      existing.endMinutes = endMinutes;
      existing.displayLabel = formatTimeSlotLabel(nextStart, nextEnd);
      if (dto.maxPickups !== undefined) existing.maxPickups = dto.maxPickups;
      if (dto.isActive !== undefined) existing.isActive = dto.isActive;
      if (dto.isArchived !== undefined) existing.isArchived = dto.isArchived;
      existing.revision = (existing.revision ?? 1) + 1;
      await existing.save({ session });
      return { updated: existing, catalogRevision };
    });
    await this.publishCatalogMutation('time-slots', result.catalogRevision);
    return result.updated;
  }

  async deleteTimeSlot(id: string): Promise<{ success: boolean; archived?: boolean; deleted?: boolean }> {
    const result = await this.transactionRunner.runInTransaction(async (session) => {
      const catalogRevision = await this.beginCatalogMutation(session, 'slotConfigurationVersion');
      const existing = await this.slotModel.findById(id).session(session);
      if (!existing) throw new NotFoundException(`Time slot ${id} not found`);
      const refs = await this.slotModel.db.collection('pickups').countDocuments({
        $or: [{ timeSlotId: existing._id }, { timeSlotId: String(existing._id) }],
      }, { session });
      if (refs > 0) {
        existing.isActive = false;
        existing.isArchived = true;
        existing.revision = (existing.revision ?? 1) + 1;
        await existing.save({ session });
        return { result: { success: true, archived: true }, catalogRevision };
      }
      await this.slotModel.deleteOne({ _id: existing._id }, { session });
      return { result: { success: true, deleted: true }, catalogRevision };
    });
    await this.publishCatalogMutation('time-slots', result.catalogRevision);
    return result.result;
  }

  async createWeightRange(dto: CreateWeightRangeDto): Promise<WeightRangeDocument> {
    const isOpenEnded = dto.isOpenEnded ?? dto.maxGrams === Number.MAX_SAFE_INTEGER;
    const maxGrams = isOpenEnded ? Number.MAX_SAFE_INTEGER : dto.maxGrams;
    this.validateWeightRange(dto.minGrams, maxGrams, isOpenEnded);
    if (!dto.name.trim() || !dto.displayLabel.trim()) throw new BadRequestException('Enter a range name and display label.');
    const result = await this.transactionRunner.runInTransaction(async (session) => {
      const catalogRevision = await this.beginCatalogMutation(session, 'weightRangeCatalogRevision');
      const overlap = await this.weightRangeModel.findOne({
        isActive: true, isArchived: { $ne: true },
        minGrams: { $lt: maxGrams }, maxGrams: { $gt: dto.minGrams },
      }).session(session);
      if (overlap) throw new ConflictException(`Weight range overlaps active range “${overlap.displayLabel}”. Ranges use minimum-inclusive and maximum-exclusive boundaries.`);
      const [created] = await this.weightRangeModel.create([{
        name: dto.name.trim(), displayLabel: dto.displayLabel.trim(), minGrams: dto.minGrams,
        maxGrams, isOpenEnded, displayOrder: dto.displayOrder ?? 0,
        isActive: true, isArchived: false, revision: 1,
      }], { session, ordered: true });
      return { created, catalogRevision };
    });
    await this.publishCatalogMutation('weight-ranges', result.catalogRevision);
    return result.created;
  }

  async updateWeightRange(id: string, dto: UpdateWeightRangeDto): Promise<WeightRangeDocument> {
    const result = await this.transactionRunner.runInTransaction(async (session) => {
      const catalogRevision = await this.beginCatalogMutation(session, 'weightRangeCatalogRevision');
      const existing = await this.weightRangeModel.findById(id).session(session);
      if (!existing) throw new NotFoundException(`Weight range ${id} not found`);
      if (dto.expectedRevision !== undefined && (existing.revision ?? 1) !== dto.expectedRevision) {
        throw new ConflictException('Weight range changed since it was loaded. Refresh and try again.');
      }
      const openEnded = dto.isOpenEnded ?? (dto.maxGrams === Number.MAX_SAFE_INTEGER || (dto.maxGrams === undefined && (existing.isOpenEnded || existing.maxGrams === Number.MAX_SAFE_INTEGER)));
      if (!openEnded && dto.isOpenEnded === false && dto.maxGrams === undefined && (existing.isOpenEnded || existing.maxGrams === Number.MAX_SAFE_INTEGER)) {
        throw new BadRequestException('Enter a maximum weight when changing an open-ended range to a bounded range.');
      }
      if (dto.isOpenEnded === true && dto.maxGrams !== undefined && dto.maxGrams !== Number.MAX_SAFE_INTEGER) {
        throw new BadRequestException('Open-ended ranges must use the canonical maximum weight value.');
      }
      const nextMin = dto.minGrams ?? existing.minGrams;
      const nextMax = openEnded ? Number.MAX_SAFE_INTEGER : dto.maxGrams ?? existing.maxGrams;
      this.validateWeightRange(nextMin, nextMax, openEnded);
      if (dto.displayLabel !== undefined && !dto.displayLabel.trim()) throw new BadRequestException('Display label cannot be empty.');
      const nextArchived = dto.isArchived ?? existing.isArchived;
      if (dto.isActive === true && nextArchived) throw new BadRequestException('Unarchive this range before activating it.');
      const nextActive = nextArchived ? false : dto.isActive ?? existing.isActive;
      if (nextActive && !nextArchived) {
        const overlap = await this.weightRangeModel.findOne({
          _id: { $ne: existing._id }, isActive: true, isArchived: { $ne: true },
          minGrams: { $lt: nextMax }, maxGrams: { $gt: nextMin },
        }).session(session);
        if (overlap) throw new ConflictException(`Weight range overlaps active range “${overlap.displayLabel}”. Ranges use minimum-inclusive and maximum-exclusive boundaries.`);
      }
      if (dto.name !== undefined) existing.name = dto.name.trim();
      if (dto.displayLabel !== undefined) existing.displayLabel = dto.displayLabel.trim();
      existing.minGrams = nextMin;
      existing.maxGrams = nextMax;
      existing.isOpenEnded = openEnded;
      if (dto.displayOrder !== undefined) existing.displayOrder = dto.displayOrder;
      existing.isActive = nextActive;
      existing.isArchived = nextArchived;
      existing.revision = (existing.revision ?? 1) + 1;
      await existing.save({ session });
      return { updated: existing, catalogRevision };
    });
    await this.publishCatalogMutation('weight-ranges', result.catalogRevision);
    return result.updated;
  }

  async deleteWeightRange(id: string): Promise<{ success: boolean; archived?: boolean; deleted?: boolean }> {
    const result = await this.transactionRunner.runInTransaction(async (session) => {
      const catalogRevision = await this.beginCatalogMutation(session, 'weightRangeCatalogRevision');
      const existing = await this.weightRangeModel.findById(id).session(session);
      if (!existing) throw new NotFoundException(`Weight range ${id} not found`);
      const refs = await this.weightRangeModel.db.collection('pickups').countDocuments({
        $or: [{ estimatedWeightRangeId: existing._id }, { estimatedWeightRangeId: String(existing._id) }],
      }, { session });
      if (refs > 0) {
        existing.isActive = false;
        existing.isArchived = true;
        existing.revision = (existing.revision ?? 1) + 1;
        await existing.save({ session });
        return { result: { success: true, archived: true }, catalogRevision };
      }
      await this.weightRangeModel.deleteOne({ _id: existing._id }, { session });
      return { result: { success: true, deleted: true }, catalogRevision };
    });
    await this.publishCatalogMutation('weight-ranges', result.catalogRevision);
    return result.result;
  }

  async listWeightRanges(activeOnly: boolean = true): Promise<WeightRangeDocument[]> {
    const filter = activeOnly ? { isActive: true, isArchived: { $ne: true } } : {};
    return this.weightRangeModel.find(filter).sort({ minGrams: 1, maxGrams: 1, _id: 1 });
  }

  private validateWeightRange(minGrams: number, maxGrams: number, isOpenEnded: boolean) {
    if (!Number.isSafeInteger(minGrams) || minGrams < 0) throw new BadRequestException('Minimum weight must be a non-negative whole gram value.');
    if (!Number.isSafeInteger(maxGrams) || maxGrams <= minGrams) throw new BadRequestException('Maximum weight must be greater than minimum weight.');
    if (minGrams % 100 !== 0 || (!isOpenEnded && maxGrams % 100 !== 0)) {
      throw new BadRequestException('Weight range values must use supported 0.1 kg precision.');
    }
    if (isOpenEnded !== (maxGrams === Number.MAX_SAFE_INTEGER)) {
      throw new BadRequestException('Open-ended ranges must use the canonical maximum weight value.');
    }
  }

  async getWeightRangeConflictReport() {
    const ranges = await this.weightRangeModel.find({ isActive: true, isArchived: { $ne: true } })
      .sort({ minGrams: 1, maxGrams: 1, _id: 1 }).lean();
    const conflicts: Array<{ first: Record<string, unknown>; second: Record<string, unknown> }> = [];
    for (let left = 0; left < ranges.length; left += 1) {
      for (let right = left + 1; right < ranges.length; right += 1) {
        const a = ranges[left]!;
        const b = ranges[right]!;
        if (a.minGrams < b.maxGrams && a.maxGrams > b.minGrams) {
          const summarize = (range: typeof a) => ({ id: String(range._id), label: range.displayLabel, minGrams: range.minGrams, maxGrams: range.maxGrams });
          conflicts.push({ first: summarize(a), second: summarize(b) });
        }
      }
    }
    return {
      applicableScope: 'GLOBAL',
      boundarySemantics: '[minimum, maximum): the minimum is included and the maximum is excluded, so adjacent ranges may share a boundary.',
      activeRangeCount: ranges.length,
      conflicts,
      remediationPlan: conflicts.length
        ? ['Review each reported pair with operations.', 'Choose the approved boundary and label for each range.', 'Edit or deactivate one range at a time; no records are changed by this report.', 'Re-run the report and confirm there are no remaining conflicts.']
        : ['No overlapping active ranges were found.'],
    };
  }

  /** Explicitly upgrades only the known legacy catalog, preserving legacy IDs for older clients. */
  async migrateDefaultWeightRanges(): Promise<{ migrated: boolean }> {
    const outcome = await this.transactionRunner.runInTransaction(async (session) => {
      const catalogRevision = await this.beginCatalogMutation(session, 'weightRangeCatalogRevision');
      const marker = 'weightRangesSevenV1';
      const already = await this.appSettingModel.findOne({ key: marker }).session(session).lean();
      if (already?.value === true) return { migrated: false, catalogRevision: null as number | null };
      const ranges = await this.weightRangeModel.find({ isActive: true }).session(session).lean();
      const legacy = ranges.find((r) => r.name === 'BULK' && r.minGrams === 50000 && r.maxGrams === 10000000);
      const firstFour = DEFAULT_WEIGHT_RANGES.slice(0, 4);
      if (!legacy || ranges.length !== 5 || firstFour.some((expected) => !ranges.some((r) => r.name === expected.name && r.minGrams === expected.minGrams && r.maxGrams === expected.maxGrams))) {
        throw new ConflictException('Catalog differs from the supported five-range configuration; review it before migrating.');
      }
      await this.appSettingModel.create([{ key: marker, value: true, description: 'Seven ranges enabled; legacy BULK remains available by ID' }], { session, ordered: true });
      await this.weightRangeModel.updateOne({ _id: legacy._id }, { $set: { isActive: false, isArchived: true }, $inc: { revision: 1 } }, { session, runValidators: true });
      await this.weightRangeModel.insertMany(DEFAULT_WEIGHT_RANGES.slice(4), { session });
      return { migrated: true, catalogRevision };
    });
    if (outcome.catalogRevision !== null) await this.publishCatalogMutation('weight-ranges', outcome.catalogRevision);
    return { migrated: outcome.migrated };
  }

  private async getBulkLimitKg(): Promise<number> {
    const setting = await this.appSettingModel.findOne({ key: 'bulkLimitKg' }).lean();
    const value = setting?.value;
    const n = typeof value === 'number' ? value : Number(value);
    return Number.isFinite(n) && n >= 0 ? n : DEFAULT_BULK_LIMIT_KG;
  }

  /** Customer booking catalog. Every active global range is returned in numerical order. */
  async listCustomerWeightRanges(): Promise<{
    bulkLimitKg: number;
    catalogRevision: number;
    ranges: Array<Record<string, any>>;
  }> {
    const [allRanges, bulkLimitKg, revisionSetting] = await Promise.all([
      this.listWeightRanges(true),
      this.getBulkLimitKg(),
      this.appSettingModel.findOne({ key: 'weightRangeCatalogRevision' }).lean(),
    ]);
    const catalogRevision = Number(revisionSetting?.value);

    return {
      bulkLimitKg,
      catalogRevision: Number.isSafeInteger(catalogRevision) && catalogRevision >= 0 ? catalogRevision : 0,
      ranges: allRanges.map((r) => {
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
          isOpenEnded: r.isOpenEnded === true || r.maxGrams === Number.MAX_SAFE_INTEGER,
          revision: r.revision ?? 1,
          scope: 'GLOBAL',
          minKg,
          maxKg,
          displayOrder: r.displayOrder,
          isActive: r.isActive,
          isBulk,
        };
      }),
    };
  }

  // --- Default Seed Utility ---

  /** Idempotently activates the finalized catalog and archives every obsolete record. */
  async ensureDefaultCatalog(systemUserId: string): Promise<string> {
    this.assertSafeCatalogReplacementTarget();
    const result = await this.transactionRunner.runInTransaction(async (session) => {
      const existingCategories = await this.categoryModel.find({}).session(session).lean();
      const existingProducts = await this.productModel.find({}).session(session).lean();
      const plan = planFinalCatalogReplacement(
        existingCategories as unknown as ExistingCatalogCategory[],
        existingProducts as unknown as ExistingCatalogProduct[],
      );
      if (plan.conflicts.length) throw new ConflictException(plan.conflicts.join('; '));

      const categoryIds = new Map<string, string>();
      let createdCategories = 0;
      let updatedCategories = 0;
      let createdProducts = 0;
      let updatedProducts = 0;
      const now = new Date();

      for (const row of plan.categoryRows) {
        const fields = {
          name: row.wanted.name, code: row.wanted.code, displayOrder: row.wanted.displayOrder,
          emoji: row.wanted.emoji, isActive: true, archivedAt: null,
        };
        if (row.existing) {
          const existing = row.existing;
          const changed = Object.entries(fields).some(([key, value]) => {
            const current = existing[key];
            return key === 'archivedAt' ? current != null : current !== value;
          });
          if (changed) {
            await this.categoryModel.updateOne({ _id: String(existing._id) }, { $set: fields }, { session, runValidators: true });
            updatedCategories += 1;
          }
          categoryIds.set(row.wanted.code, String(existing._id));
        } else {
          const [created] = await this.categoryModel.create([fields], { session, ordered: true });
          categoryIds.set(row.wanted.code, String(created._id));
          createdCategories += 1;
        }
      }

      for (const row of plan.productRows) {
        const categoryId = categoryIds.get(row.categoryCode);
        if (!categoryId) throw new ConflictException(`Missing target category ${row.categoryCode} for ${row.wanted.code}.`);
        const fields = {
          categoryId, name: row.wanted.name, code: row.wanted.code,
          displayOrder: row.displayOrder, isActive: true, archivedAt: null,
        };
        if (row.existing) {
          const existing = row.existing;
          const changed = Object.entries(fields).some(([key, value]) => {
            const current = existing[key];
            if (key === 'archivedAt') return current != null;
            return key === 'categoryId' ? String(current) !== String(value) : current !== value;
          });
          if (changed) {
            await this.productModel.updateOne({ _id: String(existing._id) }, { $set: fields }, { session, runValidators: true });
            updatedProducts += 1;
          }
        } else {
          // Schema defaults retain the established KG model; no rate is created here.
          await this.productModel.create([fields], { session, ordered: true });
          createdProducts += 1;
        }
      }

      const obsoleteCategories = plan.categoriesToArchive.filter((item) => item.isActive !== false || item.archivedAt == null);
      const obsoleteProducts = plan.productsToArchive.filter((item) => item.isActive !== false || item.archivedAt == null);
      if (obsoleteProducts.length) {
        await this.productModel.updateMany({ _id: { $in: obsoleteProducts.map((item) => String(item._id)) } },
          { $set: { isActive: false, archivedAt: now } }, { session, runValidators: true });
      }
      if (obsoleteCategories.length) {
        await this.categoryModel.updateMany({ _id: { $in: obsoleteCategories.map((item) => String(item._id)) } },
          { $set: { isActive: false, archivedAt: now } }, { session, runValidators: true });
      }

      const archivedCategories = obsoleteCategories.length;
      const archivedProducts = obsoleteProducts.length;
      const changed = createdCategories + updatedCategories + createdProducts + updatedProducts + archivedCategories + archivedProducts;
      if (changed) {
        const actorId = isValidObjectId(systemUserId) ? systemUserId : SYSTEM_USER_ID;
        await this.recordCatalogAudit('SCRAP_CATALOG_REPLACED', 'scrapcatalog', 'final-scrap-catalog-v1', actorId, {
          categoryCount: FINAL_SCRAP_CATALOG.length,
          productCount: FINAL_SCRAP_CATALOG.reduce((total, category) => total + category.products.length, 0),
          createdCategories, updatedCategories, createdProducts, updatedProducts,
          archivedCategories, archivedProducts, ratesCreated: 0, historicalRatesPreserved: true,
        }, session);
      }
      return changed
        ? `Final catalog reconciled: 5 categories, 43 active products; ${archivedProducts} obsolete products archived; existing rates preserved and no rates invented.`
        : 'Final catalog already reconciled: 5 categories, 43 active products; no changes made.';
    });
    return result;
  }

  private assertSafeCatalogReplacementTarget() {
    const deployment = [process.env.NODE_ENV, process.env.APP_ENV, process.env.DEPLOYMENT_ENV]
      .filter(Boolean).join(' ');
    const databaseName = String(this.categoryModel.db?.name || '').trim().toLowerCase();
    const allowedDatabase = /^(asli_?kaata)_(staging|development|dev|local|qa)$/i.test(databaseName) || databaseName === 'test';
    if (/prod|production|live/i.test(deployment) || !allowedDatabase) {
      throw new ForbiddenException('Catalog replacement is limited to an identified non-production development or staging database.');
    }
  }
  /**
   * Reconciles the scrap category and product catalog only. Weight ranges and
   * time slots remain Admin-managed and are never recreated by this action.
   */
  async seedDefaultCatalog(systemUserId: string): Promise<string> {
    return this.ensureDefaultCatalog(systemUserId);
  }
}
