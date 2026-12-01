import { Injectable, Logger, OnModuleInit, NotFoundException, BadRequestException, Optional, ConflictException } from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import type { Connection } from 'mongoose';
import { createHash } from 'node:crypto';

import { FuelLog, FuelLogDocument } from './schemas/fuel-log.schema.js';
import { MaintenanceLog, MaintenanceLogDocument } from './schemas/maintenance-log.schema.js';
import { IncidentalLog, IncidentalLogDocument } from './schemas/incidental-log.schema.js';
import { InwardVoucher, InwardVoucherDocument } from './schemas/inward-voucher.schema.js';
import { YardReconciliation, YardReconciliationDocument } from './schemas/yard-reconciliation.schema.js';
import { CashFloat, CashFloatDocument } from './schemas/cash-float.schema.js';
import { YardStock, YardStockDocument } from './schemas/yard-stock.schema.js';
import { OutwardDispatch, OutwardDispatchDocument } from './schemas/outward-dispatch.schema.js';
import { EmployeeProfile, EmployeeProfileDocument, EmployeeStatus } from '../employees/schemas/employee-profile.schema.js';
import { PickupInventoryReceipt, PickupInventoryReceiptDocument } from '../settlements/schemas/pickup-inventory-receipt.schema.js';
import { YardStockMovement, YardStockMovementDocument } from './schemas/yard-stock-movement.schema.js';
import { ScrapProduct, ScrapProductDocument } from '../catalog/schemas/scrap-product.schema.js';
import { ScrapCategory, ScrapCategoryDocument } from '../catalog/schemas/scrap-category.schema.js';
import { ScrapRate, ScrapRateDocument } from '../catalog/schemas/scrap-rate.schema.js';
import { AuditLog, AuditLogDocument } from '../../common/audit/audit-log.schema.js';
import { TransactionRunner } from '../../common/database/transaction-runner.js';
import { YardSupplier, YardSupplierDocument } from './schemas/yard-supplier.schema.js';
import { YardPurchasePayment, YardPurchasePaymentDocument } from './schemas/yard-purchase-payment.schema.js';
import { makeAgeCohort } from './yard-stock-aging.js';
import { FinancialPostingService } from './financial-posting.service.js';

@Injectable()
export class OperationsService implements OnModuleInit {
  private readonly logger = new Logger(OperationsService.name);

  constructor(
    @InjectModel(FuelLog.name)
    private readonly fuelLogModel: Model<FuelLogDocument>,
    @InjectModel(MaintenanceLog.name)
    private readonly maintenanceLogModel: Model<MaintenanceLogDocument>,
    @InjectModel(IncidentalLog.name)
    private readonly incidentalLogModel: Model<IncidentalLogDocument>,
    @InjectModel(InwardVoucher.name)
    private readonly inwardVoucherModel: Model<InwardVoucherDocument>,
    @InjectModel(YardReconciliation.name)
    private readonly yardReconciliationModel: Model<YardReconciliationDocument>,
    @InjectModel(CashFloat.name)
    private readonly cashFloatModel: Model<CashFloatDocument>,
    @InjectModel(YardStock.name)
    private readonly yardStockModel: Model<YardStockDocument>,
    @InjectModel(OutwardDispatch.name)
    private readonly outwardDispatchModel: Model<OutwardDispatchDocument>,
    @InjectModel(EmployeeProfile.name)
    private readonly employeeProfileModel: Model<EmployeeProfileDocument>,
    @Optional() @InjectModel(PickupInventoryReceipt.name)
    private readonly pickupReceiptModel: Model<PickupInventoryReceiptDocument>,
    @InjectModel(YardStockMovement.name)
    private readonly yardStockMovementModel: Model<YardStockMovementDocument>,
    @InjectModel(ScrapProduct.name)
    private readonly scrapProductModel: Model<ScrapProductDocument>,
    @InjectModel(ScrapCategory.name)
    private readonly scrapCategoryModel: Model<ScrapCategoryDocument>,
    @InjectModel(ScrapRate.name)
    private readonly scrapRateModel: Model<ScrapRateDocument>,
    @InjectModel(AuditLog.name)
    private readonly auditLogModel: Model<AuditLogDocument>,
    @InjectConnection() private readonly connection: Connection,
    private readonly transactionRunner: TransactionRunner,
    private readonly financialPosting: FinancialPostingService,
    @Optional() @InjectModel(YardSupplier.name)
    private readonly yardSupplierModel?: Model<YardSupplierDocument>,
    @Optional() @InjectModel(YardPurchasePayment.name)
    private readonly yardPurchasePaymentModel?: Model<YardPurchasePaymentDocument>,
  ) {}

  async onModuleInit() {
    await this.seedInitialOperationsData();
  }

