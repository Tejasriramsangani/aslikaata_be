import { FinancialPostingService } from '../../operations/financial-posting.service.js';
import { StaffRole } from '../../../common/decorators/staff-access.decorator.js';
import { Injectable, NotFoundException, ForbiddenException, ConflictException, BadRequestException, ServiceUnavailableException, OnModuleInit, Logger, Optional } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types, isValidObjectId } from 'mongoose';
import { Division, DivisionDocument } from '../schemas/division.schema.js';
import { TransactionRunner } from '../../../common/database/transaction-runner.js';
import { SequenceService } from '../../../common/database/sequence.service.js';
import type { ClientSession, QueryFilter } from 'mongoose';
import { Pickup, PickupDocument } from '../../pickups/schemas/pickup.schema.js';
import { PickupStatus } from '../../pickups/schemas/pickup-status.enum.js';
import { AuditLog, AuditLogDocument } from '../../../common/audit/audit-log.schema.js';

@Injectable()
export class DivisionService implements OnModuleInit {
  private readonly logger = new Logger(DivisionService.name);

  constructor(
    @InjectModel(Division.name)
    private readonly divisionModel: Model<DivisionDocument>,
    @Optional() private readonly transactionRunner?: TransactionRunner,
    @Optional() private readonly sequenceService?: SequenceService,
    @Optional() private readonly finance?: FinancialPostingService,
    @Optional() @InjectModel(Pickup.name) private readonly pickupModel?: Model<PickupDocument>,
    @Optional() @InjectModel(AuditLog.name) private readonly auditModel?: Model<AuditLogDocument>,
  ) {}

  private async checkOverlap(candidate: Partial<Division>, session: ClientSession, excludeId?: string) {
    if (candidate.isActive === false) return;
    const choices: Record<string, unknown>[] = [];
    if (candidate.pincodes?.length) choices.push({ pincodes: { $in: candidate.pincodes } });
    if (candidate.boundary) choices.push({ boundary: { $geoIntersects: { $geometry: candidate.boundary } } });
    if (!choices.length) return;
    const query: Record<string, unknown> = { isActive: true, $or: choices };
    if (excludeId) query._id = { $ne: excludeId };
    const overlap = await this.divisionModel.findOne(query).session(session);
    if (overlap) throw new ConflictException('Coverage overlaps another active service area.');
  }

  private validateInput(data: Partial<Division>, creating = false): Partial<Division> {
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new BadRequestException('Invalid service area');
    if (Object.keys(data).some((key) => !['name', 'code', 'city', 'state', 'country', 'pincodes', 'boundary', 'isActive'].includes(key))) throw new BadRequestException('Unknown service area field');
    const result: Partial<Division> = {};
    for (const field of ['name', 'code'] as const) {
      const value = data[field];
      if (creating || value !== undefined) {
        if (typeof value !== 'string' || !value.trim() || value.trim().length > 100) throw new BadRequestException(`Invalid ${field}`);
        result[field] = field === 'code' ? value.trim().toUpperCase() : value.trim();
      }
    }
    for (const field of ['city', 'state', 'country'] as const) {
      const value = data[field];
      if (value !== undefined) {
        if (typeof value !== 'string' || value.trim().length > 100) throw new BadRequestException(`Invalid ${field}`);
        result[field] = value.trim();
      }
    }
    if (data.pincodes !== undefined) {
      if (!Array.isArray(data.pincodes) || data.pincodes.length > 500 || data.pincodes.some((value) => typeof value !== 'string' || !/^\d{6}$/.test(value))) throw new BadRequestException('Pincodes must be six-digit strings');
      result.pincodes = [...new Set(data.pincodes)];
    }
    if (data.isActive !== undefined) {
      if (typeof data.isActive !== 'boolean') throw new BadRequestException('Invalid active status');
      result.isActive = data.isActive;
    }
    if (data.boundary !== undefined) {
      const boundary = data.boundary;
      const rings = boundary?.coordinates;
      if (boundary?.type !== 'Polygon' || !Array.isArray(rings) || !rings.length || rings.some((ring) => !Array.isArray(ring) || ring.length < 4 || ring.some((point) => !Array.isArray(point) || point.length !== 2 || !Number.isFinite(point[0]) || !Number.isFinite(point[1]) || Math.abs(point[0]) > 180 || Math.abs(point[1]) > 90) || ring[0][0] !== ring[ring.length - 1][0] || ring[0][1] !== ring[ring.length - 1][1])) throw new BadRequestException('Invalid polygon boundary');
      result.boundary = boundary;
    }
    return result;
  }

