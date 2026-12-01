import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import type { Connection, ClientSession } from 'mongoose';

/**
 * TransactionRunner wraps business-critical multi-document operations in a
 * MongoDB ACID transaction when the deployment supports it (replica set /
 * mongos / Atlas). Critical operations fail closed when transactions are unavailable.
 *
 * Unsupported or unrecognized topologies are rejected rather than falling
 * back to nontransactional writes.
 */
@Injectable()
export class TransactionRunner {
  private readonly logger = new Logger(TransactionRunner.name);

  constructor(@InjectConnection() private readonly connection: Connection) {}

  /**
   * Returns true if the connected MongoDB deployment can run multi-document
   * transactions (i.e. is a replica set member or mongos).
   */
  private async checkTransactionSupport(): Promise<boolean> {
    try {
      // The driver exposes the topology type on the underlying client.
      const topology = (this.connection as any).client?.topology;
      const topologyType: string = topology?.description?.type ?? 'Unknown';

      // Replica-set topologies: 'ReplicaSetWithPrimary', 'ReplicaSetNoPrimary'
      // Sharded topology: 'Sharded'
      // Standalone: 'Single' or 'Unknown'
      const isSupported =
        topologyType === 'ReplicaSetWithPrimary' ||
        topologyType === 'ReplicaSetNoPrimary' ||
        topologyType === 'Sharded';

      if (!isSupported) {
        this.logger.warn(
          `MongoDB topology is "${topologyType}"; critical transactions are unavailable.`,
        );
      }

      return isSupported;
    } catch {
      // Cannot determine topology — assume no support to stay safe.
      return false;
    }
  }

  /**
   * Executes an async callback inside a MongoDB transaction session. The
   * callback is invoked only after transaction support and session creation
   * succeed, so a real session is always available to share across writes.
   */
  async runInTransaction<T>(
    work: (session: ClientSession) => Promise<T>,
  ): Promise<T> {
    const canUseTransaction = await this.checkTransactionSupport();

    if (!canUseTransaction) {
      throw new ServiceUnavailableException('This operation requires a transaction-capable database. Please try again later.');
    }

    let session: ClientSession;
    try {
      session = await this.connection.startSession();
    } catch {
      throw new ServiceUnavailableException('Unable to start a database transaction. Please try again later.');
    }
    try {
      let result: T;
      await session.withTransaction(async () => {
        result = await work(session);
      });
      return result!;
    } catch (error: any) {
      this.logger.error('Transaction failed and aborted:', error);
      throw error;
    } finally {
      await session.endSession();
    }
  }
}