  private async seedInitialOperationsData() {
    if (process.env.SEED_DEMO_DATA !== 'true') return;
    // 1. Seed Fuel Logs if empty
    const fuelCount = await this.fuelLogModel.countDocuments();
    if (fuelCount === 0) {
      this.logger.log('Seeding initial Fuel Logs into MongoDB...');
      await this.fuelLogModel.insertMany([
        {
          vehicleReg: 'AP 16 TF 2234',
          driverName: 'K. Venkatesh',
          fuelType: 'DIESEL',
          quantity: 18.0,
          ratePerUnit: 98.5,
          totalCostRupees: 1773.0,
          odometerReading: 51200,
          kmSinceLastRefuel: 210,
          calculatedMileage: '11.6 km/L',
          stationName: 'HP Fuel Station - Benz Circle',
          incurredAt: 'Today, 07:45 AM',
        },
        {
          vehicleReg: 'AP 16 TX 4021',
          driverName: 'Ramesh Kumar',
          fuelType: 'ELECTRICITY',
          quantity: 14.5,
          ratePerUnit: 9.0,
          totalCostRupees: 130.5,
          odometerReading: 15480,
          kmSinceLastRefuel: 85,
          calculatedMileage: '5.8 km/kWh',
          stationName: 'Vijayawada Central Yard EV Charger #2',
          incurredAt: 'Today, 06:30 AM',
        },
      ]);
    }

    // 2. Seed Maintenance Logs if empty
    const maintCount = await this.maintenanceLogModel.countDocuments();
    if (maintCount === 0) {
      this.logger.log('Seeding initial Maintenance Logs into MongoDB...');
      await this.maintenanceLogModel.insertMany([
        {
          vehicleReg: 'AP 16 TF 2234',
          maintenanceType: 'ROUTINE_SERVICE',
          garageName: 'Sri Balaji Commercial Garage, Autonagar',
          odometer: 48000,
          costRupees: 4200,
          description: 'Engine oil flush, diesel filter replacement, clutch play adjustment',
          downtimeHours: 6,
          serviceDate: '2026-09-18',
          invoiceNumber: 'INV-GAR-8492',
        },
        {
          vehicleReg: 'AP 16 TX 4021',
          maintenanceType: 'ROUTINE_SERVICE',
          garageName: 'Piaggio Commercial Authorized Service',
          odometer: 14200,
          costRupees: 2400,
          description: 'Brake shoe adjustment, EV battery diagnostic check, wiring inspection',
          downtimeHours: 4,
          serviceDate: '2026-09-24',
          invoiceNumber: 'PAG-SER-1092',
        },
      ]);
    }

    // 3. Seed Incidentals if empty
    const incCount = await this.incidentalLogModel.countDocuments();
    if (incCount === 0) {
      this.logger.log('Seeding initial Incidental Logs into MongoDB...');
      await this.incidentalLogModel.insertMany([
        {
          vehicleReg: 'AP 16 TF 2234',
          driverName: 'K. Venkatesh',
          expenseType: 'TOLL_PLAZA',
          amountRupees: 110,
          notes: 'Kaza Toll Plaza on Guntur Highway bulk scrap pickup',
          incurredAt: 'Today, 11:20 AM',
        },
        {
          vehicleReg: 'AP 16 TE 9081',
          driverName: 'Siva Krishna',
          expenseType: 'PUNCTURE_REPAIR',
          amountRupees: 80,
          notes: 'Rear left tube puncture vulcanizing at Madhura Nagar',
          incurredAt: 'Yesterday, 02:40 PM',
        },
      ]);
    }

    // 4. Seed Inward Vouchers if empty
    const inwardCount = await this.inwardVoucherModel.countDocuments();
    if (inwardCount === 0) {
      this.logger.log('Seeding initial Inward Vouchers into MongoDB...');
      await this.inwardVoucherModel.insertMany([
        {
          voucherNumber: 'YRD-20261012-084',
          channel: 'YARD_WALK_IN',
          divisionId: 'div_vja_central',
          divisionName: 'Vijayawada Central Yard (Gate 1)',
          sellerName: 'Subba Rao (Local Kabadi)',
          sellerPhone: '9848012345',
          sellerType: 'LOCAL_KABADIS',
          vehicleReg: 'Walk-in Handcart',
          items: [
            {
              productId: 'p_iron',
              categoryName: 'Metal',
              productName: 'Heavy Scrap Iron / Loha',
              ratePerKgRupees: 28.0,
              grossWeightKg: 120.0,
              deductionKg: 2.0,
              deductionReason: 'Mud & Rust Dust Contamination',
              netWeightKg: 118.0,
              lineTotalRupees: 3304.0,
            },
            {
              productId: 'p_cardboard',
              categoryName: 'Paper',
              productName: 'Cardboard / Carton (Old Cartons)',
              ratePerKgRupees: 9.0,
              grossWeightKg: 45.0,
              deductionKg: 0,
              deductionReason: 'None',
              netWeightKg: 45.0,
              lineTotalRupees: 405.0,
            },
          ],
          totalGrossKg: 165.0,
          totalDeductionKg: 2.0,
          totalNetKg: 163.0,
          grandTotalRupees: 3709.0,
          paymentMethod: 'CASH',
          paymentStatus: 'PAID',
          operatorName: 'Suresh Babu (Yard Scale Operator)',
          status: 'RECEIVED_VERIFIED',
          timestamp: 'Today, 11:42 AM',
        },
        {
          voucherNumber: 'B2B-20261012-005',
          channel: 'B2B_COMMERCIAL',
          divisionId: 'div_vja_central',
          divisionName: 'Vijayawada Central Yard (Heavy Weighbridge)',
          sellerName: 'Sri Srinivasa Packaging Industries',
          sellerPhone: '9440123987',
          sellerType: 'CORPORATE_B2B',
          vehicleReg: 'AP 16 TF 4490',
          assignedCollectorName: 'Weighbridge Senior Officer',
          truckGrossWeightKg: 4850,
          truckTareWeightKg: 2420,
          gstin: '37AABCS1429B1Z2',
          eWayBillNumber: '2418-4902-8812',
          items: [
            {
              productId: 'p_cardboard_b2b',
              categoryName: 'Paper',
              productName: 'Industrial Kraft & Corrugated Trimmings',
              ratePerKgRupees: 10.5,
              grossWeightKg: 2430.0,
              deductionKg: 30.0,
              deductionReason: 'High Moisture Content (>14% moisture meter reading)',
              netWeightKg: 2400.0,
              lineTotalRupees: 25200.0,
            },
          ],
          totalGrossKg: 2430.0,
          totalDeductionKg: 30.0,
          totalNetKg: 2400.0,
          grandTotalRupees: 25200.0,
          paymentMethod: 'NEFT_RTGS',
          paymentStatus: 'PAID',
          operatorName: 'K. Venkat Rao (Yard Manager)',
          status: 'RECEIVED_VERIFIED',
          timestamp: 'Today, 10:15 AM',
        },
      ]);
    }

    // 5. Seed Yard Reconciliations if empty
    const recCount = await this.yardReconciliationModel.countDocuments();
    if (recCount === 0) {
      this.logger.log('Seeding initial Yard Reconciliations into MongoDB...');
      await this.yardReconciliationModel.insertMany([
        {
          date: '2026-10-12',
          vehicleReg: 'AP 16 TX 4021',
          collectorCode: 'AKP-EMP-0247',
          collectorName: 'Ramesh Kumar',
          routeDivision: 'Vijayawada Central',
          expectedFieldPickupsCount: 6,
          reportedFieldTotalKg: 486.5,
          physicalYardScaleKg: 485.0,
          weightVarianceKg: -1.5,
          variancePercentage: -0.31,
          status: 'PERFECT_MATCH',
          verifiedAt: '12:30 PM',
          supervisorName: 'K. Venkat Rao',
          auditNotes: 'Variance within acceptable threshold (<0.5%). Unloaded into Bay A2.',
        },
      ]);
    }

    // 6. Seed Cash Floats if empty
    const floatCount = await this.cashFloatModel.countDocuments();
    if (floatCount === 0) {
      this.logger.log('Seeding initial Cash Floats into MongoDB...');
      await this.cashFloatModel.insertMany([
        {
          date: '2026-10-12',
          employeeCode: 'AKP-EMP-0247',
          employeeName: 'Ramesh Kumar',
          vehicleReg: 'AP 16 TX 4021',
          openingFloatRupees: 15000,
          issuedTime: '08:00 AM',
          issuedByAdmin: 'Admin Operations',
          verifiedCustomerCashPayoutsRupees: 11450,
          approvedRouteExpensesRupees: 130.5,
          expectedCashReturnRupees: 3419.5,
          actualPhysicalCashReturnedRupees: null,
          varianceRupees: 0,
          status: 'ISSUED',
        },
        {
          date: '2026-10-12',
          employeeCode: 'AKP-EMP-0182',
          employeeName: 'Siva Krishna',
          vehicleReg: 'AP 16 TE 9081',
          openingFloatRupees: 12000,
          issuedTime: '08:10 AM',
          issuedByAdmin: 'Admin Operations',
          verifiedCustomerCashPayoutsRupees: 8900,
          approvedRouteExpensesRupees: 80,
          expectedCashReturnRupees: 3020,
          actualPhysicalCashReturnedRupees: null,
          varianceRupees: 0,
          status: 'ISSUED',
        },
        {
          date: '2026-10-11',
          employeeCode: 'AKP-EMP-0247',
          employeeName: 'Ramesh Kumar',
          vehicleReg: 'AP 16 TX 4021',
          openingFloatRupees: 15000,
          issuedTime: '08:00 AM',
          issuedByAdmin: 'Admin Operations',
          verifiedCustomerCashPayoutsRupees: 12800,
          approvedRouteExpensesRupees: 0,
          expectedCashReturnRupees: 2200,
          actualPhysicalCashReturnedRupees: 2200,
          varianceRupees: 0,
          reconciledTime: '06:15 PM',
          reconciledByAdmin: 'K. Venkat Rao (Yard Mgr)',
          status: 'BALANCED',
          auditNotes: 'Perfect count matching scale vouchers.',
        },
      ]);
    }

    // 7. Seed Yard Stock if empty
    const stockCount = await this.yardStockModel.countDocuments();
    if (stockCount === 0) {
      this.logger.log('Seeding initial Yard Stock into MongoDB...');
      await this.yardStockModel.insertMany([
        {
          categoryName: 'Metal',
          productName: 'Heavy Scrap Iron / Loha',
          stage: 'BALED_READY_FOR_SALE',
          yardLocation: 'Vijayawada Central - Bay A1',
          currentTonnageKg: 14200,
          averageInwardCostPerKgRupees: 28.0,
          marketWholesaleRatePerKgRupees: 32.5,
          unrealizedGrossMarginRupees: 63900,
        },
        {
          categoryName: 'Paper',
          productName: 'Corrugated Cardboard (Baled)',
          stage: 'BALED_READY_FOR_SALE',
          yardLocation: 'Vijayawada Central - Bay B2',
          currentTonnageKg: 28500,
          averageInwardCostPerKgRupees: 13.5,
          marketWholesaleRatePerKgRupees: 17.2,
          unrealizedGrossMarginRupees: 105450,
        },
        {
          categoryName: 'Metal',
          productName: 'Copper / Tamba Cut-Pieces',
          stage: 'BALED_READY_FOR_SALE',
          yardLocation: 'Vijayawada Central - Secure Vault #1',
          currentTonnageKg: 1850,
          averageInwardCostPerKgRupees: 605.0,
          marketWholesaleRatePerKgRupees: 650.0,
          unrealizedGrossMarginRupees: 83250,
        },
        {
          categoryName: 'Plastic',
          productName: 'PET Bottles (Baled Transparent)',
          stage: 'BALED_READY_FOR_SALE',
          yardLocation: 'Vijayawada Central - Bay C1',
          currentTonnageKg: 8900,
          averageInwardCostPerKgRupees: 15.0,
          marketWholesaleRatePerKgRupees: 19.5,
          unrealizedGrossMarginRupees: 40050,
        },
        {
          categoryName: 'Metal',
          productName: 'Mixed Unsorted Scrap Metal',
          stage: 'RAW_UNSORTED',
          yardLocation: 'Vijayawada Central - Unloading Floor',
          currentTonnageKg: 6400,
          averageInwardCostPerKgRupees: 24.0,
          marketWholesaleRatePerKgRupees: 29.0,
          unrealizedGrossMarginRupees: 32000,
        },
      ]);
    }

    // 8. Seed Outward Dispatches if empty
    const dispatchCount = await this.outwardDispatchModel.countDocuments();
    if (dispatchCount === 0) {
      this.logger.log('Seeding initial Outward Dispatches into MongoDB...');
      await this.outwardDispatchModel.insertMany([
        {
          gatePassNumber: 'GP-20261012-014',
          destinationMillName: 'Vizag Mandi Smelters & Rolling Mills',
          destinationCity: 'Visakhapatnam, AP',
          categoryName: 'Metal',
          productName: 'Heavy Scrap Iron / Loha (Baled)',
          dispatchedWeightKg: 12500,
          agreedMillRatePerKgRupees: 32.5,
          inwardCostPerKgRupees: 28.0,
          grossRealizedMarginRupees: 56250,
          totalInvoiceValueRupees: 406250,
          vehicleReg: 'AP 16 TE 9812',
          driverName: 'Ch. Satyanarayana',
          driverPhone: '9440118833',
          eWayBillNumber: '2419-8802-9912',
          paymentStatus: 'PAID_FULL',
          dispatchTimestamp: 'Today, 09:30 AM',
          authorizedBy: 'Ramesh Varma (Yard In-charge)',
        },
        {
          gatePassNumber: 'GP-20261011-008',
          destinationMillName: 'ITC Paperboards and Specialty Papers Div',
          destinationCity: 'Bhadrachalam',
          categoryName: 'Paper',
          productName: 'Corrugated Cardboard (Dense Hydraulic Bales)',
          dispatchedWeightKg: 18200,
          agreedMillRatePerKgRupees: 17.0,
          inwardCostPerKgRupees: 13.5,
          grossRealizedMarginRupees: 63700,
          totalInvoiceValueRupees: 309400,
          vehicleReg: 'AP 07 TJ 4455',
          driverName: 'Sk. Rahmatullah',
          driverPhone: '9849221144',
          eWayBillNumber: '2419-7718-4421',
          paymentStatus: 'PENDING_REMITTANCE',
          dispatchTimestamp: 'Yesterday, 04:15 PM',
          authorizedBy: 'K. Venkat Rao (Yard Mgr)',
        },
      ]);
    }
  }

  // --- Fuel Logs ---
  async getFuelLogs(): Promise<FuelLogDocument[]> {
    return this.fuelLogModel.find().sort({ createdAt: -1 });
  }

  async createFuelLog(data: Partial<FuelLog>): Promise<FuelLogDocument> {
    return this.fuelLogModel.create(data);
  }

  // --- Maintenance Logs ---
  async getMaintenanceLogs(): Promise<MaintenanceLogDocument[]> {
    return this.maintenanceLogModel.find().sort({ createdAt: -1 });
  }

  async createMaintenanceLog(data: Partial<MaintenanceLog>): Promise<MaintenanceLogDocument> {
    return this.maintenanceLogModel.create(data);
  }

  // --- Incidental Logs ---
  async getIncidentalLogs(): Promise<IncidentalLogDocument[]> {
    return this.incidentalLogModel.find().sort({ createdAt: -1 });
  }

  async createIncidentalLog(data: Partial<IncidentalLog>): Promise<IncidentalLogDocument> {
    return this.incidentalLogModel.create(data);
  }

  async inventoryScope(user: { userId: string; staffRole?: string }, divisionId = 'all') {
    const db = this.connection.db!;
    let effectiveDivisionId = divisionId;
    if (user.staffRole !== 'SUPER_ADMIN') {
      const staff = await db.collection('admincredentials').findOne({ userId: new Types.ObjectId(user.userId) });
      if (!staff?.divisionId) throw new BadRequestException('Service Location access is not configured for this operation.');
      const assigned = await db.collection('divisions').findOne({ _id: staff.divisionId }, { projection: { operationalOwnerDivisionId: 1 } });
      const staffOwnerId = assigned?.operationalOwnerDivisionId || staff.divisionId;
      if (divisionId !== 'all') {
        if (!Types.ObjectId.isValid(divisionId)) throw new BadRequestException('Invalid Service Location.');
        const requested = await db.collection('divisions').findOne({ _id: new Types.ObjectId(divisionId) }, { projection: { operationalOwnerDivisionId: 1 } });
        const requestedOwnerId = requested?.operationalOwnerDivisionId || new Types.ObjectId(divisionId);
        if (!requested || String(requestedOwnerId) !== String(staffOwnerId)) throw new BadRequestException('Service Location access is not configured for this operation.');
      }
      effectiveDivisionId = String(staffOwnerId);
    } else if (divisionId !== 'all') {
      if (!Types.ObjectId.isValid(divisionId)) throw new BadRequestException('Invalid Service Location.');
      const requested = await db.collection('divisions').findOne({ _id: new Types.ObjectId(divisionId) }, { projection: { operationalOwnerDivisionId: 1 } });
      if (!requested) throw new BadRequestException('Service Location is missing.');
      effectiveDivisionId = String(requested.operationalOwnerDivisionId || requested._id);
    }
    if (effectiveDivisionId === 'all') return { divisionId: { $type: 'objectId' } };
    if (!/^[a-f\d]{24}$/i.test(effectiveDivisionId)) throw new BadRequestException('Invalid Service Location.');
    const canonicalId = new Types.ObjectId(effectiveDivisionId);
    const canonical = await db.collection('divisions').findOne({ _id: canonicalId, isActive: true }, { projection: { _id: 1 } });
    if (!canonical) throw new BadRequestException('Service Location is inactive or missing.');
    const aliases = await db.collection('divisions').find({ operationalOwnerDivisionId: canonicalId }).project({ _id: 1 }).toArray();
    return { divisionId: { $in: [canonicalId, ...aliases.map((alias) => alias._id)] } };
  }

  async financeLocationDatabase(divisionId: string) {
    const db = this.connection.db;
    if (!db || !await db.collection('divisions').findOne({ _id: new Types.ObjectId(divisionId) }, { projection: { _id: 1 } })) {
      throw new BadRequestException('Unknown financial Service Location.');
    }
    return db.databaseName;
  }

