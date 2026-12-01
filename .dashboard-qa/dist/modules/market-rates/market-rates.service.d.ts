import { OnModuleInit } from '@nestjs/common';
import { Model } from 'mongoose';
import { MarketRateDocument } from './schemas/market-rate.schema.js';
import { MarketRateFeedProvider } from './providers/market-rate-feed.provider.js';
import { CatalogService } from '../catalog/catalog.service.js';
import { ScrapCategoryDocument } from '../catalog/schemas/scrap-category.schema.js';
import { ScrapProductDocument } from '../catalog/schemas/scrap-product.schema.js';
import { ScrapRateDocument } from '../catalog/schemas/scrap-rate.schema.js';
export declare const MARKET: {
    readonly key: "VIJAYAWADA";
    readonly label: "Vijayawada, Andhra Pradesh";
};
export declare class MarketRatesService implements OnModuleInit {
    private readonly marketModel;
    private readonly categoryModel;
    private readonly productModel;
    private readonly rateModel;
    private readonly catalogService;
    private readonly feed;
    private readonly logger;
    private lastRefresh;
    constructor(marketModel: Model<MarketRateDocument>, categoryModel: Model<ScrapCategoryDocument>, productModel: Model<ScrapProductDocument>, rateModel: Model<ScrapRateDocument>, catalogService: CatalogService, feed: MarketRateFeedProvider);
    onModuleInit(): Promise<void>;
    ensureSeed(): Promise<number>;
    list(opts?: {
        search?: string;
        category?: string;
    }): Promise<{
        market: {
            readonly key: "VIJAYAWADA";
            readonly label: "Vijayawada, Andhra Pradesh";
        };
        feed: {
            configured: boolean;
            lastRefresh: {
                at: Date;
                ok: boolean;
                message: string;
            } | null;
        };
        categories: {
            code: string;
            name: string;
            count: number;
            enabledCount: number;
        }[];
        totals: {
            items: number;
            enabled: number;
        };
        items: {
            id: string;
            code: string;
            name: string;
            categoryCode: string;
            categoryName: string;
            marketRatePerKg: number;
            previousRatePerKg: number | null;
            changePct: number | null;
            source: import("./schemas/market-rate.schema.js").MarketRateSource;
            updatedAt: Date | null;
            enabled: boolean;
            productId: string | null;
            customerRatePerKg: number | null;
            margin: {
                type: string;
                value: number;
                label: string;
            } | null;
        }[];
    }>;
    updateRate(id: string, ratePerKgRupees: number, userId: string): Promise<{
        id: string;
        code: string;
        name: string;
        categoryCode: string;
        categoryName: string;
        marketRatePerKg: number;
        previousRatePerKg: number | null;
        changePct: number | null;
        source: import("./schemas/market-rate.schema.js").MarketRateSource;
        updatedAt: Date | null;
        enabled: boolean;
        productId: string | null;
        customerRatePerKg: number | null;
        margin: {
            type: string;
            value: number;
            label: string;
        } | null;
    } | null>;
    enable(id: string, userId: string, discountPercent?: number): Promise<{
        id: string;
        code: string;
        name: string;
        categoryCode: string;
        categoryName: string;
        marketRatePerKg: number;
        previousRatePerKg: number | null;
        changePct: number | null;
        source: import("./schemas/market-rate.schema.js").MarketRateSource;
        updatedAt: Date | null;
        enabled: boolean;
        productId: string | null;
        customerRatePerKg: number | null;
        margin: {
            type: string;
            value: number;
            label: string;
        } | null;
    } | null>;
    disable(id: string): Promise<{
        id: string;
        code: string;
        name: string;
        categoryCode: string;
        categoryName: string;
        marketRatePerKg: number;
        previousRatePerKg: number | null;
        changePct: number | null;
        source: import("./schemas/market-rate.schema.js").MarketRateSource;
        updatedAt: Date | null;
        enabled: boolean;
        productId: string | null;
        customerRatePerKg: number | null;
        margin: {
            type: string;
            value: number;
            label: string;
        } | null;
    } | null>;
    refreshFromFeed(userId: string): Promise<{
        success: boolean;
        message: string;
        created: number;
        updated: number;
        repriced: number;
    }>;
    scheduledRefresh(): Promise<void>;
    private getOrThrow;
    private itemByCode;
    private ensureCategory;
    private applyBenchmark;
}
