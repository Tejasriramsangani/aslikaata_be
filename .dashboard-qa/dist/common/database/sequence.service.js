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
import { randomInt } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { Counter } from './counter.schema.js';
const CODE_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
let SequenceService = class SequenceService {
    counterModel;
    constructor(counterModel) {
        this.counterModel = counterModel;
    }
    async getNextSequence(sequenceName, initialOffset = 10000, session) {
        const counter = await this.counterModel.findByIdAndUpdate(sequenceName, { $inc: { seq: 1 } }, { returnDocument: 'after', upsert: true, setDefaultsOnInsert: true, ...(session ? { session } : {}) });
        return counter.seq + initialOffset;
    }
    async generateUniqueCode(prefix, length, isTaken) {
        for (let attempt = 0; attempt < 10; attempt++) {
            let body = '';
            for (let i = 0; i < length; i++)
                body += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
            const code = `${prefix}-${body}`;
            if (!isTaken || !(await isTaken(code)))
                return code;
        }
        throw new Error(`Could not generate a unique ${prefix} code`);
    }
    async generatePickupCode(isTaken) {
        return this.generateUniqueCode('AK', 8, isTaken);
    }
    async generateInvoiceNumber(session) {
        const nextVal = await this.getNextSequence('invoiceNumber', 10000, session);
        return `INV-${nextVal}`;
    }
    async generateEmployeeCode(isTaken) {
        return this.generateUniqueCode('EMP', 6, isTaken);
    }
};
SequenceService = __decorate([
    Injectable(),
    __param(0, InjectModel(Counter.name)),
    __metadata("design:paramtypes", [Model])
], SequenceService);
export { SequenceService };
//# sourceMappingURL=sequence.service.js.map