  private async requireLocation(data: { divisionId?: unknown }) {
    const id = String(data.divisionId || '');
    if (!/^[a-f\d]{24}$/i.test(id)) throw new BadRequestException('Select an active Service Location before recording inventory.');
    const location = await this.connection.db!.collection('divisions').findOne({ _id: new Types.ObjectId(id), isActive: true });
    if (!location) throw new BadRequestException('Service Location is inactive or missing.');
    data.divisionId = location._id;
    return location;
  }

  // --- Inward Vouchers ---
  async getInwardPickups(scope: object) {
    return this.connection.db!.collection('pickups').find(scope, { projection: { pickupCode: 1, createdAt: 1, divisionId: 1, addressSnapshot: 1, 'assignment.employeeName': 1, 'assignment.vehicleNumber': 1, estimatedWeightSnapshot: 1, totals: 1, items: 1, settlementPreference: 1, status: 1 } }).sort({ createdAt: -1 }).toArray();
  }

  async getPickupReceipts(scope: object = {}) {
    if (!this.pickupReceiptModel) return [];
    return this.pickupReceiptModel.find(scope).sort({ createdAt: -1 }).limit(500).lean();
  }

  async getInwardVouchers(channel?: string, scope: object = {}): Promise<InwardVoucherDocument[]> {
    const filter = channel && channel !== 'ALL' ? { ...scope, channel } : scope;
    return this.inwardVoucherModel.find(filter).sort({ createdAt: -1 });
  }

  private requireYardSupplierModel() {
    if (!this.yardSupplierModel) throw new BadRequestException('Supplier management is unavailable until the database models are registered.');
    return this.yardSupplierModel;
  }

  private supplierIdentityKey(input: { phone?: unknown; gstin?: unknown; name: string; businessName?: unknown }) {
    const phone = String(input.phone || '').replace(/\D/g, '');
    const gstin = String(input.gstin || '').trim().toUpperCase();
    return phone ? `PHONE:${phone}` : (gstin ? `GSTIN:${gstin}` : `NAME:${`${input.name}|${String(input.businessName || '')}`.trim().toLocaleLowerCase()}`);
  }

  async listYardSuppliers(scope: Record<string, unknown>, query: { q?: string; type?: string; status?: string; page?: number; limit?: number } = {}) {
    const model = this.requireYardSupplierModel();
    const page = Math.max(1, Math.floor(query.page || 1));
    const limit = Math.min(100, Math.max(1, Math.floor(query.limit || 25)));
    const filter: Record<string, unknown> = { ...scope };
    if (query.status && ['ACTIVE', 'INACTIVE', 'ARCHIVED'].includes(query.status)) filter.status = query.status;
    if (query.type) filter.supplierType = query.type;
    if (query.q?.trim()) {
      const q = query.q.trim().slice(0, 100).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      filter.$or = [{ name: { $regex: q, $options: 'i' } }, { businessName: { $regex: q, $options: 'i' } }, { phone: { $regex: q, $options: 'i' } }];
    }
    const [rows, total] = await Promise.all([
      model.find(filter).sort({ name: 1 }).skip((page - 1) * limit).limit(limit).lean().exec(),
      model.countDocuments(filter).exec(),
    ]);
    const ids = rows.map((row) => row._id);
    const vouchers = await this.inwardVoucherModel.aggregate([
      { $match: { divisionId: scope.divisionId, supplierId: { $in: ids } } },
      { $group: { _id: '$supplierId', purchaseCount: { $sum: 1 }, purchasedPaise: { $sum: { $ifNull: ['$grandTotalPaise', { $round: [{ $multiply: ['$grandTotalRupees', 100] }, 0] }] } }, outstandingPaise: { $sum: { $ifNull: ['$outstandingPayablePaise', { $cond: [{ $eq: ['$paymentStatus', 'PAID'] }, 0, { $max: [0, { $subtract: [{ $ifNull: ['$grandTotalPaise', { $round: [{ $multiply: ['$grandTotalRupees', 100] }, 0] }] }, { $ifNull: ['$paidAmountPaise', 0] }] }] }] }] } } } },
    ]).exec();
    const stats = new Map(vouchers.map((row) => [String(row._id), row]));
    return { items: rows.map((row) => ({ ...row, ...(stats.get(String(row._id)) || { purchaseCount: 0, purchasedPaise: 0, outstandingPaise: 0 }) })), page, limit, total, pages: Math.ceil(total / limit) };
  }

  async createYardSupplier(data: Record<string, unknown>, actor: { userId: string; staffRole?: string }) {
    const model = this.requireYardSupplierModel();
    const location = await this.requireLocation({ divisionId: String(data.divisionId || '') });
    const name = String(data.name || '').trim();
    const supplierType = String(data.supplierType || '');
    if (!name || name.length > 160) throw new BadRequestException('Enter a valid supplier name.');
    if (!['INDIVIDUAL', 'KABADIWALA', 'SCRAP_COLLECTOR', 'BUSINESS', 'THIRD_PARTY_DEALER'].includes(supplierType)) throw new BadRequestException('Choose a supported supplier type.');
    const phone = String(data.phone || '').trim();
    if (phone && !/^\+?[\d ()-]{7,20}$/.test(phone)) throw new BadRequestException('Enter a valid supplier phone number.');
    const email = data.email ? String(data.email).trim().toLowerCase() : '';
    if (email && (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) throw new BadRequestException('Enter a valid supplier email address.');
    const gstin = data.gstin ? String(data.gstin).trim().toUpperCase() : '';
    if (gstin && !/^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(gstin)) throw new BadRequestException('Enter a valid GSTIN.');
    const identityLast4 = String(data.identityLast4 || '').trim();
    if (identityLast4 && !/^[A-Za-z0-9]{4}$/.test(identityLast4)) throw new BadRequestException('Only the last four identity characters may be stored.');
    const row = {
      divisionId: String(location._id), name, normalizedName: name.toLocaleLowerCase(), phone: phone || null,
      email: email || null, supplierType,
      businessName: data.businessName ? String(data.businessName).trim().slice(0, 160) : null,
      gstin: gstin || null,
      address: data.address ? String(data.address).trim().slice(0, 500) : null,
      identityLast4: identityLast4 || null, identityKey: this.supplierIdentityKey({ phone, gstin, name, businessName: data.businessName }),
      status: 'ACTIVE', createdById: actor.userId,
    };
    try {
      return await this.transactionRunner.runInTransaction(async (session) => {
        const [supplier] = await this.requireYardSupplierModel().create([row as YardSupplier], { session, ordered: true });
        await this.auditLogModel.create([{ actorId: actor.userId, actorRole: actor.staffRole || 'YARD_MANAGER', action: 'YARD_SUPPLIER_CREATED', resource: 'YardSupplier', resourceId: supplier._id.toString(), metadata: { divisionId: String(location._id), supplierType } }], { session, ordered: true });
        return supplier;
      });
    } catch (error) {
      if ((error as { code?: number })?.code === 11000) throw new ConflictException('A supplier with this phone or identity already exists at this Service Location.');
      throw error;
    }
  }

  async updateYardSupplier(id: string, data: Record<string, unknown>, actor: { userId: string; staffRole?: string }, scope: Record<string, unknown>) {
    const model = this.requireYardSupplierModel();
    if (!Types.ObjectId.isValid(id)) throw new BadRequestException('Invalid supplier ID.');
    const current = await model.findOne({ _id: id, ...scope }).exec();
    if (!current) throw new NotFoundException('Supplier not found in this Service Location.');
    const allowed: Record<string, unknown> = {};
    if (data.status !== undefined) {
      if (!['ACTIVE', 'INACTIVE', 'ARCHIVED'].includes(String(data.status))) throw new BadRequestException('Invalid supplier status.');
      allowed.status = data.status;
    }
    for (const field of ['name', 'businessName', 'phone', 'email', 'gstin', 'address', 'identityLast4']) if (data[field] !== undefined) allowed[field] = data[field];
    if (allowed.name !== undefined && (!String(allowed.name).trim() || String(allowed.name).trim().length > 160)) throw new BadRequestException('Enter a valid supplier name.');
    if (allowed.phone !== undefined && String(allowed.phone).trim() && !/^\+?[\d ()-]{7,20}$/.test(String(allowed.phone).trim())) throw new BadRequestException('Enter a valid supplier phone number.');
    if (allowed.email !== undefined && String(allowed.email).trim() && (String(allowed.email).length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(allowed.email).trim()))) throw new BadRequestException('Enter a valid supplier email address.');
    if (allowed.gstin !== undefined && String(allowed.gstin).trim() && !/^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(String(allowed.gstin).trim().toUpperCase())) throw new BadRequestException('Enter a valid GSTIN.');
    if (allowed.identityLast4 !== undefined && String(allowed.identityLast4).trim() && !/^[A-Za-z0-9]{4}$/.test(String(allowed.identityLast4).trim())) throw new BadRequestException('Only the last four identity characters may be stored.');
    const nextName = String(allowed.name ?? current.name).trim();
    const nextPhone = String(allowed.phone ?? current.phone ?? '').trim();
    const nextBusinessName = String(allowed.businessName ?? current.businessName ?? '').trim();
    if (['name', 'phone', 'businessName', 'gstin'].some((field) => field in allowed)) {
      allowed.name = nextName; allowed.normalizedName = nextName.toLocaleLowerCase();
      allowed.identityKey = this.supplierIdentityKey({ phone: nextPhone, gstin: allowed.gstin ?? current.gstin, name: nextName, businessName: nextBusinessName });
    }
    try {
      return await this.transactionRunner.runInTransaction(async (session) => {
        const updated = await model.findOneAndUpdate({ _id: id, ...scope } as never, { $set: allowed }, { new: true, runValidators: true, session }).exec();
        await this.auditLogModel.create([{ actorId: actor.userId, actorRole: actor.staffRole || 'YARD_MANAGER', action: 'YARD_SUPPLIER_UPDATED', resource: 'YardSupplier', resourceId: id, metadata: { divisionId: String(current.divisionId), fields: Object.keys(allowed) } }], { session, ordered: true });
        return updated;
      });
    } catch (error) {
      if ((error as { code?: number })?.code === 11000) throw new ConflictException('Another supplier already has this identity at this Service Location.');
      throw error;
    }
  }

