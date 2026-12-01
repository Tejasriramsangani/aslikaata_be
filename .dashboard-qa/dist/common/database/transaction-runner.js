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
var TransactionRunner_1;
import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
let TransactionRunner = TransactionRunner_1 = class TransactionRunner {
    connection;
    logger = new Logger(TransactionRunner_1.name);
    constructor(connection) {
        this.connection = connection;
    }
    async checkTransactionSupport() {
        try {
            const topology = this.connection.client?.topology;
            const topologyType = topology?.description?.type ?? 'Unknown';
            const isSupported = topologyType === 'ReplicaSetWithPrimary' ||
                topologyType === 'ReplicaSetNoPrimary' ||
                topologyType === 'Sharded';
            if (!isSupported) {
                this.logger.warn(`MongoDB topology is "${topologyType}"; critical transactions are unavailable.`);
            }
            return isSupported;
        }
        catch {
            return false;
        }
    }
    async runInTransaction(work) {
        const canUseTransaction = await this.checkTransactionSupport();
        if (!canUseTransaction) {
            throw new ServiceUnavailableException('This operation requires a transaction-capable database. Please try again later.');
        }
        let session;
        try {
            session = await this.connection.startSession();
        }
        catch {
            throw new ServiceUnavailableException('Unable to start a database transaction. Please try again later.');
        }
        try {
            let result;
            await session.withTransaction(async () => {
                result = await work(session);
            });
            return result;
        }
        catch (error) {
            this.logger.error('Transaction failed and aborted:', error);
            throw error;
        }
        finally {
            await session.endSession();
        }
    }
};
TransactionRunner = TransactionRunner_1 = __decorate([
    Injectable(),
    __param(0, InjectConnection()),
    __metadata("design:paramtypes", [Function])
], TransactionRunner);
export { TransactionRunner };
//# sourceMappingURL=transaction-runner.js.map