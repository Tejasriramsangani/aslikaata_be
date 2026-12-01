var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { CatalogModule } from '../catalog/catalog.module.js';
import { MarketRate, MarketRateSchema } from './schemas/market-rate.schema.js';
import { MarketRatesService } from './market-rates.service.js';
import { MarketRatesController } from './market-rates.controller.js';
import { MarketRateFeedProvider } from './providers/market-rate-feed.provider.js';
let MarketRatesModule = class MarketRatesModule {
};
MarketRatesModule = __decorate([
    Module({
        imports: [
            CatalogModule,
            MongooseModule.forFeature([{ name: MarketRate.name, schema: MarketRateSchema }]),
        ],
        controllers: [MarketRatesController],
        providers: [MarketRatesService, MarketRateFeedProvider],
    })
], MarketRatesModule);
export { MarketRatesModule };
//# sourceMappingURL=market-rates.module.js.map