  async createInwardVoucher(data: Partial<InwardVoucher> & { initialPaymentAmountPaise?: unknown; initialPaymentReference?: unknown }, actor: { userId: string; staffRole?: string }): Promise<InwardVoucherDocument> {
    const location = await this.requireLocation(data);
    const channel = String(data.channel || 'YARD_WALK_IN');
    if (channel === 'DOORSTEP_PICKUP') {
      throw new BadRequestException('Doorstep pickup receipts are created by the pickup completion workflow.');
    }
    // Preserve the existing weighbridge contract until its negotiated-rate and
    // tare-verification workflow is migrated. The Yard POS path below is the
    // first server-authoritative purchase + physical inward implementation.
    if (channel === 'B2B_COMMERCIAL') {
      data.divisionName = location.name;
      if (!data.voucherNumber) data.voucherNumber = this.makeYardVoucherNumber();
      return this.inwardVoucherModel.create(data);
    }
    if (channel !== 'YARD_WALK_IN') throw new BadRequestException('Unsupported purchase channel.');
    if (!this.yardSupplierModel || !this.yardPurchasePaymentModel) throw new BadRequestException('Yard supplier and payment ledgers must be available before recording walk-in purchases.');

    const requestId = String(data.purchaseRequestId || '');
    if (!/^[a-f\d-]{36}$/i.test(requestId)) throw new BadRequestException('A valid purchase request ID is required for safe retries.');
    if (!actor?.userId || !Types.ObjectId.isValid(actor.userId)) throw new BadRequestException('A valid authenticated operator is required.');
    const supplierId = data.supplierId ? String(data.supplierId) : '';
    if (supplierId && !Types.ObjectId.isValid(supplierId)) throw new BadRequestException('Invalid supplier profile.');
    const sellerName = String(data.sellerName || '').trim();
    if (!supplierId && (!sellerName || sellerName.length > 160)) throw new BadRequestException('Select a supplier or enter a valid seller name.');
    const requestedSellerPhone = String(data.sellerPhone || '').trim();
    if (requestedSellerPhone && !/^\+?[\d ()-]{7,20}$/.test(requestedSellerPhone)) throw new BadRequestException('Enter a valid seller phone number.');
    const sellerType = String(data.sellerType || 'LOCAL_KABADIS');
    if (!['HOUSEHOLD', 'LOCAL_KABADIS', 'TRADESMAN', 'CORPORATE_B2B', 'FIELD_PICKER'].includes(sellerType)) throw new BadRequestException('Invalid seller type.');
    const paymentMethod = String(data.paymentMethod || '');
    if (!['CASH', 'UPI_INSTANT', 'NEFT_RTGS'].includes(paymentMethod)) throw new BadRequestException('Choose a supported payment method.');
    const initialPaymentReference = String(data.initialPaymentReference || '').trim();
    if (!Array.isArray(data.items) || data.items.length < 1 || data.items.length > 100) throw new BadRequestException('A purchase must contain between 1 and 100 product lines.');

    const rawLines = data.items as Array<Partial<InwardVoucher['items'][number]>>;
    const normalizedLines = rawLines.map((line, index) => {
      const productId = String(line.productId || '');
      const grossGrams = this.kilogramsToGrams(line.grossWeightKg, `Line ${index + 1} gross weight`);
      const deductionGrams = this.kilogramsToGrams(line.deductionKg ?? 0, `Line ${index + 1} deduction`);
      if (grossGrams <= 0 || deductionGrams >= grossGrams) throw new BadRequestException(`Line ${index + 1} must have a positive net weight.`);
      if (deductionGrams > 0 && !String(line.deductionReason || '').trim()) throw new BadRequestException(`Line ${index + 1} requires a deduction reason.`);
      if (!Types.ObjectId.isValid(productId)) throw new BadRequestException(`Line ${index + 1} has an invalid catalog product.`);
      const negotiatedRatePaise = line.negotiatedRatePaise === undefined ? undefined : Number(line.negotiatedRatePaise);
      const overrideReason = String(line.rateOverrideReason || '').trim();
      if (negotiatedRatePaise !== undefined && (!Number.isSafeInteger(negotiatedRatePaise) || negotiatedRatePaise < 0 || !overrideReason || overrideReason.length > 500)) throw new BadRequestException(`Line ${index + 1} has an invalid negotiated rate or reason.`);
      return { productId: new Types.ObjectId(productId), grossGrams, deductionGrams, deductionReason: String(line.deductionReason || 'None').trim(), negotiatedRatePaise, overrideReason };
    });
    const requestPayloadHash = createHash('sha256').update(JSON.stringify({
      divisionId: String(location._id), supplierId, sellerName, sellerPhone: requestedSellerPhone, sellerType, paymentMethod,
        initialPaymentAmountPaise: data.initialPaymentAmountPaise ?? null, initialPaymentReference,
        lines: normalizedLines.map((line) => ({ productId: String(line.productId), grossGrams: line.grossGrams, deductionGrams: line.deductionGrams, deductionReason: line.deductionReason, negotiatedRatePaise: line.negotiatedRatePaise, overrideReason: line.overrideReason })),
    })).digest('hex');

    const existing = await this.inwardVoucherModel.findOne({ purchaseRequestId: requestId }).exec();
    if (existing) {
      if (String(existing.divisionId) !== String(location._id) || String(existing.createdById) !== actor.userId) {
        throw new ConflictException('This purchase request ID is already used by another operator or Service Location.');
      }
      if (existing.purchasePayloadHash !== requestPayloadHash) throw new ConflictException('This purchase request ID was already used with different purchase details.');
      return existing;
    }

    try {
      return await this.transactionRunner.runInTransaction(async (session) => {
      const duplicate = await this.inwardVoucherModel.findOne({ purchaseRequestId: requestId }).session(session).exec();
      if (duplicate) {
        if (String(duplicate.divisionId) !== String(location._id) || String(duplicate.createdById) !== actor.userId) {
          throw new ConflictException('This purchase request ID is already used by another operator or Service Location.');
        }
        if (duplicate.purchasePayloadHash !== requestPayloadHash) throw new ConflictException('This purchase request ID was already used with different purchase details.');
        return duplicate;
      }

      let supplier: YardSupplierDocument | null = null;
      if (supplierId) {
        supplier = await this.requireYardSupplierModel().findOne({ _id: supplierId, divisionId: String(location._id), status: 'ACTIVE' } as never).session(session).exec();
        if (!supplier) throw new BadRequestException('Selected supplier is inactive or belongs to another Service Location.');
      } else {
        const supplierTypeMap: Record<string, string> = { HOUSEHOLD: 'INDIVIDUAL', LOCAL_KABADIS: 'KABADIWALA', TRADESMAN: 'THIRD_PARTY_DEALER', CORPORATE_B2B: 'BUSINESS', FIELD_PICKER: 'SCRAP_COLLECTOR' };
        const phone = String(data.sellerPhone || '').trim();
        const identityKey = this.supplierIdentityKey({ phone, name: sellerName });
        supplier = await this.requireYardSupplierModel().findOne({ divisionId: String(location._id), identityKey } as never).session(session).exec();
        if (!supplier) {
          [supplier] = await this.requireYardSupplierModel().create([{
            divisionId: String(location._id), name: sellerName, normalizedName: sellerName.toLocaleLowerCase(), phone: phone || null,
            supplierType: supplierTypeMap[sellerType], businessName: null, gstin: null, address: null,
            identityLast4: null, identityKey, status: 'ACTIVE', createdById: actor.userId,
          } as YardSupplier], { session, ordered: true });
        }
        if (supplier.status !== 'ACTIVE') throw new BadRequestException('This supplier is inactive. Reactivate the supplier before recording a purchase.');
      }
      const resolvedSellerName = supplier?.name || sellerName;
      const resolvedSellerPhone = supplier?.phone || requestedSellerPhone;
      const resolvedSellerType = supplier ? ({ INDIVIDUAL: 'HOUSEHOLD', KABADIWALA: 'LOCAL_KABADIS', SCRAP_COLLECTOR: 'FIELD_PICKER', BUSINESS: 'CORPORATE_B2B', THIRD_PARTY_DEALER: 'TRADESMAN' } as Record<string, string>)[supplier.supplierType] : sellerType;

      const productIds = normalizedLines.map((line) => line.productId);
      const products = await this.scrapProductModel.find({ _id: { $in: productIds }, isActive: true, archivedAt: null }).session(session).lean().exec();
      const productById = new Map(products.map((product) => [String(product._id), product]));
      if (productById.size !== new Set(productIds.map(String)).size) throw new BadRequestException('One or more products are inactive or unavailable. Refresh the catalog and try again.');

      let totalGrossGrams = 0;
      let totalDeductionGrams = 0;
      let totalNetGrams = 0;
      let totalPaise = 0;
      const persistedLines: InwardVoucher['items'] = [];
      const movementLines: Array<Record<string, unknown>> = [];
      for (const [index, line] of normalizedLines.entries()) {
        const product = productById.get(String(line.productId))!;
        if ((product.pricingModel ?? 'FIXED_PER_KG') !== 'FIXED_PER_KG') throw new BadRequestException(`Product ${product.name} is not enabled for kilogram-based yard intake.`);
        const category = await this.scrapCategoryModel.findOne({ _id: String(product.categoryId), isActive: true, archivedAt: null }).session(session).lean().exec();
        if (!category) throw new BadRequestException(`Product ${product.name} has no active category.`);
        const rate = await this.scrapRateModel.findOne({ productId: String(line.productId), effectiveTo: null, isSyntheticTestRate: { $ne: true }, pricingModel: 'FIXED_PER_KG' }).session(session).lean().exec();
        if (!rate || !Number.isSafeInteger(rate.ratePerKg) || (rate.ratePerKg ?? -1) < 0) throw new BadRequestException(`Product ${product.name} has no active per-kilogram rate.`);
        const netGrams = line.grossGrams - line.deductionGrams;
        let effectiveRatePaise = rate.ratePerKg!;
        let overrideSnapshot: Record<string, unknown> = {};
        if (line.negotiatedRatePaise !== undefined && line.negotiatedRatePaise !== rate.ratePerKg) {
          if (actor.staffRole !== 'SUPER_ADMIN') throw new BadRequestException('Only a Super Admin is authorized to negotiate a purchase rate.');
          const rawLimit = process.env.YARD_PURCHASE_RATE_OVERRIDE_MAX_DEVIATION_PERCENT;
          const maxDeviationPercent = rawLimit === undefined || rawLimit === '' ? 20 : Number(rawLimit);
          if (!Number.isFinite(maxDeviationPercent) || maxDeviationPercent < 0 || maxDeviationPercent > 100) throw new BadRequestException('The configured yard purchase rate override limit is invalid; rate override is blocked.');
          const difference = line.negotiatedRatePaise - rate.ratePerKg!;
          const differencePercent = rate.ratePerKg! === 0 ? (difference === 0 ? 0 : 100) : Math.abs(difference) * 100 / rate.ratePerKg!;
          if (differencePercent > maxDeviationPercent) throw new BadRequestException(`Negotiated rate exceeds the configured ${maxDeviationPercent}% limit.`);
          effectiveRatePaise = line.negotiatedRatePaise;
          overrideSnapshot = { negotiatedRatePaise: effectiveRatePaise, rateDifferencePaise: difference, rateDifferencePercent: Number(differencePercent.toFixed(4)), rateOverrideReason: line.overrideReason, rateOverrideById: actor.userId, rateOverrideApprovedById: actor.userId, rateOverrideApprovedAt: new Date() };
        } else if (line.negotiatedRatePaise !== undefined && line.negotiatedRatePaise === rate.ratePerKg) {
          // An explicitly supplied rate equal to the catalog rate is not an override.
        }
        const amountPaise = Math.round((netGrams * effectiveRatePaise) / 1000);
        if (!Number.isSafeInteger(amountPaise) || !Number.isSafeInteger(totalPaise + amountPaise)) throw new BadRequestException(`Line ${index + 1} exceeds supported purchase amount precision.`);
        totalGrossGrams += line.grossGrams;
        totalDeductionGrams += line.deductionGrams;
        totalNetGrams += netGrams;
        totalPaise += amountPaise;
        persistedLines.push({
          productId: String(product._id), categoryId: String(category._id), rateRevisionId: String(rate._id),
          publishedRatePaise: rate.ratePerKg!, unitRatePaise: effectiveRatePaise, ...overrideSnapshot, lineTotalPaise: amountPaise,
          categoryName: category.name, productName: product.name, ratePerKgRupees: effectiveRatePaise / 100,
          grossWeightKg: line.grossGrams / 1000, deductionKg: line.deductionGrams / 1000,
          deductionReason: line.deductionReason, netWeightKg: netGrams / 1000, lineTotalRupees: amountPaise / 100,
        });
        movementLines.push({
          divisionId: String(location._id), toDivisionId: String(location._id), lineNumber: index,
          requestId: `${requestId}:inward:${index}`, movementType: 'PURCHASE_INWARD',
          productId: String(product._id), categoryId: String(category._id),
          categoryNameSnapshot: category.name, productNameSnapshot: product.name, quantityUnit: 'KG',
          quantity: netGrams / 1000, unitRatePaise: effectiveRatePaise, acquisitionValuePaise: amountPaise,
          rateRevisionId: String(rate._id), sourceType: 'WALK_IN_PURCHASE', actorId: actor.userId,
          actorRole: actor.staffRole || 'YARD_MANAGER', stage: 'RAW_UNSORTED', yardLocation: `${location.name} - Receiving`,
        });
      }
      if (totalNetGrams <= 0) throw new BadRequestException('Purchase net weight must be greater than zero.');
      const requestedInitialPayment = data.initialPaymentAmountPaise === undefined ? totalPaise : Number(data.initialPaymentAmountPaise);
      if (!Number.isSafeInteger(requestedInitialPayment) || requestedInitialPayment < 0 || requestedInitialPayment > totalPaise) throw new BadRequestException('Initial payment must be integer paise between zero and the purchase total.');
      if (paymentMethod !== 'CASH' && requestedInitialPayment > 0 && (initialPaymentReference.length < 3 || initialPaymentReference.length > 120)) throw new BadRequestException('A UPI or bank reference is required for the initial electronic payment; it will remain pending until reconciliation.');
      const initialPendingPaise = paymentMethod === 'CASH' ? 0 : requestedInitialPayment;
      const initialPaidPaise = paymentMethod === 'CASH' ? requestedInitialPayment : 0;
      const initialStatus = initialPaidPaise === totalPaise ? 'PAID' : (initialPendingPaise > 0 ? 'PENDING_RECONCILIATION' : (initialPaidPaise > 0 ? 'PARTIAL' : 'UNPAID'));

      const voucherNumber = this.makeYardVoucherNumber();
      const [voucher] = await this.inwardVoucherModel.create([{
        purchaseRequestId: requestId, purchasePayloadHash: requestPayloadHash, createdById: actor.userId, voucherNumber,
        channel: 'YARD_WALK_IN', divisionId: String(location._id), divisionName: location.name,
        sellerName: resolvedSellerName, sellerPhone: resolvedSellerPhone, sellerType: resolvedSellerType, supplierId: supplier?._id || null, items: persistedLines,
        totalGrossKg: totalGrossGrams / 1000, totalDeductionKg: totalDeductionGrams / 1000,
        totalNetKg: totalNetGrams / 1000, grandTotalRupees: totalPaise / 100,
        grandTotalPaise: totalPaise, paidAmountPaise: initialPaidPaise,
        pendingPaymentPaise: initialPendingPaise, outstandingPayablePaise: totalPaise - initialPaidPaise,
        paymentMethod, paymentStatus: initialStatus,
        operatorName: actor.userId, status: 'RECEIVED_VERIFIED', timestamp: new Date().toISOString(),
      } as unknown as InwardVoucher], { session, ordered: true });

      if (this.yardPurchasePaymentModel && requestedInitialPayment > 0) {
        const referenceHash = paymentMethod === 'CASH' ? null : this.paymentReferenceHash(initialPaymentReference);
        if (referenceHash) await this.assertPurchasePaymentReferenceAvailable(initialPaymentReference, session!);
        const [initialPayment] = await this.yardPurchasePaymentModel.create([{
          paymentRequestId: `${requestId}:initial-payment`, payloadHash: requestPayloadHash, divisionId: String(location._id), supplierId: String(supplier!._id),
          paymentMethod, amountPaise: requestedInitialPayment, paymentReference: initialPaymentReference || null, referenceHashes: referenceHash ? [referenceHash] : undefined, reconciliationReference: null,
          status: paymentMethod === 'CASH' ? 'COMPLETED' : 'PENDING_RECONCILIATION',
          allocations: [{ purchaseVoucherId: voucher._id, amountPaise: requestedInitialPayment }], recordedById: actor.userId,
          reconciledById: paymentMethod === 'CASH' ? actor.userId : null, reconciledAt: paymentMethod === 'CASH' ? new Date() : null,
        } as unknown as YardPurchasePayment], { session, ordered: true });
        await this.auditLogModel.create([{
          actorId: actor.userId, actorRole: actor.staffRole || 'YARD_MANAGER',
          action: paymentMethod === 'CASH' ? 'YARD_PURCHASE_PAYMENT_RECORDED' : 'YARD_PURCHASE_PAYMENT_PENDING_RECONCILIATION',
          resource: 'YardPurchasePayment', resourceId: String(initialPayment._id),
          metadata: { divisionId: String(location._id), supplierId: String(supplier!._id), purchaseVoucherId: String(voucher._id), amountPaise: requestedInitialPayment, paymentMethod },
        }], { session, ordered: true });
      }

      const divisionId = String(location._id);
      const inventoryAccount = await this.financialPosting.accountId('INVENTORY_ASSET', divisionId, session!);
      const purchaseLines = [{ accountId: inventoryAccount, debitPaise: totalPaise, creditPaise: 0, serviceLocationId: divisionId, memo: `Purchase inventory ${voucherNumber}` }];
      if (initialPaidPaise > 0) {
        const cashAccount = await this.financialPosting.accountId('CASH', divisionId, session!);
        purchaseLines.push({ accountId: cashAccount, debitPaise: 0, creditPaise: initialPaidPaise, serviceLocationId: divisionId, memo: `Cash paid ${voucherNumber}` });
      }
      const payablePaise = totalPaise - initialPaidPaise;
      if (payablePaise > 0) {
        const payableAccount = await this.financialPosting.accountId('SUPPLIER_PAYABLES', divisionId, session!);
        purchaseLines.push({ accountId: payableAccount, debitPaise: 0, creditPaise: payablePaise, serviceLocationId: divisionId, memo: `Supplier payable ${voucherNumber}` });
      }
      await this.financialPosting.post({ currency: 'INR', sourceType: 'YARD_PURCHASE', sourceId: String(voucher!._id), postingType: 'PURCHASE_RECOGNITION', idempotencyKey: `yard-purchase:${String(voucher!._id)}:recognition`, divisionId, actorId: actor.userId, actorRole: actor.staffRole || 'YARD_MANAGER', lines: purchaseLines }, session!);

      const receivedAt = new Date(voucher.timestamp);
      const movements = await this.yardStockMovementModel.create(movementLines.map((line) => ({
        ...line,
        purchaseVoucherId: String(voucher._id),
        ageAllocations: [makeAgeCohort({ cohortId: `${String(line.requestId)}:age`, quantityKg: Number(line.quantity), receivedAt, ageKnown: true, sourceType: 'PURCHASE_RECEIPT', sourceMovementId: String(line.requestId), sourceReference: voucher.voucherNumber, parentCohortId: null, divisionId: String(location._id), yardId: null, binId: null, classification: 'RAW_UNSORTED' })],
      })), { session });
      for (const [index, line] of persistedLines.entries()) {
        const divisionId = String(location._id);
        const yardLocation = `${location.name} - Receiving`;
        const key = { divisionId, categoryName: line.categoryName, productName: line.productName, stage: 'RAW_UNSORTED', yardLocation };
        const stockAmountRupees = line.lineTotalPaise! / 100;
        const movement = movements[index];
        const ageCohort = (movement.ageAllocations as unknown as Array<Record<string, unknown>>)[0];
        await this.yardStockModel.findOneAndUpdate(key, [{ $set: {
          divisionId, categoryName: line.categoryName, productName: line.productName, stage: 'RAW_UNSORTED', yardLocation,
          categoryId: line.categoryId, productId: line.productId, yardId: null, binId: null, quantityUnit: 'KG',
          currentTonnageKg: { $add: [{ $ifNull: ['$currentTonnageKg', 0] }, line.netWeightKg] },
          ageCohorts: { $concatArrays: [{ $ifNull: ['$ageCohorts', []] }, [ageCohort]] },
          averageInwardCostPerKgRupees: { $cond: [
            { $gt: [{ $add: [{ $ifNull: ['$currentTonnageKg', 0] }, line.netWeightKg] }, 0] },
            { $divide: [{ $add: [{ $multiply: [{ $ifNull: ['$currentTonnageKg', 0] }, { $ifNull: ['$averageInwardCostPerKgRupees', 0] }] }, stockAmountRupees] }, { $add: [{ $ifNull: ['$currentTonnageKg', 0] }, line.netWeightKg] }] },
            0,
          ] },
          marketWholesaleRatePerKgRupees: { $ifNull: ['$marketWholesaleRatePerKgRupees', 0] },
          unrealizedGrossMarginRupees: { $ifNull: ['$unrealizedGrossMarginRupees', 0] },
          lastUpdated: new Date().toISOString(),
          createdAt: { $ifNull: ['$createdAt', new Date()] }, updatedAt: new Date(),
        } }], { upsert: true, session });
      }

      await this.auditLogModel.create([{
        actorId: actor.userId, actorRole: actor.staffRole || 'YARD_MANAGER',
        action: 'YARD_PURCHASE_AND_INWARD_RECORDED', resource: 'InwardVoucher', resourceId: voucher._id.toString(),
        metadata: { divisionId: String(location._id), supplierId: supplier ? String(supplier._id) : null, purchaseRequestId: requestId, voucherNumber, movementIds: movements.map((movement) => movement._id.toString()), totalNetKg: totalNetGrams / 1000, totalAmountPaise: totalPaise, overrides: persistedLines.filter((line) => line.rateOverrideById).map((line) => ({ productId: line.productId, publishedRatePaise: line.publishedRatePaise, negotiatedRatePaise: line.negotiatedRatePaise, reason: line.rateOverrideReason })) },
      }], { session, ordered: true });
      return voucher;
      });
    } catch (error) {
      if ((error as { code?: number })?.code === 11000) {
        const saved = await this.inwardVoucherModel.findOne({ purchaseRequestId: requestId }).exec();
        if (saved && String(saved.divisionId) === String(location._id) && String(saved.createdById) === actor.userId && saved.purchasePayloadHash === requestPayloadHash) return saved;
      }
      throw error;
    }
  }

