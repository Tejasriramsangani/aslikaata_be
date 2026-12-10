import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  OnModuleInit,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { ScrapType, ScrapTypeDocument, ScrapTypeMappingMode } from './schemas/scrap-type.schema.js';
import { ScrapCategory, ScrapCategoryDocument } from './schemas/scrap-category.schema.js';
import { ScrapProduct, ScrapProductDocument } from './schemas/scrap-product.schema.js';
import { exactScrapTypeCodePattern, normalizeScrapTypeCode } from './scrap-type-code.js';
import { AppSetting, AppSettingDocument } from '../routing/schemas/app-setting.schema.js';
import { AuditLog, AuditLogDocument } from '../../common/audit/audit-log.schema.js';
import {
  ArchiveScrapTypeDto,
  CreateScrapTypeDto,
  ReorderScrapTypesDto,
  UpdateScrapTypeDto,
  UpdateScrapTypeStatusDto,
} from './dto/scrap-type.dto.js';

export interface SeedScrapTypeDefinition {
  code: string;
  name: string;
  fallbackEmoji: string;
  displayOrder: number;
  productMatchTerms?: string[];
}

export const INITIAL_SCRAP_TYPES: SeedScrapTypeDefinition[] = [
  { code: 'paper_cardboard_plastic', name: 'Paper / Cardboard / Plastic', fallbackEmoji: '📦', displayOrder: 1, productMatchTerms: ['newspaper', 'cardboard', 'paper', 'plastic'] },
  { code: 'small_appliances', name: 'Small Appliances', fallbackEmoji: '🌀', displayOrder: 2, productMatchTerms: ['fan', 'mixer', 'toaster', 'iron press', 'small appliance'] },
  { code: 'iron', name: 'Iron', fallbackEmoji: '🔩', displayOrder: 3, productMatchTerms: ['iron'] },
  { code: 'fridge_washing_microwave', name: 'Fridge / Washing Machine / Microwave', fallbackEmoji: '🧊', displayOrder: 4, productMatchTerms: ['fridge', 'refrigerator', 'washing machine', 'microwave'] },
  { code: 'aluminium_copper_brass', name: 'Aluminium / Copper / Brass', fallbackEmoji: '🔧', displayOrder: 5, productMatchTerms: ['aluminium', 'copper', 'brass'] },
  { code: 'bike_scooter_car', name: 'Bike / Scooter / Car', fallbackEmoji: '🛵', displayOrder: 6, productMatchTerms: ['bike', 'scooter', 'car'] },
  { code: 'stainless_steel', name: 'Stainless Steel', fallbackEmoji: '🥣', displayOrder: 7, productMatchTerms: ['stainless steel', 'steel'] },
  { code: 'clothes_glass', name: 'Clothes / Glass', fallbackEmoji: '🪟', displayOrder: 8, productMatchTerms: ['clothes', 'glass'] },
  { code: 'ac', name: 'AC', fallbackEmoji: '❄️', displayOrder: 9, productMatchTerms: ['ac', 'air conditioner'] },
  { code: 'laptop_cpu', name: 'Laptop / CPU', fallbackEmoji: '💻', displayOrder: 10, productMatchTerms: ['laptop', 'cpu'] },
  { code: 'water_taps', name: 'Water Taps', fallbackEmoji: '🚰', displayOrder: 11, productMatchTerms: ['tap'] },
  { code: 'inverter_battery', name: 'Inverter Battery', fallbackEmoji: '🔋', displayOrder: 12, productMatchTerms: ['battery', 'inverter'] },
  { code: 'others', name: 'Others', fallbackEmoji: '♻️', displayOrder: 13 },
];

const SEED_SETTING_KEY = 'scrap_types_v1_seeded';

@Injectable()
export class ScrapTypesService implements OnModuleInit {
  constructor(
    @InjectModel(ScrapType.name) private readonly scrapTypeModel: Model<ScrapTypeDocument>,
    @InjectModel(ScrapCategory.name) private readonly categoryModel: Model<ScrapCategoryDocument>,
    @InjectModel(ScrapProduct.name) private readonly productModel: Model<ScrapProductDocument>,
    @InjectModel(AppSetting.name) private readonly appSettingModel: Model<AppSettingDocument>,
    @InjectModel(AuditLog.name) private readonly auditLogModel: Model<AuditLogDocument>,
  ) {}

  async onModuleInit() {
    await this.ensureInitialScrapTypes();
  }