  async onModuleInit() {
    if (process.env.SKIP_STARTUP_SEEDING === 'true') return;
    const count = await this.divisionModel.countDocuments();
    if (count === 0) {
      this.logger.log('Seeding the single default Vijayawada service location...');
      await this.divisionModel.insertMany([
        {
          name: 'Vijayawada',
          code: 'VJA_C',
          city: 'Vijayawada',
          state: 'Andhra Pradesh',
          country: 'India',
          isDefault: true,
          pincodes: ['520001', '520002', '520007', '520008', '520010', '520011'],
          isActive: false, // Finance setup runs on authorized activation.
        },
      ]);
      this.logger.log('Seeded the default Vijayawada service location.');
    }
  }

  private async prepareActivation(id: string, actor: { userId: string; staffRole?: string } | undefined, session: ClientSession) {
    if (!actor || !this.finance) throw new ServiceUnavailableException('Finance setup is required before activation.');
    if (actor.staffRole === StaffRole.SUPER_ADMIN || actor.staffRole === StaffRole.ACCOUNTANT) {
      await this.finance.initializeLocationAccounts(id, actor, session);
    } else if (!(await this.finance.pickupCompletionAccountReadiness(id, 'CASH', session)).ready) {
      throw new ForbiddenException('Save the location as inactive and ask Finance to provision its accounts before activation.');
    }
  }

  async create(data: {
    name: string;
    code: string;
    pincodes?: string[];
    boundary?: any;
    isActive?: boolean;
  }, actor?: { userId: string; staffRole?: string }): Promise<DivisionDocument> {
    const validated = this.validateInput(data, true);
    if (!this.transactionRunner || !this.sequenceService) throw new ServiceUnavailableException('Service-area transactions are unavailable.');
    return this.transactionRunner.runInTransaction(async (session) => {
      if (!session) throw new ServiceUnavailableException('Service-area transactions are unavailable.');
      await this.sequenceService!.getNextSequence('service-area-coverage-lock', 0, session);
      const existing = await this.divisionModel.findOne({ code: validated.code }).session(session);
      if (existing) throw new ConflictException(`Division with code ${data.code} already exists`);
      const candidate = { ...validated, isActive: validated.isActive ?? true };
      await this.checkOverlap(candidate, session);
      const [created] = await this.divisionModel.create([candidate], { session, ordered: true });
      if (candidate.isActive) await this.prepareActivation(String(created._id), actor, session);
      return created;
    });
  }

  async findAll(onlyActive = false): Promise<DivisionDocument[]> {
    const query = onlyActive ? { isActive: true } : {};
    return this.divisionModel.find(query).sort({ name: 1 });
  }

  async findById(id: string): Promise<DivisionDocument> {
    const division = await this.divisionModel.findById(id);
    if (!division) {
      throw new NotFoundException(`Division with ID ${id} not found`);
    }
    return division;
  }

  async resolveOperationalDivisionId(divisionId: string, session?: ClientSession): Promise<string> {
    if (!isValidObjectId(divisionId)) return divisionId;
    let query = this.divisionModel.findById(divisionId).select('operationalOwnerDivisionId');
    if (session) query = query.session(session);
    const division = await query.lean().exec();
    if (!division?.operationalOwnerDivisionId) return divisionId;
    let ownerQuery = this.divisionModel.findById(String(division.operationalOwnerDivisionId)).select('isActive operationalOwnerDivisionId');
    if (session) ownerQuery = ownerQuery.session(session);
    const owner = await ownerQuery.lean().exec();
    if (!owner || owner.isActive !== true || owner.operationalOwnerDivisionId) throw new ServiceUnavailableException('The operational Service Location mapping is unavailable. Please ask an administrator to review it.');
    return String(division.operationalOwnerDivisionId);
  }

  async divisionIdsForOperationalOwner(divisionId: string): Promise<string[]> {
    const owner = await this.divisionModel.findById(divisionId).select('isActive operationalOwnerDivisionId').lean().exec();
    if (!owner || owner.isActive !== true || owner.operationalOwnerDivisionId) throw new ServiceUnavailableException('The operational Service Location is inactive or invalid.');
    const aliases = await this.divisionModel.find({ operationalOwnerDivisionId: divisionId }).select('_id').lean().exec();
    return [...new Set([divisionId, ...aliases.map((row) => String(row._id))])];
  }