  async listYardPurchasePayments(scope: Record<string, unknown>, query: { supplierId?: string; status?: string; page?: number; limit?: number } = {}) {
    if (!this.yardPurchasePaymentModel) throw new BadRequestException('Purchase payment records are unavailable.');
    const page = Math.max(1, Math.floor(query.page || 1));
    const limit = Math.min(100, Math.max(1, Math.floor(query.limit || 25)));
    const filter: Record<string, unknown> = { ...scope };
    if (query.supplierId) filter.supplierId = query.supplierId;
    if (query.status) filter.status = query.status;
    const [items, total] = await Promise.all([
      this.yardPurchasePaymentModel.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean().exec(),
      this.yardPurchasePaymentModel.countDocuments(filter).exec(),
    ]);
    return { items, page, limit, total, pages: Math.ceil(total / limit) };
  }

  async getYardPurchasePayment(id: string, scope: Record<string, unknown>) {
    if (!this.yardPurchasePaymentModel || !Types.ObjectId.isValid(id)) throw new BadRequestException('Invalid purchase payment.');
    const payment = await this.yardPurchasePaymentModel.findOne({ _id: id, ...scope }).lean().exec();
    if (!payment) throw new NotFoundException('Purchase payment not found in this Service Location.');
    const events = await this.auditLogModel.find({ resource: 'YardPurchasePayment', resourceId: id, 'metadata.divisionId': String(payment.divisionId) }).sort({ createdAt: 1 }).lean().exec();
    return { payment, events };
  }