  async ensureInitialScrapTypes() {
    try {
      const alreadySeeded = await this.appSettingModel.findOne({ key: SEED_SETTING_KEY }).lean();
      if (alreadySeeded) return;

      const existingCount = await this.scrapTypeModel.countDocuments();
      if (existingCount === 0) {
        const activeProducts = await this.productModel
          .find({ isActive: true, archivedAt: null })
          .select('_id name imageUrl')
          .lean();

        for (const def of INITIAL_SCRAP_TYPES) {
          const matchedProducts = (def.productMatchTerms || []).length
            ? activeProducts.filter((p) =>
                def.productMatchTerms!.some((term) => p.name.toLowerCase().includes(term)),
              )
            : [];
          const mappedProductIds = matchedProducts.map((p) => p._id.toString());
          const firstImg = matchedProducts.find((p) => Boolean((p as { imageUrl?: string }).imageUrl)) as
            | { imageUrl?: string }
            | undefined;

          await this.scrapTypeModel.updateOne(
            { code: def.code },
            {
              $setOnInsert: {
                code: def.code,
                name: def.name,
                description: '',
                imageUrl: firstImg?.imageUrl ?? null,
                imageSource: firstImg?.imageUrl ? 'CATALOG_PRODUCT' : 'DEFAULT',
                fallbackEmoji: def.fallbackEmoji,
                mappingMode: mappedProductIds.length > 0 ? 'PRODUCTS' : 'INDEPENDENT',
                mappedCategoryIds: [],
                mappedProductIds,
                displayOrder: def.displayOrder,
                isActive: true,
                archivedAt: null,
                version: 1,
              },
            },
            { upsert: true },
          );
        }
      }

      await this.appSettingModel.updateOne(
        { key: SEED_SETTING_KEY },
        { $setOnInsert: { key: SEED_SETTING_KEY, value: true } },
        { upsert: true },
      );
    } catch {
      // Never block server boot if optional seed encounters a transient error
    }
  }

