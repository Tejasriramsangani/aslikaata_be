import { CatalogService } from './catalog.service.js';
import { CreateCategoryDto, UpdateCategoryDto, CreateProductDto, UpdateProductDto, SetProductRateDto, CreateTimeSlotDto, CreateWeightRangeDto, UpdateWeightRangeDto, CatalogImageTargetDto, CommitCatalogImageDto } from './dto/catalog.dto.js';
import type { CurrentUserPayload } from '../../common/decorators/current-user.decorator.js';
export declare class CatalogController {
    private readonly catalogService;
    constructor(catalogService: CatalogService);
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
    getCategories(): Promise<(import("mongoose").Document<unknown, {}, import("./schemas/scrap-category.schema.js").ScrapCategory, {}, import("mongoose").DefaultSchemaOptions> & import("./schemas/scrap-category.schema.js").ScrapCategory & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    } & {
        id: string;
    })[]>;
    getProducts(categoryId?: string): Promise<(import("mongoose").Document<unknown, {}, import("./schemas/scrap-product.schema.js").ScrapProduct, {}, import("mongoose").DefaultSchemaOptions> & import("./schemas/scrap-product.schema.js").ScrapProduct & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    } & {
        id: string;
    })[]>;
    getTimeSlots(): Promise<(import("mongoose").Document<unknown, {}, import("./schemas/time-slot.schema.js").TimeSlot, {}, import("mongoose").DefaultSchemaOptions> & import("./schemas/time-slot.schema.js").TimeSlot & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    } & {
        id: string;
    })[]>;
    getWeightRanges(): Promise<{
        bulkLimitKg: number;
        ranges: Array<Record<string, any>>;
    }>;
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
    getCatalogImageConfig(): {
        enabled: boolean;
        provider: string | null;
        maxMb: number;
        acceptedMimeTypes: string[];
    };
    signCatalogImage(dto: CatalogImageTargetDto): Promise<import("../../common/utils/cloudinary.util.js").SignedUpload>;
    commitCatalogImage(dto: CommitCatalogImageDto, admin: CurrentUserPayload): Promise<any>;
    removeCatalogImage(dto: CatalogImageTargetDto, admin: CurrentUserPayload): Promise<any>;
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
    getAdminMaterialRateHistory(id: string, page?: string, limit?: string): Promise<{
        items: any;
        total: any;
        page: number;
        limit: number;
    }>;
    updateCategory(id: string, dto: UpdateCategoryDto, admin: CurrentUserPayload): Promise<import("mongoose").Document<unknown, {}, import("./schemas/scrap-category.schema.js").ScrapCategory, {}, import("mongoose").DefaultSchemaOptions> & import("./schemas/scrap-category.schema.js").ScrapCategory & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    } & {
        id: string;
    }>;
    updateProduct(id: string, dto: UpdateProductDto, admin: CurrentUserPayload): Promise<import("mongoose").Document<unknown, {}, import("./schemas/scrap-product.schema.js").ScrapProduct, {}, import("mongoose").DefaultSchemaOptions> & import("./schemas/scrap-product.schema.js").ScrapProduct & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    } & {
        id: string;
    }>;
    createCategory(dto: CreateCategoryDto, admin: CurrentUserPayload): Promise<import("mongoose").Document<unknown, {}, import("./schemas/scrap-category.schema.js").ScrapCategory, {}, import("mongoose").DefaultSchemaOptions> & import("./schemas/scrap-category.schema.js").ScrapCategory & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    } & {
        id: string;
    }>;
    createProduct(dto: CreateProductDto, admin: CurrentUserPayload): Promise<import("mongoose").Document<unknown, {}, import("./schemas/scrap-product.schema.js").ScrapProduct, {}, import("mongoose").DefaultSchemaOptions> & import("./schemas/scrap-product.schema.js").ScrapProduct & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    } & {
        id: string;
    }>;
    setProductRate(dto: SetProductRateDto, admin: CurrentUserPayload): Promise<import("mongoose").Document<unknown, {}, import("./schemas/scrap-rate.schema.js").ScrapRate, {}, import("mongoose").DefaultSchemaOptions> & import("./schemas/scrap-rate.schema.js").ScrapRate & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    } & {
        id: string;
    }>;
    getRateHistory(productId: string): Promise<(import("mongoose").Document<unknown, {}, import("./schemas/scrap-rate.schema.js").ScrapRate, {}, import("mongoose").DefaultSchemaOptions> & import("./schemas/scrap-rate.schema.js").ScrapRate & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    } & {
        id: string;
    })[]>;
    createTimeSlot(dto: CreateTimeSlotDto): Promise<import("mongoose").Document<unknown, {}, import("./schemas/time-slot.schema.js").TimeSlot, {}, import("mongoose").DefaultSchemaOptions> & import("./schemas/time-slot.schema.js").TimeSlot & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    } & {
        id: string;
    }>;
    listAdminWeightRanges(): Promise<(import("mongoose").Document<unknown, {}, import("./schemas/weight-range.schema.js").WeightRange, {}, import("mongoose").DefaultSchemaOptions> & import("./schemas/weight-range.schema.js").WeightRange & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    } & {
        id: string;
    })[]>;
    migrateWeightRanges(): Promise<{
        migrated: boolean;
    }>;
    createWeightRange(dto: CreateWeightRangeDto): Promise<import("mongoose").Document<unknown, {}, import("./schemas/weight-range.schema.js").WeightRange, {}, import("mongoose").DefaultSchemaOptions> & import("./schemas/weight-range.schema.js").WeightRange & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    } & {
        id: string;
    }>;
    updateWeightRange(id: string, dto: UpdateWeightRangeDto): Promise<import("mongoose").Document<unknown, {}, import("./schemas/weight-range.schema.js").WeightRange, {}, import("mongoose").DefaultSchemaOptions> & import("./schemas/weight-range.schema.js").WeightRange & {
        _id: import("mongoose").Types.ObjectId;
    } & {
        __v: number;
    } & {
        id: string;
    }>;
    deleteWeightRange(id: string): Promise<{
        success: boolean;
    }>;
    seedCatalog(admin: CurrentUserPayload): Promise<string>;
}