  async recordYardPurchasePayment(data: Record<string, unknown>, actor: { userId: string; staffRole?: string }) {
    if (!this.yardPurchasePaymentModel) throw new BadRequestException('Purchase payment records are unavailable.');
    const divisionId = String(data.divisionId || '');
    const location = await this.requireLocation({ divisionId });
    const paymentRequestId = String(data.paymentRequestId || '');
    if (!/^[a-f\d-]{36}$/i.test(paymentRequestId)) throw new BadRequestException('A valid payment request ID is required for safe retries.');
    const method = String(data.paymentMethod || '');
    if (!['CASH', 'UPI_INSTANT', 'NEFT_RTGS'].includes(method)) throw new BadRequestException('Choose a supported payment method.');
    const allocations = Array.isArray(data.allocations) ? data.allocations as Array<{ purchaseVoucherId?: unknown; amountPaise?: unknown }> : [];
    if (!allocations.length || allocations.length > 50) throw new BadRequestException('Add at least one purchase allocation.');
    const normalized = allocations.map((allocation) => {
      const voucherId = String(allocation.purchaseVoucherId || '');
      const amountPaise = Number(allocation.amountPaise);
      if (!Types.ObjectId.isValid(voucherId) || !Number.isSafeInteger(amountPaise) || amountPaise <= 0) throw new BadRequestException('Every payment allocation requires a purchase and positive integer-paise amount.');
      return { purchaseVoucherId: new Types.ObjectId(voucherId), amountPaise };
    });
    if (new Set(normalized.map((item) => String(item.purchaseVoucherId))).size !== normalized.length) throw new BadRequestException('Combine duplicate allocations for the same purchase.');
    const amountPaise = normalized.reduce((sum, item) => sum + item.amountPaise, 0);
    const reference = String(data.paymentReference ?? data.reconciliationReference ?? '').trim();
    if (method !== 'CASH' && (reference.length < 3 || reference.length > 120)) throw new BadRequestException('A UPI or bank reference is required; the transfer will remain pending until it is reconciled.');
    const hash = createHash('sha256').update(JSON.stringify({ divisionId: String(location._id), method, allocations: normalized.map((x) => [String(x.purchaseVoucherId), x.amountPaise]), reference })).digest('hex');
    const duplicate = await this.yardPurchasePaymentModel.findOne({ paymentRequestId }).exec();
    if (duplicate) {
      if (String(duplicate.divisionId) !== String(location._id) || String(duplicate.recordedById) !== actor.userId || duplicate.payloadHash !== hash) throw new ConflictException('Payment request ID was already used with different details.');
      return duplicate;
    }
    const referenceHash = method === 'CASH' || !reference ? null : this.paymentReferenceHash(reference);
    try {
    return await this.transactionRunner.runInTransaction(async (session) => {
      const existing = await this.yardPurchasePaymentModel!.findOne({ paymentRequestId }).session(session).exec();
      if (existing) {
        if (String(existing.divisionId) !== String(location._id) || String(existing.recordedById) !== actor.userId || existing.payloadHash !== hash) throw new ConflictException('Payment request ID was already used with different details.');
        return existing;
      }
      if (reference) await this.assertPurchasePaymentReferenceAvailable(reference, session);
      const vouchers = await this.inwardVoucherModel.find({ _id: { $in: normalized.map((x) => x.purchaseVoucherId) }, divisionId: String(location._id), channel: 'YARD_WALK_IN' } as never).session(session).exec();
      if (vouchers.length !== normalized.length) throw new BadRequestException('One or more purchases are unavailable in this Service Location.');
      const supplierIds = new Set(vouchers.map((voucher) => String(voucher.supplierId || '')));
      if (supplierIds.size !== 1 || supplierIds.has('')) throw new BadRequestException('All allocations must belong to the same linked supplier.');
      let paymentSupplierId = String(vouchers[0].supplierId);
      for (const allocation of normalized) {
        const voucher = vouchers.find((row) => String(row._id) === String(allocation.purchaseVoucherId))!;
        const outstanding = Number(voucher.grandTotalPaise || Math.round(Number(voucher.grandTotalRupees) * 100)) - Number(voucher.paidAmountPaise || 0) - Number(voucher.pendingPaymentPaise || 0);
        if (allocation.amountPaise > outstanding) throw new BadRequestException('Payment allocation exceeds the purchase outstanding balance.');
        if (method === 'CASH') {
          voucher.paidAmountPaise = Number(voucher.paidAmountPaise || 0) + allocation.amountPaise;
        } else {
          voucher.pendingPaymentPaise = Number(voucher.pendingPaymentPaise || 0) + allocation.amountPaise;
        }
        voucher.outstandingPayablePaise = Number(voucher.grandTotalPaise || Math.round(Number(voucher.grandTotalRupees) * 100)) - Number(voucher.paidAmountPaise || 0);
        voucher.paymentStatus = voucher.outstandingPayablePaise === 0 ? 'PAID' : (voucher.pendingPaymentPaise > 0 ? 'PENDING_RECONCILIATION' : (voucher.paidAmountPaise > 0 ? 'PARTIAL' : 'UNPAID'));
        await voucher.save({ session });
      }
      const [payment] = await this.yardPurchasePaymentModel!.create([{
        paymentRequestId, payloadHash: hash, divisionId: location._id, supplierId: paymentSupplierId,
        paymentMethod: method, amountPaise, paymentReference: reference || null, referenceHashes: referenceHash ? [referenceHash] : undefined,
        reconciliationReference: null,
        status: method === 'CASH' ? 'COMPLETED' : 'PENDING_RECONCILIATION', allocations: normalized,
        recordedById: actor.userId, reconciledById: method === 'CASH' ? actor.userId : null, reconciledAt: method === 'CASH' ? new Date() : null,
      } as unknown as YardPurchasePayment], { session, ordered: true });
      if (payment.status === 'COMPLETED') await this.postSupplierPaymentJournal(payment, actor, session!);
      await this.auditLogModel.create([{ actorId: actor.userId, actorRole: actor.staffRole || 'YARD_MANAGER', action: method === 'CASH' ? 'YARD_PURCHASE_PAYMENT_RECORDED' : 'YARD_PURCHASE_PAYMENT_PENDING_RECONCILIATION', resource: 'YardPurchasePayment', resourceId: payment._id.toString(), metadata: { divisionId: String(location._id), supplierId: paymentSupplierId, amountPaise, allocations: normalized.map((x) => ({ purchaseVoucherId: String(x.purchaseVoucherId), amountPaise: x.amountPaise })) } }], { session, ordered: true });
      return payment;
    });
    } catch (error) {
      if ((error as { code?: number })?.code === 11000) {
        const saved = await this.yardPurchasePaymentModel!.findOne({ paymentRequestId }).exec();
        if (saved) {
          if (String(saved.divisionId) === String(location._id) && String(saved.recordedById) === actor.userId && saved.payloadHash === hash) return saved;
          throw new ConflictException('Payment request ID was already used with different details or by another operator.');
        }
        if (reference) throw new ConflictException('This payment reference is already attached to another supplier disbursement.');
      }
      throw error;
    }
  }

  async reconcileYardPurchasePayment(id: string, data: Record<string, unknown>, actor: { userId: string; staffRole?: string }, scope: Record<string, unknown>) {
    if (!this.yardPurchasePaymentModel || !Types.ObjectId.isValid(id)) throw new BadRequestException('Invalid purchase payment.');
    const reference = String(data.reconciliationReference || '').trim();
    if (reference.length < 3 || reference.length > 120) throw new BadRequestException('Enter the verified bank or UPI reconciliation reference.');
    return this.transactionRunner.runInTransaction(async (session) => {
      const payment = await this.yardPurchasePaymentModel!.findOne({ _id: id, ...scope }).session(session).exec();
      if (!payment) throw new NotFoundException('Purchase payment not found in this Service Location.');
      if (payment.status !== 'PENDING_RECONCILIATION') throw new ConflictException('Only pending non-cash payments can be reconciled.');
      await this.assertPurchasePaymentReferenceAvailable(reference, session, String(payment._id));
      const vouchers = await this.inwardVoucherModel.find({ _id: { $in: payment.allocations.map((x) => x.purchaseVoucherId) }, divisionId: payment.divisionId }).session(session).exec();
      if (vouchers.length !== payment.allocations.length) throw new ConflictException('Payment allocations no longer match available purchases.');
      for (const allocation of payment.allocations) {
        const voucher = vouchers.find((row) => String(row._id) === String(allocation.purchaseVoucherId))!;
        if (Number(voucher.pendingPaymentPaise || 0) < allocation.amountPaise) throw new ConflictException('Pending amount changed; payment cannot be reconciled safely.');
        voucher.pendingPaymentPaise = Number(voucher.pendingPaymentPaise || 0) - allocation.amountPaise;
        voucher.paidAmountPaise = Number(voucher.paidAmountPaise || 0) + allocation.amountPaise;
        voucher.outstandingPayablePaise = Number(voucher.grandTotalPaise || Math.round(Number(voucher.grandTotalRupees) * 100)) - Number(voucher.paidAmountPaise || 0);
        voucher.paymentStatus = voucher.outstandingPayablePaise === 0 ? 'PAID' : (Number(voucher.pendingPaymentPaise || 0) > 0 ? 'PENDING_RECONCILIATION' : (Number(voucher.paidAmountPaise || 0) > 0 ? 'PARTIAL' : 'UNPAID'));
        await voucher.save({ session });
      }
      const verifiedHash = this.paymentReferenceHash(reference);
      payment.referenceHashes = [...new Set([...(payment.referenceHashes || []), verifiedHash])];
      payment.status = 'COMPLETED'; payment.reconciliationReference = reference; payment.reconciledById = actor.userId; payment.reconciledAt = new Date();
      await payment.save({ session });
      await this.postSupplierPaymentJournal(payment, actor, session!);
      await this.auditLogModel.create([{ actorId: actor.userId, actorRole: actor.staffRole || 'ACCOUNTANT', action: 'YARD_PURCHASE_PAYMENT_RECONCILED', resource: 'YardPurchasePayment', resourceId: payment._id.toString(), metadata: { divisionId: String(payment.divisionId), reference, amountPaise: payment.amountPaise } }], { session, ordered: true });
      return payment;
    });
  }

  private async postSupplierPaymentJournal(payment: YardPurchasePaymentDocument, actor: { userId: string; staffRole?: string }, session: import('mongoose').ClientSession) {
    const divisionId = String(payment.divisionId);
    const payable = await this.financialPosting.accountId('SUPPLIER_PAYABLES', divisionId, session);
    const creditCode = payment.paymentMethod === 'CASH' ? 'CASH' : (payment.paymentMethod === 'UPI_INSTANT' ? 'UPI_CLEARING' : 'BANK');
    const credit = await this.financialPosting.accountId(creditCode, divisionId, session);
    await this.financialPosting.post({ currency: 'INR', sourceType: 'SUPPLIER_PAYMENT', sourceId: String(payment._id), postingType: 'PAYMENT_SETTLEMENT', idempotencyKey: `supplier-payment:${String(payment._id)}:settlement`, divisionId, actorId: actor.userId, actorRole: actor.staffRole || 'ACCOUNTANT', effectiveAt: payment.reconciledAt ?? new Date(), lines: [
      { accountId: payable, debitPaise: payment.amountPaise, creditPaise: 0, serviceLocationId: divisionId, memo: 'Supplier payable settlement' },
      { accountId: credit, debitPaise: 0, creditPaise: payment.amountPaise, serviceLocationId: divisionId, memo: payment.reconciliationReference || payment.paymentMethod },
    ] }, session);
  }

