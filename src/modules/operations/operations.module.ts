import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';

import { FuelLog, FuelLogSchema } from './schemas/fuel-log.schema.js';
import { MaintenanceLog, MaintenanceLogSchema } from './schemas/maintenance-log.schema.js';
import { IncidentalLog, IncidentalLogSchema } from './schemas/incidental-log.schema.js';
import { InwardVoucher, InwardVoucherSchema } from './schemas/inward-voucher.schema.js';
import { YardReconciliation, YardReconciliationSchema } from './schemas/yard-reconciliation.schema.js';
import { CashFloat, CashFloatSchema } from './schemas/cash-float.schema.js';
import { YardStock, YardStockSchema } from './schemas/yard-stock.schema.js';
import { OutwardDispatch, OutwardDispatchSchema } from './schemas/outward-dispatch.schema.js';
import { EmployeeProfile, EmployeeProfileSchema } from '../employees/schemas/employee-profile.schema.js';
import { PickupInventoryReceipt, PickupInventoryReceiptSchema } from '../settlements/schemas/pickup-inventory-receipt.schema.js';
import { YardStockMovement, YardStockMovementSchema } from './schemas/yard-stock-movement.schema.js';
import { ScrapProduct, ScrapProductSchema } from '../catalog/schemas/scrap-product.schema.js';
import { ScrapCategory, ScrapCategorySchema } from '../catalog/schemas/scrap-category.schema.js';
import { ScrapRate, ScrapRateSchema } from '../catalog/schemas/scrap-rate.schema.js';
import { AuditLog, AuditLogSchema } from '../../common/audit/audit-log.schema.js';
import { YardLocation, YardLocationSchema } from './schemas/yard-location.schema.js';
import { YardBin, YardBinSchema } from './schemas/yard-bin.schema.js';
import { YardInventoryService } from './yard-inventory.service.js';
import { YardSupplier, YardSupplierSchema } from './schemas/yard-supplier.schema.js';
import { YardPurchasePayment, YardPurchasePaymentSchema } from './schemas/yard-purchase-payment.schema.js';
import { YardProcessingBatch, YardProcessingBatchSchema } from './schemas/yard-processing-batch.schema.js';
import { YardBuyer, YardBuyerSchema } from './schemas/yard-buyer.schema.js';
import { YardSale, YardSaleSchema } from './schemas/yard-sale.schema.js';
import { YardSalePayment, YardSalePaymentSchema } from './schemas/yard-sale-payment.schema.js';
import { YardCountSession, YardCountSessionSchema } from './schemas/yard-count-session.schema.js';
import { YardOpeningBalanceBaseline, YardOpeningBalanceBaselineSchema } from './schemas/yard-opening-balance-baseline.schema.js';
import { PhysicalCashPolicy, PhysicalCashPolicySchema, PhysicalCashMovement, PhysicalCashMovementSchema, CashIssuanceRequest, CashIssuanceRequestSchema, PickupCashReservation, PickupCashReservationSchema, CashHandover, CashHandoverSchema, EmployeeCashCount, EmployeeCashCountSchema, PhysicalCashControl, PhysicalCashControlSchema, CashReturn, CashReturnSchema } from './schemas/physical-cash.schema.js';
import { FinancialLedgerModule } from '../finance/financial-ledger.module.js';
import { YardSalesService } from './yard-sales.service.js';
import { AdminCredential, AdminCredentialSchema } from '../identity/schemas/admin-credential.schema.js';
import { Division, DivisionSchema } from '../routing/schemas/division.schema.js';
import { Pickup, PickupSchema } from '../pickups/schemas/pickup.schema.js';
import { Settlement, SettlementSchema } from '../settlements/schemas/settlement.schema.js';
import { OutboxModule } from '../outbox/outbox.module.js';
import { CashReconciliation, CashReconciliationSchema } from './schemas/cash-reconciliation.schema.js';
import { CashCorrection, CashCorrectionSchema, CashDiscrepancyPolicy, CashDiscrepancyPolicySchema } from './schemas/cash-discrepancy-policy.schema.js';
import { CashReconciliationService } from './cash-reconciliation.service.js';
import { AdminCashReconciliationController, EmployeeCashReconciliationController } from './cash-reconciliation.controller.js';

