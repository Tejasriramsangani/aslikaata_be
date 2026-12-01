import { MarketRatesService } from './market-rates.service.js';
import { EnableMarketRateDto, UpdateMarketRateDto } from './dto/market-rate.dto.js';
import type { CurrentUserPayload } from '../../common/decorators/current-user.decorator.js';
export declare class MarketRatesController {
    private readonly marketRatesService;
    constructor(marketRatesService: MarketRatesService);
    list(search?: string, category?: string): Promise<{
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
    refresh(admin: CurrentUserPayload): Promise<{
        success: boolean;
        message: string;
        created: number;
        updated: number;
        repriced: number;
    }>;
    update(id: string, dto: UpdateMarketRateDto, admin: CurrentUserPayload): Promise<{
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
    enable(id: string, dto: EnableMarketRateDto, admin: CurrentUserPayload): Promise<{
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
}