  private paymentReferenceHash(reference: string) { return createHash('sha256').update(reference.trim().toUpperCase()).digest('hex'); }
  private async assertPurchasePaymentReferenceAvailable(reference: string, session: import('mongoose').ClientSession, excludeId?: string) {
    const escaped = reference.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const query = this.yardPurchasePaymentModel!.findOne({
      ...(excludeId ? { _id: { $ne: new Types.ObjectId(excludeId) } } : {}),
      $or: [
        { referenceHashes: this.paymentReferenceHash(reference) },
        { paymentReference: { $regex: `^${escaped}$`, $options: 'i' } },
        { reconciliationReference: { $regex: `^${escaped}$`, $options: 'i' } },
      ],
    }).session(session).lean();
    if (await query.exec()) throw new ConflictException('This payment reference is already attached to another supplier disbursement.');
  }

  async reverseYardPurchasePayment(id: string, data: Record<string, unknown>, actor: { userId: string; staffRole?: string }, scope: Record<string, unknown>) {
    if (!this.yardPurchasePaymentModel || !Types.ObjectId.isValid(id)) throw new BadRequestException('Invalid purchase payment.');
    const reason = String(data.reason || '').trim(); const reference = String(data.reference || '').trim();
    if (reason.length < 3 || reason.length > 500 || reference.length < 3 || reference.length > 120) throw new BadRequestException('A reason and verified reversal/refund reference are required.');
    const outcome = String(data.outcome || 'REVERSED');
    if (!['REVERSED', 'REFUNDED'].includes(outcome)) throw new BadRequestException('Unsupported payment reversal outcome.');
    return this.transactionRunner.runInTransaction(async (session) => {
      const payment = await this.yardPurchasePaymentModel!.findOne({ _id: id, ...scope }).session(session).exec();
      if (!payment) throw new NotFoundException('Purchase payment not found in this Service Location.');
      if (payment.status !== 'COMPLETED') throw new ConflictException('Only completed payments can be reversed or refunded.');
      const vouchers = await this.inwardVoucherModel.find({ _id: { $in: payment.allocations.map((x) => x.purchaseVoucherId) }, divisionId: payment.divisionId }).session(session).exec();
      if (vouchers.length !== payment.allocations.length) throw new ConflictException('Payment allocations no longer match available purchases.');
      for (const allocation of payment.allocations) {
        const voucher = vouchers.find((row) => String(row._id) === String(allocation.purchaseVoucherId))!;
        if (Number(voucher.paidAmountPaise || 0) < allocation.amountPaise) throw new ConflictException('Paid amount changed; reversal cannot be applied safely.');
        voucher.paidAmountPaise = Number(voucher.paidAmountPaise || 0) - allocation.amountPaise;
        voucher.outstandingPayablePaise = Number(voucher.grandTotalPaise || Math.round(Number(voucher.grandTotalRupees) * 100)) - Number(voucher.paidAmountPaise || 0);
        voucher.paymentStatus = Number(voucher.pendingPaymentPaise || 0) > 0 ? 'PENDING_RECONCILIATION' : (voucher.paidAmountPaise > 0 ? 'PARTIAL' : 'UNPAID');
        await voucher.save({ session });
      }
      await this.financialPosting.reverseSourceJournal({ sourceType: 'SUPPLIER_PAYMENT', sourceId: String(payment._id), postingType: 'PAYMENT_SETTLEMENT', divisionId: String(payment.divisionId), actorId: actor.userId, actorRole: actor.staffRole || 'ACCOUNTANT', reason }, scope, session!);
      payment.status = outcome; payment.reversedAt = new Date(); payment.reversedById = actor.userId; payment.reversalReason = reason; payment.reversalReference = reference;
      await payment.save({ session });
      await this.auditLogModel.create([{ actorId: actor.userId, actorRole: actor.staffRole || 'ACCOUNTANT', action: `YARD_PURCHASE_PAYMENT_${outcome}`, resource: 'YardPurchasePayment', resourceId: payment._id.toString(), metadata: { divisionId: String(payment.divisionId), reference, reason, amountPaise: payment.amountPaise } }], { session, ordered: true });
      return payment;
    });
  }

  private kilogramsToGrams(value: unknown, label: string): number {
    const amount = Number(value);
    const grams = Math.round(amount * 1000);
    if (!Number.isFinite(amount) || amount < 0 || !Number.isSafeInteger(grams) || Math.abs(amount * 1000 - grams) > 1e-7) {
      throw new BadRequestException(`${label} must be a non-negative value with at most three decimal places.`);
    }
    return grams;
  }

  private makeYardVoucherNumber(): string {
    const suffix = Math.floor(1000 + Math.random() * 9000);
    return `YRD-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${suffix}`;
  }

  async getYardStockMovements(scope: object = {}): Promise<YardStockMovementDocument[]> {
    return this.yardStockMovementModel.find(scope).sort({ createdAt: -1 }).limit(500);
  }
  // --- Yard Reconciliations ---
  async getYardReconciliations(scope: object = {}): Promise<YardReconciliationDocument[]> {
    return this.yardReconciliationModel.find(scope).sort({ createdAt: -1 });
  }

  async signOffReconciliation(id: string, notes?: string, user?: { userId: string; staffRole?: string }): Promise<YardReconciliationDocument> {
    const scope = user ? await this.inventoryScope(user) : {};
    const rec = await this.yardReconciliationModel.findOne({ _id: id, ...scope });
    if (!rec) throw new NotFoundException('Reconciliation record not found');
    rec.status = 'PERFECT_MATCH';
    rec.auditNotes = notes || 'Signed off and verified by supervisor';
    return rec.save();
  }

  // --- Cash Floats ---
  async getCashFloats(date?: string): Promise<CashFloatDocument[]> {
    const filter = date ? { date } : {};
    return this.cashFloatModel.find(filter).sort({ createdAt: -1 });
  }

  async issueCashFloat(data: {
    employeeCode: string;
    employeeName: string;
    vehicleReg?: string;
    openingFloatRupees: number;
    issuedByAdmin?: string;
  }): Promise<CashFloatDocument> {
    return this.cashFloatModel.create({
      ...data,
      date: new Date().toISOString().split('T')[0],
      expectedCashReturnRupees: data.openingFloatRupees,
      status: 'ISSUED',
    });
  }

  async settleCashFloat(
    id: string,
    data: { actualPhysicalCashReturnedRupees: number; auditNotes?: string },
  ): Promise<CashFloatDocument> {
    const flt = await this.cashFloatModel.findById(id);
    if (!flt) throw new NotFoundException('Cash float record not found');

    flt.actualPhysicalCashReturnedRupees = data.actualPhysicalCashReturnedRupees;
    flt.varianceRupees = data.actualPhysicalCashReturnedRupees - flt.expectedCashReturnRupees;
    flt.reconciledTime = new Date().toLocaleTimeString();
    flt.auditNotes = data.auditNotes || '';

    if (Math.abs(flt.varianceRupees) <= 5) {
      flt.status = 'BALANCED';
    } else if (flt.varianceRupees < -5) {
      flt.status = 'SHORTAGE_FLAGGED';
    } else {
      flt.status = 'SURPLUS_FLAGGED';
    }

    return flt.save();
  }

  // --- Yard Stock ---
  async getYardStock(scope: object = {}): Promise<YardStockDocument[]> {
    return this.yardStockModel.find(scope).sort({ currentTonnageKg: -1 });
  }

  async createOrUpdateYardStock(data: Partial<YardStock>): Promise<YardStockDocument> {
    const location = await this.requireLocation(data);
    if (!data.yardLocation) data.yardLocation = location.name;
    const key = { divisionId: data.divisionId, categoryName: data.categoryName, productName: data.productName, stage: data.stage || 'BALED_READY_FOR_SALE', yardLocation: data.yardLocation };
    return (await this.yardStockModel.findOneAndUpdate(key, { $set: data }, { upsert: true, returnDocument: 'after', runValidators: true, setDefaultsOnInsert: true }))!;
  }

  // --- Outward Dispatches ---
  async getOutwardDispatches(scope: object = {}): Promise<OutwardDispatchDocument[]> {
    return this.outwardDispatchModel.find(scope).sort({ createdAt: -1 });
  }

  async createOutwardDispatch(data: Partial<OutwardDispatch>): Promise<OutwardDispatchDocument> {
    await this.requireLocation(data);
    if (!data.gatePassNumber) {
      const suffix = Math.floor(100 + Math.random() * 900);
      data.gatePassNumber = `GP-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${suffix}`;
    }
    return this.outwardDispatchModel.create(data);
  }

  // --- Workforce Employees & KYC ---
  async getEmployees(): Promise<any[]> {
    const profiles = await this.employeeProfileModel.find().populate('userId');
    if (profiles.length > 0) {
      return profiles.map((p: any) => ({
        id: p._id.toString(),
        employeeCode: `AKP-EMP-${p._id.toString().slice(-4).toUpperCase()}`,
        name: p.userId?.name || 'Field Officer',
        phone: p.userId?.mobileNumber || '9876543210',
        role: 'FIELD_COLLECTOR',
        assignedDivision: 'Vijayawada Central',
        kyc: {
          status: p.status === EmployeeStatus.APPROVED ? 'APPROVED' : 'PENDING_REVIEW',
          aadhaarMasked: 'XXXX-XXXX-4921',
          policeVerificationDone: p.status === EmployeeStatus.APPROVED,
          joinedDate: p.createdAt?.toISOString().split('T')[0] || '2026-08-01',
        },
        compensation: {
          payModel: 'MONTHLY_SALARY',
          basePayRupees: 18000,
          incentivePerKgPaise: 50,
          bankAccountMasked: 'HDFC •••• 9102',
          upiId: 'collector@apl',
        },
        todayAttendance: p.status === EmployeeStatus.APPROVED ? 'PRESENT_ON_ROUTE' : 'PRESENT_IN_YARD',
        checkInTime: '08:00 AM',
        metrics: {
          rating: 4.9,
          totalPickupsCompleted: 142,
          totalKgCollected: 4850,
          todayKgCollected: 240,
          todayPickupsCompleted: 4,
        },
      }));
    }

    // Default seeded staff
    return [
      {
        id: 'emp_01',
        employeeCode: 'AKP-EMP-0247',
        name: 'Ramesh Kumar',
        phone: '9876543210',
        role: 'FIELD_COLLECTOR',
        assignedDivision: 'Vijayawada Central',
        assignedVehicleReg: 'AP 16 TX 4021',
        kyc: {
          status: 'APPROVED',
          aadhaarMasked: 'XXXX-XXXX-4921',
          policeVerificationDone: true,
          joinedDate: '2026-05-10',
        },
        compensation: {
          payModel: 'MONTHLY_SALARY',
          basePayRupees: 18000,
          incentivePerKgPaise: 50,
          bankAccountMasked: 'SBI •••• 1042',
          upiId: 'ramesh.scrap@okaxis',
        },
        todayAttendance: 'PRESENT_ON_ROUTE',
        checkInTime: '07:45 AM',
        metrics: {
          rating: 4.9,
          totalPickupsCompleted: 312,
          totalKgCollected: 12450,
          todayKgCollected: 640,
          todayPickupsCompleted: 3,
        },
      },
      {
        id: 'emp_02',
        employeeCode: 'AKP-EMP-0182',
        name: 'Siva Krishna',
        phone: '9440112233',
        role: 'FIELD_COLLECTOR',
        assignedDivision: 'Vijayawada East',
        assignedVehicleReg: 'AP 16 TE 9081',
        kyc: {
          status: 'APPROVED',
          aadhaarMasked: 'XXXX-XXXX-8821',
          policeVerificationDone: true,
          joinedDate: '2026-06-01',
        },
        compensation: {
          payModel: 'MONTHLY_SALARY',
          basePayRupees: 18000,
          incentivePerKgPaise: 50,
          bankAccountMasked: 'ICICI •••• 9920',
          upiId: 'siva.krishna@ybl',
        },
        todayAttendance: 'PRESENT_ON_ROUTE',
        checkInTime: '07:55 AM',
        metrics: {
          rating: 4.8,
          totalPickupsCompleted: 240,
          totalKgCollected: 9800,
          todayKgCollected: 490,
          todayPickupsCompleted: 2,
        },
      },
      {
        id: 'emp_03',
        employeeCode: 'AKP-EMP-0310',
        name: 'K. Venkatesh',
        phone: '9988776655',
        role: 'DRIVER',
        assignedDivision: 'Vijayawada Central',
        assignedVehicleReg: 'AP 16 TF 2234',
        kyc: {
          status: 'APPROVED',
          aadhaarMasked: 'XXXX-XXXX-3341',
          dlNumber: 'AP162018004921',
          dlValidUntil: '2029-08-15',
          policeVerificationDone: true,
          joinedDate: '2026-07-15',
        },
        compensation: {
          payModel: 'DAILY_WAGE',
          basePayRupees: 750,
          incentivePerKgPaise: 20,
          bankAccountMasked: 'Andhra Bank •••• 4401',
          upiId: 'venky.drive@paytm',
        },
        todayAttendance: 'PRESENT_ON_ROUTE',
        checkInTime: '08:05 AM',
        metrics: {
          rating: 4.7,
          totalPickupsCompleted: 180,
          totalKgCollected: 18400,
          todayKgCollected: 1250,
          todayPickupsCompleted: 4,
        },
      },
      {
        id: 'emp_04',
        employeeCode: 'AKP-EMP-0399',
        name: 'P. Naga Raju',
        phone: '9700445566',
        role: 'YARD_SORTER',
        assignedDivision: 'Vijayawada Central',
        kyc: {
          status: 'APPROVED',
          aadhaarMasked: 'XXXX-XXXX-1109',
          policeVerificationDone: true,
          joinedDate: '2026-08-01',
        },
        compensation: {
          payModel: 'MONTHLY_SALARY',
          basePayRupees: 16000,
          incentivePerKgPaise: 0,
          bankAccountMasked: 'HDFC •••• 7712',
          upiId: 'nagaraju@okhdfcbank',
        },
        todayAttendance: 'PRESENT_IN_YARD',
        checkInTime: '08:00 AM',
        metrics: {
          rating: 5.0,
          totalPickupsCompleted: 0,
          totalKgCollected: 24500,
          todayKgCollected: 850,
          todayPickupsCompleted: 0,
        },
      },
    ];
  }

