import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { ScrapCategory, ScrapCategorySchema } from './schemas/scrap-category.schema.js';
import { ScrapProduct, ScrapProductSchema } from './schemas/scrap-product.schema.js';
import { ScrapRate, ScrapRateSchema } from './schemas/scrap-rate.schema.js';
import { TimeSlot, TimeSlotSchema } from './schemas/time-slot.schema.js';
import { WeightRange, WeightRangeSchema } from './schemas/weight-range.schema.js';
import { ScrapType, ScrapTypeSchema } from './schemas/scrap-type.schema.js';
import { AppSetting, AppSettingSchema } from '../routing/schemas/app-setting.schema.js';
import { CatalogService } from './catalog.service.js';
import { CatalogController } from './catalog.controller.js';
import { ScrapTypesService } from './scrap-types.service.js';
import { ScrapTypesController } from './scrap-types.controller.js';
import { AppVersionController } from './app-version.controller.js';
import { AuditLog, AuditLogSchema } from '../../common/audit/audit-log.schema.js';
import { Pickup, PickupSchema } from '../pickups/schemas/pickup.schema.js';
import { AdminCredential, AdminCredentialSchema } from '../identity/schemas/admin-credential.schema.js';
import { ProductAnalyticsAccessGuard } from './product-analytics-access.guard.js';
import { User, UserSchema } from '../identity/schemas/user.schema.js';
import { Division, DivisionSchema } from '../routing/schemas/division.schema.js';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: ScrapCategory.name, schema: ScrapCategorySchema },
      { name: ScrapProduct.name, schema: ScrapProductSchema },
      { name: ScrapRate.name, schema: ScrapRateSchema },
      { name: TimeSlot.name, schema: TimeSlotSchema },
      { name: WeightRange.name, schema: WeightRangeSchema },
      { name: ScrapType.name, schema: ScrapTypeSchema },
      { name: AppSetting.name, schema: AppSettingSchema },
      { name: AuditLog.name, schema: AuditLogSchema },
      { name: Pickup.name, schema: PickupSchema },
      { name: AdminCredential.name, schema: AdminCredentialSchema },
      { name: User.name, schema: UserSchema },
      { name: Division.name, schema: DivisionSchema },
    ]),
  ],
  controllers: [CatalogController, ScrapTypesController, AppVersionController],
  providers: [CatalogService, ScrapTypesService, ProductAnalyticsAccessGuard],
  exports: [CatalogService, ScrapTypesService, MongooseModule],
})
export class CatalogModule {}
