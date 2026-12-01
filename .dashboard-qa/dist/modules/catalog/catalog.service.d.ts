import { OnModuleInit } from '@nestjs/common';
import { Model } from 'mongoose';
import { ScrapCategoryDocument } from './schemas/scrap-category.schema.js';
import { ScrapProductDocument } from './schemas/scrap-product.schema.js';
import { ScrapRateDocument } from './schemas/scrap-rate.schema.js';
import { TimeSlotDocument } from './schemas/time-slot.schema.js';
import { WeightRangeDocument } from './schemas/weight-range.schema.js';
import { AppSettingDocument } from '../routing/schemas/app-setting.schema.js';
import { CreateCategoryDto, UpdateCategoryDto, CreateProductDto, UpdateProductDto, SetProductRateDto, CreateTimeSlotDto, CreateWeightRangeDto, UpdateWeightRangeDto, CatalogImageTargetDto, CommitCatalogImageDto } from './dto/catalog.dto.js';
import { TransactionRunner } from '../../common/database/transaction-runner.js';
import { AuditLogDocument } from '../../common/audit/audit-log.schema.js';
export declare const SYSTEM_USER_ID = "000000000000000000000001";
export declare const DEFAULT_CATALOG_SEED: Array<{
    category: {
        name: string;
        code: string;
        displayOrder: number;
        emoji: string;
    };
    products: Array<{
        name: string;
        code: string;
        ratePaise: number;
    }>;
}>;
export declare class CatalogService implements OnModuleInit {
    private readonly categoryModel;
    private readonly productModel;
    private readonly rateModel;
    private readonly slotModel;
    private readonly weightRangeModel;
    private readonly appSettingModel;
    private readonly transactionRunner;
    private readonly auditLogModel?;
    private readonly logger;
    constructor(categoryModel: Model<ScrapCategoryDocument>, productModel: Model<ScrapProductDocument>, rateModel: Model<ScrapRateDocument>, slotModel: Model<TimeSlotDocument>, weightRangeModel: Model<WeightRangeDocument>, appSettingModel: Model<AppSettingDocument>, transactionRunner: TransactionRunner, auditLogModel?: Model<AuditLogDocument> | undefined);
    private recordCatalogAudit;
    getCatalogImageConfig(): {
        enabled: boolean;
        provider: string | null;
        maxMb: number;
        acceptedMimeTypes: string[];
    };
    private assertCatalogImageTarget;
    signCatalogImage(dto: CatalogImageTargetDto): Promise<import("../../common/utils/cloudinary.util.js").SignedUpload>;
    private cleanupRetiredCatalogImage;
    commitCatalogImage(dto: CommitCatalogImageDto, adminUserId: string): Promise<any>;
    removeCatalogImage(dto: CatalogImageTargetDto, adminUserId: string): Promise<any>;
    onModuleInit(): Promise<void>;
    ensureWeightRangesAndSlots(): Promise<void>;
    createCategory(dto: CreateCategoryDto, adminUserId: string): Promise<ScrapCategoryDocument>;
    updateCategory(id: string, dto: UpdateCategoryDto, adminUserId: string): Promise<ScrapCategoryDocument>;
    updateProduct(id: string, dto: UpdateProductDto, adminUserId: string): Promise<ScrapProductDocument>;
    listCategories(activeOnly?: boolean): Promise<ScrapCategoryDocument[]>;
    createProduct(dto: CreateProductDto, adminUserId: string): Promise<ScrapProductDocument>;
    listProducts(categoryId?: string, activeOnly?: boolean): Promise<ScrapProductDocument[]>;
    setProductRate(dto: SetProductRateDto, adminUserId: string): Promise<ScrapRateDocument>;
    getActiveRateForProduct(productId: string): Promise<ScrapRateDocument>;
    getActiveRates(): Promise<ScrapRateDocument[]>;
    getRateHistory(productId: string): Promise<ScrapRateDocument[]>;
    getAdminRateHistory(productId: string, pageValue?: string, limitValue?: string): Promise<{
        items: any;
        total: any;
        page: number;
        limit: number;
    }>;
    listAdminMaterials(query: {
        page?: string;
        limit?: string;
        q?: string;
        status?: string;
        categoryId?: string;
        sort?: string;
    }): Promise<{
        items: any;
        total: any;
        page: number;
        limit: number;
        summary: any;
        categories: {
            id: string;
            name: any;
            code: any;
            iconUrl: any;
            isActive: any;
            updatedAt: any;
            displayOrder: any;
        }[];
    }>;
    getFullCatalog(): Promise<{
        id: string;
        name: string;
        code: string;
        iconUrl: string | null | undefined;
        emoji: string;
        startingRatePerKgPaise: number | null;
        startingRatePerKgRupees: string | null;
        products: {
            id: string;
            name: string;
            code: string;
            description: string | null | undefined;
            imageUrl: string | null | undefined;
            emoji: string;
            activeRate: {
                id: string;
                ratePerKgPaise: number;
                ratePerKgRupees: string;
                effectiveFrom: Date;
            } | null;
        }[];
    }[]>;
    getAdminCatalog(): Promise<{
        id: string;
        name: string;
        code: string;
        iconUrl: string | null | undefined;
        emoji: string;
        displayOrder: number;
        isActive: boolean;
        updatedAt: any;
        products: {
            id: string;
            name: string;
            code: string;
            description: string | null | undefined;
            imageUrl: string | null | undefined;
            emoji: string;
            isActive: boolean;
            updatedAt: any;
            activeRate: {
                id: string;
                ratePerKgPaise: number;
                marketBenchmarkRatePaise: number;
                marginDeltaPaise: number;
                marginType: string;
                effectiveFrom: Date;
            } | null;
        }[];
    }[]>;
    createTimeSlot(dto: CreateTimeSlotDto): Promise<TimeSlotDocument>;
    listTimeSlots(activeOnly?: boolean): Promise<TimeSlotDocument[]>;
    createWeightRange(dto: CreateWeightRangeDto): Promise<WeightRangeDocument>;
    updateWeightRange(id: string, dto: UpdateWeightRangeDto): Promise<WeightRangeDocument>;
    deleteWeightRange(id: string): Promise<{
        success: boolean;
    }>;
    listWeightRanges(activeOnly?: boolean): Promise<WeightRangeDocument[]>;
    migrateDefaultWeightRanges(): Promise<{
        migrated: boolean;
    }>;
    private getBulkLimitKg;
    private getShowBulkRanges;
    listCustomerWeightRanges(): Promise<{
        bulkLimitKg: number;
        ranges: Array<Record<string, any>>;
    }>;
    ensureDefaultCatalog(systemUserId: string): Promise<string>;
    seedDefaultCatalog(systemUserId: string): Promise<string>;
}