  /** Maps an archived same-city legacy location for open operations without rewriting pickup history. */
  async mapLegacyOperationalOwner(
    sourceId: string,
    input: { canonicalDivisionId: string; reason: string },
    actor: { userId: string; staffRole?: string },
  ) {
    if (actor.staffRole !== StaffRole.SUPER_ADMIN) throw new ForbiddenException('Only a Super Admin can map legacy Service Location ownership.');
    if (!isValidObjectId(sourceId) || !isValidObjectId(input?.canonicalDivisionId)) throw new BadRequestException('Choose valid source and canonical Service Locations.');
    const reason = typeof input.reason === 'string' ? input.reason.trim() : '';
    if (!reason || reason.length > 500) throw new BadRequestException('A mapping reason of 1–500 characters is required.');
    const pickupModel = this.pickupModel;
    const auditModel = this.auditModel;
    const finance = this.finance;
    if (!this.transactionRunner || !this.sequenceService || !pickupModel || !auditModel || !finance) {
      throw new ServiceUnavailableException('Audited location mapping is unavailable.');
    }

    return this.transactionRunner.runInTransaction(async (session) => {
      await this.sequenceService!.getNextSequence('service-area-coverage-lock', 0, session);
      const source = await this.divisionModel.findById(sourceId).session(session);
      const canonical = await this.divisionModel.findById(input.canonicalDivisionId).session(session);
      if (!source || !canonical) throw new NotFoundException('Source or canonical Service Location was not found.');
      if (String(source._id) === String(canonical._id)) throw new BadRequestException('A Service Location cannot map to itself.');
      if (source.isActive) throw new ConflictException('Only an inactive legacy Service Location can be mapped.');
      if (!canonical.isActive) throw new ConflictException('The canonical Service Location must be active.');
      const canonicalCity = String(canonical.city || canonical.name).trim().toLocaleLowerCase();
      const legacyName = String(source.name || '').trim().toLocaleLowerCase();
      const legacyCity = String(source.city || '').trim().toLocaleLowerCase();
      const sameCity = legacyCity === canonicalCity || legacyName === canonicalCity || legacyName.startsWith(`${canonicalCity} `);
      if (!sameCity || (source.state && canonical.state && source.state.trim().toLocaleLowerCase() !== canonical.state.trim().toLocaleLowerCase())) {
        throw new ConflictException('The legacy location cannot be mapped across cities or states.');
      }
      if (source.operationalOwnerDivisionId) {
        if (String(source.operationalOwnerDivisionId) !== String(canonical._id)) throw new ConflictException('This legacy location is already mapped to a different operational owner.');
        const accounts = await finance.initializeLocationAccounts(String(canonical._id), actor, session);
        return { sourceDivisionId: String(source._id), canonicalDivisionId: String(canonical._id), mappedAt: source.operationalOwnerMappedAt, accountCount: accounts.length, idempotent: true };
      }

      const openStatuses = [PickupStatus.REQUESTED, PickupStatus.SCHEDULED, PickupStatus.ASSIGNED, PickupStatus.ON_THE_WAY, PickupStatus.ARRIVED, PickupStatus.VERIFIED, PickupStatus.IN_PROGRESS, PickupStatus.MEASURED, PickupStatus.SUMMARY_READY, PickupStatus.CUSTOMER_CONFIRMED, PickupStatus.PAYMENT_PENDING, PickupStatus.SETTLED, PickupStatus.OTP_VERIFIED, PickupStatus.INVOICED];
      const openPickupFilter: QueryFilter<Pickup> = { divisionId: String(source._id), status: { $in: openStatuses } };
      const openPickups = await pickupModel.find(openPickupFilter).select('_id pickupCode status').session(session).lean().exec();
      const openIds = openPickups.map((row) => String(row._id));
      let financialDependencies = 0;
      if (openIds.length) {
        const db = pickupModel.db;
        const openObjectIds = openIds.filter(isValidObjectId).map((id) => new Types.ObjectId(id));
        const pickupIdKeys = [...openIds, ...openObjectIds, ...openPickups.map((row) => row.pickupCode)];
        // MongoDB does not support parallel operations on one transaction session.
        const settlements = await db.collection('settlements')
          .find({ pickupId: { $in: pickupIdKeys } }, { session }).project({ _id: 1 }).toArray();
        const invoices = await db.collection('invoices').countDocuments({ pickupId: { $in: pickupIdKeys } }, { session });
        const receipts = await db.collection('operations_pickup_receipts').countDocuments({ pickupId: { $in: pickupIdKeys } }, { session });
        const directJournals = await db.collection('financial_journals').countDocuments({ sourceId: { $in: pickupIdKeys } }, { session });
        const settlementIds = settlements.map((row) => String(row._id));
        const settlementJournals = settlementIds.length
          ? await db.collection('financial_journals').countDocuments({ sourceType: 'PICKUP_SETTLEMENT', sourceId: { $in: settlementIds } }, { session })
          : 0;
        financialDependencies = settlements.length + invoices + receipts + directJournals + settlementJournals;
      }
      if (financialDependencies) throw new ConflictException('Open legacy pickups already have financial records. Finance review is required before mapping.');

      const mappedAt = new Date();
      const mapped = await this.divisionModel.updateOne(
        { _id: source._id, $or: [{ operationalOwnerDivisionId: null }, { operationalOwnerDivisionId: { $exists: false } }] },
        { $set: { operationalOwnerDivisionId: canonical._id, operationalOwnerMappedById: actor.userId, operationalOwnerMappedAt: mappedAt, operationalOwnerMappingReason: reason } },
        { session, runValidators: true },
      );
      if (mapped.matchedCount !== 1) throw new ConflictException('This legacy location was mapped by another request. Reload and verify its current owner.');
      await auditModel.create([{
        actorId: actor.userId,
        actorRole: actor.staffRole,
        action: 'SERVICE_LOCATION_OPERATIONAL_OWNER_MAPPED',
        resource: 'Division',
        resourceId: String(source._id),
        metadata: {
          sourceDivisionId: String(source._id), sourceCode: source.code,
          canonicalDivisionId: String(canonical._id), canonicalCode: canonical.code,
          reason, mappedOpenPickupCodes: openPickups.map((row) => row.pickupCode),
          originalPickupLocationReferencesPreserved: true, financialDependencies,
        },
      }], { session, ordered: true });
      const accounts = await finance.initializeLocationAccounts(String(canonical._id), actor, session);
      return { sourceDivisionId: String(source._id), canonicalDivisionId: String(canonical._id), mappedAt, accountCount: accounts.length, idempotent: false };
    });
  }