import { OperationsService } from './operations.service.js';
import { OperationsController } from './operations.controller.js';
import { PhysicalCashService } from './physical-cash.service.js';
import { AdminPhysicalCashController, EmployeePhysicalCashController } from './physical-cash.controller.js';

@Module({
  imports: [
    FinancialLedgerModule,
    OutboxModule,
    MongooseModule.forFeature([
      { name: FuelLog.name, schema: FuelLogSchema },
      { name: MaintenanceLog.name, schema: MaintenanceLogSchema },
      { name: IncidentalLog.name, schema: IncidentalLogSchema },
      { name: InwardVoucher.name, schema: InwardVoucherSchema },
      { name: YardReconciliation.name, schema: YardReconciliationSchema },
      { name: CashFloat.name, schema: CashFloatSchema },
      { name: YardStock.name, schema: YardStockSchema },
      { name: OutwardDispatch.name, schema: OutwardDispatchSchema },
      { name: EmployeeProfile.name, schema: EmployeeProfileSchema },
      { name: PickupInventoryReceipt.name, schema: PickupInventoryReceiptSchema },
      { name: YardStockMovement.name, schema: YardStockMovementSchema },
      { name: ScrapProduct.name, schema: ScrapProductSchema },
      { name: ScrapCategory.name, schema: ScrapCategorySchema },
      { name: ScrapRate.name, schema: ScrapRateSchema },
      { name: AuditLog.name, schema: AuditLogSchema },
      { name: YardLocation.name, schema: YardLocationSchema },
      { name: YardBin.name, schema: YardBinSchema },
      { name: YardSupplier.name, schema: YardSupplierSchema },
      { name: YardPurchasePayment.name, schema: YardPurchasePaymentSchema },
      { name: YardProcessingBatch.name, schema: YardProcessingBatchSchema },
      { name: YardBuyer.name, schema: YardBuyerSchema },
      { name: YardSale.name, schema: YardSaleSchema },
      { name: YardSalePayment.name, schema: YardSalePaymentSchema },
      { name: YardCountSession.name, schema: YardCountSessionSchema },
      { name: YardOpeningBalanceBaseline.name, schema: YardOpeningBalanceBaselineSchema },
      { name: PhysicalCashPolicy.name, schema: PhysicalCashPolicySchema },
      { name: PhysicalCashMovement.name, schema: PhysicalCashMovementSchema },
      { name: CashIssuanceRequest.name, schema: CashIssuanceRequestSchema },
      { name: PickupCashReservation.name, schema: PickupCashReservationSchema },
      { name: CashHandover.name, schema: CashHandoverSchema },
      { name: EmployeeCashCount.name, schema: EmployeeCashCountSchema },
      { name: CashReconciliation.name, schema: CashReconciliationSchema },
      { name: CashCorrection.name, schema: CashCorrectionSchema },
      { name: CashDiscrepancyPolicy.name, schema: CashDiscrepancyPolicySchema },
      { name: PhysicalCashControl.name, schema: PhysicalCashControlSchema },
      { name: CashReturn.name, schema: CashReturnSchema },
      { name: AdminCredential.name, schema: AdminCredentialSchema },
      { name: Division.name, schema: DivisionSchema },
      { name: Pickup.name, schema: PickupSchema },
      { name: Settlement.name, schema: SettlementSchema },
    ]),
  ],
  controllers: [OperationsController, AdminPhysicalCashController, EmployeePhysicalCashController, AdminCashReconciliationController, EmployeeCashReconciliationController],
  providers: [OperationsService, YardInventoryService, YardSalesService, PhysicalCashService, CashReconciliationService],
  exports: [OperationsService, YardInventoryService, YardSalesService, PhysicalCashService],
})
export class OperationsModule {}