  private normalizeCode(input: string): string {
    return input
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 64);
  }

  private async validateCatalogueAssociations(
    mappingMode: ScrapTypeMappingMode,
    rawCategoryIds: string[] = [],
    rawProductIds: string[] = [],
  ) {
    if (mappingMode === 'INDEPENDENT') {
      return { mappedCategoryIds: [] as string[], mappedProductIds: [] as string[] };
    }

    const catIds = Array.from(new Set(rawCategoryIds.map(String)));
    const prodIds = Array.from(new Set(rawProductIds.map(String)));

    if (catIds.some((id) => !Types.ObjectId.isValid(id))) {
      throw new BadRequestException('Invalid catalogue category reference.');
    }
    if (prodIds.some((id) => !Types.ObjectId.isValid(id))) {
      throw new BadRequestException('Invalid catalogue product reference.');
    }

    if (catIds.length > 0) {
      const existingCats = await this.categoryModel
        .find({ _id: { $in: catIds }, archivedAt: null })
        .select('_id')
        .lean();
      if (existingCats.length !== catIds.length) {
        throw new BadRequestException('One or more selected catalogue categories are invalid or archived.');
      }
    }

    const uniqueProdIds = Array.from(new Set(prodIds.map(String).filter(Boolean)));
    if (uniqueProdIds.length > 0) {
      const foundProds = await this.productModel
        .find({ _id: { $in: uniqueProdIds } })
        .select('_id name code archivedAt')
        .lean();
      const byId = new Map(foundProds.map((p) => [String(p._id), p]));
      const missingIds = uniqueProdIds.filter((id) => !byId.has(id));
      const archivedProds = uniqueProdIds
        .map((id) => byId.get(id))
        .filter((p): p is NonNullable<typeof p> => Boolean(p && p.archivedAt != null));
      if (archivedProds.length > 0) {
        const names = archivedProds.map((p) => p.name || p.code || String(p._id)).join(', ');
        throw new BadRequestException(`Selected product(s) have been archived: ${names}. Remove them and try again.`);
      }
      if (missingIds.length > 0) {
        throw new BadRequestException(`Selected product(s) no longer exist (${missingIds.join(', ')}). Refresh and try again.`);
      }
    }

    if (mappingMode === 'CATEGORIES') {
      if (catIds.length === 0) throw new BadRequestException('Select at least one catalogue category.');
      return { mappedCategoryIds: catIds, mappedProductIds: [] as string[] };
    }
    if (mappingMode === 'PRODUCTS') {
      if (prodIds.length === 0) throw new BadRequestException('Select at least one catalogue product.');
      return { mappedCategoryIds: [] as string[], mappedProductIds: prodIds };
    }
    if (catIds.length === 0 && prodIds.length === 0) {
      throw new BadRequestException('Select at least one category or product, or choose Independent.');
    }
    return { mappedCategoryIds: catIds, mappedProductIds: prodIds };
  }

  private async resolveEnrichedList(docs: ScrapTypeDocument[]) {
    const [categories, products] = await Promise.all([
      this.categoryModel.find({ archivedAt: null }).select('_id name code iconUrl isActive').lean(),
      this.productModel.find({ archivedAt: null }).select('_id name code categoryId imageUrl isActive pricingModel').lean(),
    ]);

    const catById = new Map(categories.map((c) => [c._id.toString(), c]));
    const prodById = new Map(products.map((p) => [p._id.toString(), p]));
    const activeProdsByCat = new Map<string, typeof products>();
    for (const p of products) {
      if (!p.isActive) continue;
      const cid = p.categoryId?.toString();
      if (!cid) continue;
      const arr = activeProdsByCat.get(cid) || [];
      arr.push(p);
      activeProdsByCat.set(cid, arr);
    }

    return docs.map((doc) => {
      const mappedCategories = (doc.mappedCategoryIds || [])
        .map((id) => catById.get(id))
        .filter((c): c is NonNullable<typeof c> => Boolean(c))
        .map((c) => ({ id: c._id.toString(), name: c.name, code: c.code, isActive: c.isActive }));

      const directProducts = (doc.mappedProductIds || [])
        .map((id) => prodById.get(id))
        .filter((p): p is NonNullable<typeof p> => Boolean(p));

      const resolvedMap = new Map<string, { id: string; name: string; code: string; categoryId: string; isActive: boolean; pricingModel: string }>();
      for (const cid of doc.mappedCategoryIds || []) {
        for (const p of activeProdsByCat.get(cid) || []) {
          resolvedMap.set(p._id.toString(), {
            id: p._id.toString(),
            name: p.name,
            code: p.code,
            categoryId: p.categoryId?.toString() || '',
            isActive: Boolean(p.isActive),
            pricingModel: p.pricingModel || 'FIXED_PER_KG',
          });
        }
      }
      for (const p of directProducts) {
        if (!p.isActive) continue;
        resolvedMap.set(p._id.toString(), {
          id: p._id.toString(),
          name: p.name,
          code: p.code,
          categoryId: p.categoryId?.toString() || '',
          isActive: Boolean(p.isActive),
          pricingModel: p.pricingModel || 'FIXED_PER_KG',
        });
      }

      const resolvedProducts = Array.from(resolvedMap.values());
      return {
        id: doc._id.toString(),
        code: doc.code,
        name: doc.name,
        description: doc.description || '',
        imageUrl: doc.imageUrl ?? null,
        imageSource: doc.imageSource || 'DEFAULT',
        fallbackEmoji: doc.fallbackEmoji || '♻️',
        mappingMode: doc.mappingMode || 'INDEPENDENT',
        mappedCategoryIds: doc.mappedCategoryIds || [],
        mappedProductIds: doc.mappedProductIds || [],
        mappedCategories,
        mappedProducts: directProducts.map((p) => ({
          id: p._id.toString(),
          name: p.name,
          code: p.code,
          categoryId: p.categoryId?.toString() || '',
          isActive: Boolean(p.isActive),
        })),
        resolvedProductIds: resolvedProducts.map((p) => p.id),
        resolvedProducts,
        displayOrder: doc.displayOrder ?? 0,
        isActive: Boolean(doc.isActive),
        archivedAt: doc.archivedAt ?? null,
        version: doc.version ?? 1,
        createdAt: (doc as unknown as { createdAt?: Date }).createdAt ?? null,
        updatedAt: (doc as unknown as { updatedAt?: Date }).updatedAt ?? null,
      };
    });
  }

  async listAdminScrapTypes(query?: { q?: string; status?: string }) {
    const filter: Record<string, unknown> = {};
    if (query?.status === 'ACTIVE') {
      filter.isActive = true;
      filter.archivedAt = null;
    } else if (query?.status === 'INACTIVE') {
      filter.isActive = false;
      filter.archivedAt = null;
    } else if (query?.status === 'ARCHIVED') {
      filter.archivedAt = { $ne: null };
    } else {
      filter.archivedAt = null;
    }

    if (query?.q?.trim()) {
      const escaped = query.q.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      filter.$or = [
        { name: { $regex: escaped, $options: 'i' } },
        { code: { $regex: escaped, $options: 'i' } },
        { description: { $regex: escaped, $options: 'i' } },
      ];
    }

    const [docs, totalCount, activeCount, inactiveCount] = await Promise.all([
      this.scrapTypeModel.find(filter).sort({ displayOrder: 1, createdAt: 1 }).exec(),
      this.scrapTypeModel.countDocuments({ archivedAt: null }),
      this.scrapTypeModel.countDocuments({ archivedAt: null, isActive: true }),
      this.scrapTypeModel.countDocuments({ archivedAt: null, isActive: false }),
    ]);

    const items = await this.resolveEnrichedList(docs);
    return {
      items,
      summary: {
        total: totalCount,
        active: activeCount,
        inactive: inactiveCount,
      },
    };
  }

  async getAdminScrapType(id: string) {
    if (!Types.ObjectId.isValid(id)) throw new BadRequestException('Invalid scrap type ID.');
    const doc = await this.scrapTypeModel.findById(id).exec();
    if (!doc) throw new NotFoundException('Scrap type not found.');
    const [enriched] = await this.resolveEnrichedList([doc]);
    return enriched;
  }

  async createScrapType(dto: CreateScrapTypeDto, actorId: string) {
    const name = dto.name?.trim();
    if (!name) throw new BadRequestException('Display name is required.');

    const baseCode = this.normalizeCode(dto.code || name);
    if (!baseCode) throw new BadRequestException('A valid identifier code is required.');

    const existing = await this.scrapTypeModel.findOne({ code: exactScrapTypeCodePattern(baseCode) }).lean();
    if (existing) {
      throw new ConflictException(`A scrap type with identifier "${baseCode}" already exists.`);
    }

    const mappingMode: ScrapTypeMappingMode = dto.mappingMode || 'INDEPENDENT';
    const { mappedCategoryIds, mappedProductIds } = await this.validateCatalogueAssociations(
      mappingMode,
      dto.mappedCategoryIds,
      dto.mappedProductIds,
    );

    const maxOrderDoc = await this.scrapTypeModel
      .findOne({ archivedAt: null })
      .sort({ displayOrder: -1 })
      .select('displayOrder')
      .lean();
    const displayOrder = dto.displayOrder ?? ((maxOrderDoc?.displayOrder ?? 0) + 1);

    const created = await this.scrapTypeModel.create({
      code: baseCode,
      name,
      description: dto.description?.trim() || '',
      imageUrl: dto.imageUrl ?? null,
      imageSource: dto.imageUrl ? dto.imageSource || 'CUSTOM_UPLOAD' : 'DEFAULT',
      fallbackEmoji: dto.fallbackEmoji?.trim() || '♻️',
      mappingMode,
      mappedCategoryIds,
      mappedProductIds,
      displayOrder,
      isActive: dto.isActive ?? true,
      archivedAt: null,
      createdBy: actorId,
      updatedBy: actorId,
      version: 1,
    });

    await this.recordAudit('SCRAP_TYPE_CREATED', created._id.toString(), actorId, {
      code: created.code,
      name: created.name,
      mappingMode,
      mappedCategoryIds,
      mappedProductIds,
    });

    const [enriched] = await this.resolveEnrichedList([created]);
    return enriched;
  }

  async updateScrapType(id: string, dto: UpdateScrapTypeDto, actorId: string) {
    if (!Types.ObjectId.isValid(id)) throw new BadRequestException('Invalid scrap type ID.');
    const doc = await this.scrapTypeModel.findById(id).exec();
    if (!doc) throw new NotFoundException('Scrap type not found.');

    if (dto.expectedVersion !== undefined && doc.version !== dto.expectedVersion) {
      throw new ConflictException('This scrap type was updated by another administrator. Refresh and try again.');
    }

    if (dto.name !== undefined) {
      const nextName = dto.name.trim();
      if (!nextName) throw new BadRequestException('Display name cannot be empty.');
      doc.name = nextName;
    }
    if (dto.description !== undefined) {
      doc.description = dto.description.trim();
    }
    if (dto.imageUrl !== undefined) {
      doc.imageUrl = dto.imageUrl || null;
      doc.imageSource = dto.imageUrl ? dto.imageSource || doc.imageSource || 'CUSTOM_UPLOAD' : 'DEFAULT';
    } else if (dto.imageSource !== undefined) {
      doc.imageSource = dto.imageSource;
    }
    if (dto.fallbackEmoji !== undefined) {
      doc.fallbackEmoji = dto.fallbackEmoji.trim() || '♻️';
    }
    if (dto.displayOrder !== undefined) {
      doc.displayOrder = dto.displayOrder;
    }
    if (dto.isActive !== undefined) {
      doc.isActive = dto.isActive;
    }

    if (
      dto.mappingMode !== undefined ||
      dto.mappedCategoryIds !== undefined ||
      dto.mappedProductIds !== undefined
    ) {
      const nextMode = dto.mappingMode || doc.mappingMode;
      const { mappedCategoryIds, mappedProductIds } = await this.validateCatalogueAssociations(
        nextMode,
        dto.mappedCategoryIds ?? doc.mappedCategoryIds,
        dto.mappedProductIds ?? doc.mappedProductIds,
      );
      doc.mappingMode = nextMode;
      doc.mappedCategoryIds = mappedCategoryIds;
      doc.mappedProductIds = mappedProductIds;
    }

    doc.updatedBy = actorId;
    doc.version = (doc.version ?? 1) + 1;
    await doc.save();

    await this.recordAudit('SCRAP_TYPE_UPDATED', doc._id.toString(), actorId, {
      code: doc.code,
      name: doc.name,
      mappingMode: doc.mappingMode,
      isActive: doc.isActive,
      version: doc.version,
    });

    const [enriched] = await this.resolveEnrichedList([doc]);
    return enriched;
  }

  async setScrapTypeStatus(id: string, dto: UpdateScrapTypeStatusDto, actorId: string) {
    if (!Types.ObjectId.isValid(id)) throw new BadRequestException('Invalid scrap type ID.');
    const doc = await this.scrapTypeModel.findById(id).exec();
    if (!doc) throw new NotFoundException('Scrap type not found.');
    if (dto.expectedVersion !== undefined && doc.version !== dto.expectedVersion) {
      throw new ConflictException('This scrap type was updated by another administrator. Refresh and try again.');
    }

    doc.isActive = dto.isActive;
    doc.updatedBy = actorId;
    doc.version = (doc.version ?? 1) + 1;
    await doc.save();

    await this.recordAudit('SCRAP_TYPE_STATUS_CHANGED', doc._id.toString(), actorId, {
      code: doc.code,
      isActive: doc.isActive,
    });

    const [enriched] = await this.resolveEnrichedList([doc]);
    return enriched;
  }

  async setScrapTypeArchived(id: string, dto: ArchiveScrapTypeDto, actorId: string) {
    if (!Types.ObjectId.isValid(id)) throw new BadRequestException('Invalid scrap type ID.');
    const doc = await this.scrapTypeModel.findById(id).exec();
    if (!doc) throw new NotFoundException('Scrap type not found.');

    doc.archivedAt = dto.archived ? new Date() : null;
    if (dto.archived) doc.isActive = false;
    doc.updatedBy = actorId;
    doc.version = (doc.version ?? 1) + 1;
    await doc.save();

    await this.recordAudit(
      dto.archived ? 'SCRAP_TYPE_ARCHIVED' : 'SCRAP_TYPE_RESTORED',
      doc._id.toString(),
      actorId,
      { code: doc.code, archived: dto.archived },
    );

    const [enriched] = await this.resolveEnrichedList([doc]);
    return enriched;
  }

  async reorderScrapTypes(dto: ReorderScrapTypesDto, actorId: string) {
    const ids = Array.from(new Set(dto.orderedIds));
    await Promise.all(
      ids.map((id, index) =>
        this.scrapTypeModel.updateOne(
          { _id: id },
          { $set: { displayOrder: index + 1, updatedBy: actorId }, $inc: { version: 1 } },
        ),
      ),
    );
    await this.recordAudit('SCRAP_TYPES_REORDERED', ids.join(','), actorId, { orderedIds: ids });
    return this.listAdminScrapTypes();
  }

  async listActiveCustomerScrapTypes() {
    const docs = await this.scrapTypeModel
      .find({ isActive: true, archivedAt: null })
      .sort({ displayOrder: 1, createdAt: 1 })
      .select('_id code name imageUrl fallbackEmoji displayOrder mappedCategoryIds mappedProductIds mappingMode')
      .lean();

    const enriched = await this.resolveEnrichedList(docs as any);
    return enriched.map((doc) => ({
      id: doc.id,
      code: doc.code,
      name: doc.name,
      imageUrl: doc.imageUrl ?? null,
      fallbackEmoji: doc.fallbackEmoji || '♻️',
      displayOrder: doc.displayOrder ?? 0,
      resolvedProducts: doc.resolvedProducts.map((product: any) => ({ id: product.id, pricingModel: product.pricingModel })),
    }));
  }

  async resolveActiveByCodes(codes: string[]) {
    const docs = await this.scrapTypeModel
      .find({ code: { $in: codes.map(exactScrapTypeCodePattern) }, isActive: true, archivedAt: null })
      .exec();
    const seen = new Set<string>();
    for (const doc of docs) {
      const key = normalizeScrapTypeCode(doc.code);
      if (seen.has(key)) throw new ConflictException(`Scrap type identifier "${doc.code}" is ambiguous by case.`);
      seen.add(key);
    }
    return this.resolveEnrichedList(docs);
  }

  /** Resolve labels for saved pickup history without applying current active/archive filters. */
  private async historicalNameByCode(codes: string[]): Promise<Map<string, string>> {
    const uniqueCodes = Array.from(new Set(codes.map(normalizeScrapTypeCode).filter(Boolean)));
    if (!uniqueCodes.length) return new Map();
    const docs = await this.scrapTypeModel
      .find({ code: { $in: uniqueCodes.map(exactScrapTypeCodePattern) } })
      .select('code name')
      .lean()
      .exec();
    const grouped = new Map<string, Array<{ code: string; name: string }>>();
    for (const doc of docs) {
      const key = normalizeScrapTypeCode(doc.code);
      grouped.set(key, [...(grouped.get(key) || []), doc]);
    }
    return new Map(Array.from(grouped.entries())
      .filter(([, matches]) => matches.length === 1 && Boolean(matches[0].name?.trim()))
      .map(([key, matches]) => [key, matches[0].name.trim()]));
  }

  /** Add readable names to pickup API views while preserving their stored fields verbatim. */
  async withPickupScrapTypeNames<T extends Record<string, any>>(pickups: T[]): Promise<Array<T & { selectedScrapTypeNames: string[] }>> {
    const codes = pickups.flatMap((pickup) => [
      ...(Array.isArray(pickup.selectedScrapTypes) ? pickup.selectedScrapTypes : []),
      ...(Array.isArray(pickup.selectedScrapTypeSnapshots)
        ? pickup.selectedScrapTypeSnapshots.filter((snapshot: any) => !snapshot?.name?.trim()).map((snapshot: any) => snapshot.code)
        : []),
    ]).filter((code): code is string => typeof code === 'string' && Boolean(code.trim()));
    const namesByCode = await this.historicalNameByCode(codes);

    return pickups.map((pickup) => {
      const source: any = typeof (pickup as any)?.toObject === 'function' ? (pickup as any).toObject() : pickup;
      const snapshots = Array.isArray(source.selectedScrapTypeSnapshots) ? source.selectedScrapTypeSnapshots : [];
      const savedCodes = Array.isArray(source.selectedScrapTypes) ? source.selectedScrapTypes : [];
      const snapshotNames = snapshots.map((snapshot: any) =>
        String(snapshot?.name || namesByCode.get(normalizeScrapTypeCode(snapshot?.code || '')) || '').trim(),
      ).filter(Boolean);
      const codeNames = savedCodes.map((code: string) => namesByCode.get(normalizeScrapTypeCode(code)) || '').filter(Boolean);
      const legacyCategories = (Array.isArray(source.categoryNames) && source.categoryNames.length
        ? source.categoryNames
        : Array.isArray(source.categories) ? source.categories : [])
        .map((category: any) => typeof category === 'string' ? category : category?.name)
        .filter((name: unknown): name is string => typeof name === 'string' && Boolean(name.trim()));
      const selectedScrapTypeNames = snapshotNames.length ? snapshotNames : codeNames.length ? codeNames : legacyCategories;
      return { ...source, selectedScrapTypeNames };
    });
  }

  private async recordAudit(
    action: string,
    entityId: string,
    actorId: string,
    metadata: Record<string, unknown>,
  ) {
    try {
      await this.auditLogModel.create({
        actorId,
        actorRole: 'ADMIN',
        action,
        resource: 'scraptypes',
        resourceId: entityId,
        metadata,
      });
    } catch {
      // Non-blocking audit write fallback
    }
  }
}
