var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __metadata = (this && this.__metadata) || function (k, v) {
    if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
};
var __param = (this && this.__param) || function (paramIndex, decorator) {
    return function (target, key) { decorator(target, key, paramIndex); }
};
var DivisionService_1;
import { Injectable, NotFoundException, ConflictException, BadRequestException, ServiceUnavailableException, Logger, Optional } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { Division } from '../schemas/division.schema.js';
import { TransactionRunner } from '../../../common/database/transaction-runner.js';
import { SequenceService } from '../../../common/database/sequence.service.js';
let DivisionService = DivisionService_1 = class DivisionService {
    divisionModel;
    transactionRunner;
    sequenceService;
    logger = new Logger(DivisionService_1.name);
    constructor(divisionModel, transactionRunner, sequenceService) {
        this.divisionModel = divisionModel;
        this.transactionRunner = transactionRunner;
        this.sequenceService = sequenceService;
    }
    async checkOverlap(candidate, session, excludeId) {
        if (candidate.isActive === false)
            return;
        const choices = [];
        if (candidate.pincodes?.length)
            choices.push({ pincodes: { $in: candidate.pincodes } });
        if (candidate.boundary)
            choices.push({ boundary: { $geoIntersects: { $geometry: candidate.boundary } } });
        if (!choices.length)
            return;
        const query = { isActive: true, $or: choices };
        if (excludeId)
            query._id = { $ne: excludeId };
        const overlap = await this.divisionModel.findOne(query).session(session);
        if (overlap)
            throw new ConflictException('Coverage overlaps another active service area.');
    }
    validateInput(data, creating = false) {
        if (!data || typeof data !== 'object' || Array.isArray(data))
            throw new BadRequestException('Invalid service area');
        if (Object.keys(data).some((key) => !['name', 'code', 'pincodes', 'boundary', 'isActive'].includes(key)))
            throw new BadRequestException('Unknown service area field');
        const result = {};
        for (const field of ['name', 'code']) {
            const value = data[field];
            if (creating || value !== undefined) {
                if (typeof value !== 'string' || !value.trim() || value.trim().length > 100)
                    throw new BadRequestException(`Invalid ${field}`);
                result[field] = field === 'code' ? value.trim().toUpperCase() : value.trim();
            }
        }
        if (data.pincodes !== undefined) {
            if (!Array.isArray(data.pincodes) || data.pincodes.length > 500 || data.pincodes.some((value) => typeof value !== 'string' || !/^\d{6}$/.test(value)))
                throw new BadRequestException('Pincodes must be six-digit strings');
            result.pincodes = [...new Set(data.pincodes)];
        }
        if (data.isActive !== undefined) {
            if (typeof data.isActive !== 'boolean')
                throw new BadRequestException('Invalid active status');
            result.isActive = data.isActive;
        }
        if (data.boundary !== undefined) {
            const boundary = data.boundary;
            const rings = boundary?.coordinates;
            if (boundary?.type !== 'Polygon' || !Array.isArray(rings) || !rings.length || rings.some((ring) => !Array.isArray(ring) || ring.length < 4 || ring.some((point) => !Array.isArray(point) || point.length !== 2 || !Number.isFinite(point[0]) || !Number.isFinite(point[1]) || Math.abs(point[0]) > 180 || Math.abs(point[1]) > 90) || ring[0][0] !== ring[ring.length - 1][0] || ring[0][1] !== ring[ring.length - 1][1]))
                throw new BadRequestException('Invalid polygon boundary');
            result.boundary = boundary;
        }
        return result;
    }
    async onModuleInit() {
        const count = await this.divisionModel.countDocuments();
        if (count === 0) {
            this.logger.log('Seeding initial operations divisions into MongoDB...');
            await this.divisionModel.insertMany([
                {
                    name: 'Vijayawada Central Yard (MG Road, Benz Circle)',
                    code: 'VJA_C',
                    pincodes: ['520001', '520002', '520010'],
                    isActive: true,
                },
                {
                    name: 'Vijayawada East (Madhura Nagar, Currency Nagar)',
                    code: 'VJA_E',
                    pincodes: ['520007', '520008', '520011'],
                    isActive: true,
                },
                {
                    name: 'Guntur Processing Yard (Autonagar)',
                    code: 'GNT_01',
                    pincodes: ['522001', '522004', '522006'],
                    isActive: true,
                },
            ]);
            this.logger.log('Seeded 3 operational divisions successfully.');
        }
    }
    async create(data) {
        const validated = this.validateInput(data, true);
        if (!this.transactionRunner || !this.sequenceService)
            throw new ServiceUnavailableException('Service-area transactions are unavailable.');
        return this.transactionRunner.runInTransaction(async (session) => {
            if (!session)
                throw new ServiceUnavailableException('Service-area transactions are unavailable.');
            await this.sequenceService.getNextSequence('service-area-coverage-lock', 0, session);
            const existing = await this.divisionModel.findOne({ code: validated.code }).session(session);
            if (existing)
                throw new ConflictException(`Division with code ${data.code} already exists`);
            const candidate = { ...validated, isActive: validated.isActive ?? true };
            await this.checkOverlap(candidate, session);
            const [created] = await this.divisionModel.create([candidate], { session });
            return created;
        });
    }
    async findAll(onlyActive = false) {
        const query = onlyActive ? { isActive: true } : {};
        return this.divisionModel.find(query).sort({ name: 1 });
    }
    async findById(id) {
        const division = await this.divisionModel.findById(id);
        if (!division) {
            throw new NotFoundException(`Division with ID ${id} not found`);
        }
        return division;
    }
    async update(id, data) {
        const validated = this.validateInput(data);
        if (!this.transactionRunner || !this.sequenceService)
            throw new ServiceUnavailableException('Service-area transactions are unavailable.');
        return this.transactionRunner.runInTransaction(async (session) => {
            if (!session)
                throw new ServiceUnavailableException('Service-area transactions are unavailable.');
            await this.sequenceService.getNextSequence('service-area-coverage-lock', 0, session);
            const current = await this.divisionModel.findById(id).session(session);
            if (!current)
                throw new NotFoundException(`Division with ID ${id} not found`);
            await this.checkOverlap({ isActive: validated.isActive ?? current.isActive, pincodes: validated.pincodes ?? current.pincodes, boundary: validated.boundary ?? current.boundary }, session, id);
            const division = await this.divisionModel.findByIdAndUpdate(id, validated, { returnDocument: 'after', runValidators: true, session });
            if (!division)
                throw new NotFoundException(`Division with ID ${id} not found`);
            return division;
        });
    }
    async delete(id) {
        const res = await this.divisionModel.findByIdAndDelete(id);
        if (!res) {
            throw new NotFoundException(`Division with ID ${id} not found`);
        }
        return { success: true };
    }
    async findDivisionForAddress(address) {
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
                if (polygonMatch)
                    return polygonMatch;
            }
        }
        if (address.pincode) {
            const pincodeMatch = await this.divisionModel.findOne({
                isActive: true,
                pincodes: address.pincode.trim(),
            });
            if (pincodeMatch)
                return pincodeMatch;
        }
        return null;
    }
};
DivisionService = DivisionService_1 = __decorate([
    Injectable(),
    __param(0, InjectModel(Division.name)),
    __param(1, Optional()),
    __param(2, Optional()),
    __metadata("design:paramtypes", [Model,
        TransactionRunner,
        SequenceService])
], DivisionService);
export { DivisionService };
//# sourceMappingURL=division.service.js.map