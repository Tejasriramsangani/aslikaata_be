export interface FeedRateItem {
    code?: string;
    name: string;
    category?: string;
    ratePerKg: number;
}
export declare class MarketRateFeedProvider {
    private readonly logger;
    isConfigured(): boolean;
    fetchRates(): Promise<FeedRateItem[]>;
}
