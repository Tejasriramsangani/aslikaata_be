var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var MarketRateFeedProvider_1;
import { Injectable, Logger } from '@nestjs/common';
let MarketRateFeedProvider = MarketRateFeedProvider_1 = class MarketRateFeedProvider {
    logger = new Logger(MarketRateFeedProvider_1.name);
    isConfigured() {
        return Boolean(process.env.MARKET_RATES_FEED_URL);
    }
    async fetchRates() {
        const url = process.env.MARKET_RATES_FEED_URL;
        if (!url)
            return [];
        const headers = { Accept: 'application/json' };
        const apiKey = process.env.MARKET_RATES_FEED_API_KEY;
        if (apiKey) {
            headers[process.env.MARKET_RATES_FEED_KEY_HEADER || 'x-api-key'] = apiKey;
        }
        const response = await fetch(url, { headers, signal: AbortSignal.timeout(10_000) });
        if (!response.ok) {
            throw new Error(`Market rate feed responded HTTP ${response.status}`);
        }
        const json = await response.json();
        const rows = Array.isArray(json) ? json : Array.isArray(json?.items) ? json.items : [];
        const items = [];
        for (const row of rows) {
            const ratePerKg = Number(row?.ratePerKg);
            const name = typeof row?.name === 'string' ? row.name.trim() : '';
            if (!name || !Number.isFinite(ratePerKg) || ratePerKg <= 0) {
                this.logger.warn(`Skipping invalid feed row: ${JSON.stringify(row)?.slice(0, 120)}`);
                continue;
            }
            items.push({
                code: typeof row.code === 'string' ? row.code : undefined,
                name,
                category: typeof row.category === 'string' ? row.category : undefined,
                ratePerKg,
            });
        }
        return items;
    }
};
MarketRateFeedProvider = MarketRateFeedProvider_1 = __decorate([
    Injectable()
], MarketRateFeedProvider);
export { MarketRateFeedProvider };
//# sourceMappingURL=market-rate-feed.provider.js.map