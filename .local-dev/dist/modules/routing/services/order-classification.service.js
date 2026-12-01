var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __metadata = (this && this.__metadata) || function (k, v) {
    if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
};
var OrderClassificationService_1;
import { Injectable, Logger } from '@nestjs/common';
import { AppSettingsService } from './app-settings.service.js';
let OrderClassificationService = OrderClassificationService_1 = class OrderClassificationService {
    appSettingsService;
    logger = new Logger(OrderClassificationService_1.name);
    constructor(appSettingsService) {
        this.appSettingsService = appSettingsService;
    }
    async classify(weightRange) {
        const bulkLimitKg = await this.appSettingsService.getBulkLimitKg();
        const rangeMinKg = (weightRange.minGrams || 0) / 1000;
        const rangeMaxKg = (weightRange.maxGrams || 0) / 1000;
        const orderType = rangeMinKg >= bulkLimitKg ? 'BULK' : 'WEEKLY';
        return {
            orderType,
            limitKgApplied: bulkLimitKg,
            rangeMinKg,
            rangeMaxKg,
            decidedAt: new Date(),
        };
    }
    previewClassification(bulkLimitKg, ranges) {
        return ranges.map((r) => {
            const minKg = r.minGrams / 1000;
            const maxKg = r.maxGrams / 1000;
            const orderType = minKg >= bulkLimitKg ? 'BULK' : 'WEEKLY';
            const isBoundaryAligned = bulkLimitKg === minKg || bulkLimitKg === maxKg;
            return {
                id: r.id,
                displayLabel: r.displayLabel,
                minKg,
                maxKg,
                orderType,
                isBoundaryAligned,
            };
        });
    }
};
OrderClassificationService = OrderClassificationService_1 = __decorate([
    Injectable(),
    __metadata("design:paramtypes", [AppSettingsService])
], OrderClassificationService);
export { OrderClassificationService };
//# sourceMappingURL=order-classification.service.js.map