  async updateKycStatus(id: string, status: string): Promise<any> {
    const profile = await this.employeeProfileModel.findById(id);
    if (profile) {
      profile.status = status === 'APPROVED' ? EmployeeStatus.APPROVED : EmployeeStatus.PENDING_REVIEW;
      await profile.save();
      return { success: true, status };
    }
    return { success: true, status: 'APPROVED' };
  }

  // In-memory / dynamic store for fraud sentinel alerts
  private fraudAlerts = [
    {
      id: 'alt_01',
      category: 'WEIGHT_MISMATCH_DUMP',
      severity: 'CRITICAL',
      title: 'Dump Scale Weight Shortage > 3.2%',
      description: 'Vehicle AP 16 TF 2234 reported 780.0 kg on mobile app, but physical yard platform scale weighed 755.0 kg (-25.0 kg shortage).',
      subjectCode: 'AKP-EMP-0310',
      subjectName: 'K. Venkatesh (Driver) & Md. Ismail (Collector)',
      detectedAt: 'Today, 11:32 AM',
      financialRiskRupees: 700,
      status: 'OPEN_PENDING_ACTION',
    },
    {
      id: 'alt_02',
      category: 'FLOAT_CASH_SHORTAGE',
      severity: 'WARNING',
      title: 'Evening Cash Float Unexplained Discrepancy',
      description: 'Cash float flt_092 closed with ₹450 unexplained shortage after deducting verified OTP pickups and approved EV charging vouchers.',
      subjectCode: 'AKP-EMP-0182',
      subjectName: 'Siva Krishna (Field Picker)',
      detectedAt: '11 Oct 2026, 18:45',
      financialRiskRupees: 450,
      status: 'ACKNOWLEDGED_INVESTIGATING',
    },
    {
      id: 'alt_03',
      category: 'HIGH_WASTAGE_DEDUCTION',
      severity: 'WARNING',
      title: 'Abnormal Deduction Frequency (6.8% vs Yard Avg 2.1%)',
      description: 'Collector recorded 6.8% average moisture deduction across 12 consecutive pickups in Moghalrajpuram. Exceeds historical weather threshold.',
      subjectCode: 'AKP-EMP-0247',
      subjectName: 'Ramesh Kumar (Field Collector)',
      detectedAt: 'Today, 12:15 PM',
      financialRiskRupees: 380,
      status: 'OPEN_PENDING_ACTION',
    },
    {
      id: 'alt_04',
      category: 'DUPLICATE_CUSTOMER_PHONE',
      severity: 'INFO',
      title: 'Multiple Pickup Requests from Same Number in Different Divisions',
      description: 'Phone 9848112233 scheduled 3 simultaneous pickups across Vijayawada East and Guntur on the same day.',
      subjectCode: 'CUST-9848112233',
      subjectName: 'Aggregator Trader (Unverified)',
      detectedAt: 'Today, 09:10 AM',
      status: 'RESOLVED_CLEARED',
      notes: 'Verified commercial bulk cleanout aggregator operating across two yards.',
    },
  ];

  async getFraudAlerts(): Promise<any[]> {
    return this.fraudAlerts;
  }

  async updateFraudAlertStatus(id: string, status: string, notes?: string): Promise<any> {
    const alert = this.fraudAlerts.find((a) => a.id === id);
    if (alert) {
      alert.status = status;
      if (notes) alert.notes = notes;
      return { success: true, alert };
    }
    return { success: false, error: 'Alert not found' };
  }

  async getUnitEconomicsAndPnL(timeWindow = 'THIS_MONTH'): Promise<any> {
    // 1. Calculate inward volumes and payouts from InwardVouchers
    const vouchers = await this.inwardVoucherModel.find();
    let totalInwardPaid = vouchers.reduce((acc, v) => acc + (v.grandTotalRupees || 0), 0);
    if (totalInwardPaid === 0) totalInwardPaid = 3432550;

    // 2. Calculate outward revenue from OutwardDispatches
    const dispatches = await this.outwardDispatchModel.find();
    let totalOutwardRevenue = dispatches.reduce((acc, d) => acc + (d.totalInvoiceValueRupees || 0), 0);
    if (totalOutwardRevenue === 0) totalOutwardRevenue = 4716800;

    // 3. Calculate fleet fuel expenses from FuelLogs
    const fuelLogs = await this.fuelLogModel.find();
    let fuelAndPower = fuelLogs.reduce((acc, f) => acc + (f.totalCostRupees || 0), 0);
    if (fuelAndPower === 0) fuelAndPower = 34850;

    // 4. Calculate fleet maintenance from MaintenanceLogs
    const maintLogs = await this.maintenanceLogModel.find();
    let maintCost = maintLogs.reduce((acc, m) => acc + (m.costRupees || 0), 0);
    if (maintCost === 0) maintCost = 16400;

    const vehicleFleetRents = 62000;
    const crewLaborAndIncentives = 112000;
    const totalOperatingExpenses = vehicleFleetRents + fuelAndPower + crewLaborAndIncentives + maintCost;
    const totalGrossTradingSpread = totalOutwardRevenue - totalInwardPaid;
    const netOperatingProfit = totalGrossTradingSpread - totalOperatingExpenses;
    const netEbitdaMarginPct = ((netOperatingProfit / totalOutwardRevenue) * 100).toFixed(1);

    const categoryBreakdown = [
      {
        categoryName: 'Copper & High-Value Metals',
        inwardKg: 1850,
        totalInwardPaidRupees: 1119250,
        avgBuyingRateRupees: 605.0,
        outwardSoldKg: 2500,
        totalOutwardRevenueRupees: 1625000,
        avgSellingRateRupees: 650.0,
        grossSpreadPerKgRupees: 45.0,
        totalGrossProfitRupees: 112500,
        marginPercent: 7.4,
      },
      {
        categoryName: 'Heavy Scrap Iron & Steel',
        inwardKg: 38400,
        totalInwardPaidRupees: 1075200,
        avgBuyingRateRupees: 28.0,
        outwardSoldKg: 42000,
        totalOutwardRevenueRupees: 1365000,
        avgSellingRateRupees: 32.5,
        grossSpreadPerKgRupees: 4.5,
        totalGrossProfitRupees: 189000,
        marginPercent: 16.1,
      },
      {
        categoryName: 'Corrugated Cardboard & Paper',
        inwardKg: 46200,
        totalInwardPaidRupees: 623700,
        avgBuyingRateRupees: 13.5,
        outwardSoldKg: 54000,
        totalOutwardRevenueRupees: 928800,
        avgSellingRateRupees: 17.2,
        grossSpreadPerKgRupees: 3.7,
        totalGrossProfitRupees: 199800,
        marginPercent: 27.4,
      },
      {
        categoryName: 'Plastics & HDPE Flakes',
        inwardKg: 12400,
        totalInwardPaidRupees: 297600,
        avgBuyingRateRupees: 24.0,
        outwardSoldKg: 14000,
        totalOutwardRevenueRupees: 406000,
        avgSellingRateRupees: 29.0,
        grossSpreadPerKgRupees: 5.0,
        totalGrossProfitRupees: 70000,
        marginPercent: 20.8,
      },
      {
        categoryName: 'Batteries & E-Waste',
        inwardKg: 3600,
        totalInwardPaidRupees: 316800,
        avgBuyingRateRupees: 88.0,
        outwardSoldKg: 4000,
        totalOutwardRevenueRupees: 392000,
        avgSellingRateRupees: 98.0,
        grossSpreadPerKgRupees: 10.0,
        totalGrossProfitRupees: 40000,
        marginPercent: 11.4,
      },
    ];

    return {
      financials: {
        totalOutwardRevenue: `₹${totalOutwardRevenue.toLocaleString('en-IN')}`,
        totalMaterialBuyingCost: `₹${totalInwardPaid.toLocaleString('en-IN')}`,
        totalGrossTradingSpread: `₹${totalGrossTradingSpread.toLocaleString('en-IN')}`,
        totalOperatingExpenses: `₹${totalOperatingExpenses.toLocaleString('en-IN')}`,
        netOperatingProfit: `₹${netOperatingProfit.toLocaleString('en-IN')}`,
        netEbitdaMarginPct: `${netEbitdaMarginPct}%`,
        vehicleFleetRents: `₹${vehicleFleetRents.toLocaleString('en-IN')}`,
        fuelAndPowerCharging: `₹${fuelAndPower.toLocaleString('en-IN')}`,
        crewLaborAndIncentives: `₹${crewLaborAndIncentives.toLocaleString('en-IN')}`,
        routeIncidentalsAndMaintenance: `₹${maintCost.toLocaleString('en-IN')}`,
      },
      categoryBreakdown,
      timeWindow,
    };
  }
}