  async update(id: string, data: Partial<Division>, actor?: { userId: string; staffRole?: string }): Promise<DivisionDocument> {
    const validated = this.validateInput(data);
    if (!this.transactionRunner || !this.sequenceService) throw new ServiceUnavailableException('Service-area transactions are unavailable.');
    return this.transactionRunner.runInTransaction(async (session) => {
      if (!session) throw new ServiceUnavailableException('Service-area transactions are unavailable.');
      await this.sequenceService!.getNextSequence('service-area-coverage-lock', 0, session);
      const current = await this.divisionModel.findById(id).session(session);
      if (!current) throw new NotFoundException(`Division with ID ${id} not found`);
      if (current.operationalOwnerDivisionId && validated.isActive === true) throw new ConflictException('A mapped archived Service Location cannot be reactivated.');
      await this.checkOverlap({ isActive: validated.isActive ?? current.isActive, pincodes: validated.pincodes ?? current.pincodes, boundary: validated.boundary ?? current.boundary }, session, id);
      if (!current.isActive && validated.isActive) await this.prepareActivation(id, actor, session);
      const division = await this.divisionModel.findByIdAndUpdate(id, validated, { returnDocument: 'after', runValidators: true, session });
      if (!division) throw new NotFoundException(`Division with ID ${id} not found`);
      return division;
    });
  }

  async delete(id: string): Promise<{ success: boolean }> {
    const res = await this.divisionModel.findByIdAndDelete(id);
    if (!res) {
      throw new NotFoundException(`Division with ID ${id} not found`);
    }
    return { success: true };
  }

  /**
   * Resolves an address to a division:
   * 1. By GeoJSON polygon first ($geoIntersects) if coordinates exist.
   * 2. By pincode second.
   */
  async findDivisionForAddress(address: {
    pincode?: string;
    location?: { coordinates: number[] };
  }): Promise<DivisionDocument | null> {
    // 1. Polygon match
    if (address.location?.coordinates && address.location.coordinates.length === 2) {
      const [lng, lat] = address.location.coordinates;
      if (lng && lat) {
        const polygonMatch = await this.divisionModel.findOne({
          isActive: true,
          boundary: {
            $geoIntersects: {
              $geometry: {
                type: 'Point',
                coordinates: [lng, lat],
              },
            },
          },
        });
        if (polygonMatch) return polygonMatch;
      }
    }

    // 2. Pincode match
    if (address.pincode) {
      const pincodeMatch = await this.divisionModel.findOne({
        isActive: true,
        pincodes: address.pincode.trim(),
      });
      if (pincodeMatch) return pincodeMatch;
    }

    return null;
  }
}
