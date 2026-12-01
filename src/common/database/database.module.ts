import { Global, Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TransactionRunner } from './transaction-runner.js';
import { Counter, CounterSchema } from './counter.schema.js';
import { SequenceService } from './sequence.service.js';

@Global()
@Module({
  imports: [
    MongooseModule.forRootAsync({
      imports: [ConfigModule],
      useFactory: async (configService: ConfigService) => {
        const skipStartupSeeding = process.env.SKIP_STARTUP_SEEDING === 'true';
        return {
          uri: configService.getOrThrow<string>('MONGODB_URI'),
          // Staging verification can start the API without Mongoose creating collections/indexes.
          // Normal development/production behavior is unchanged unless explicitly opted out.
          autoIndex: !skipStartupSeeding,
          autoCreate: !skipStartupSeeding,
        };
      },
      inject: [ConfigService],
    }),
    MongooseModule.forFeature([{ name: Counter.name, schema: CounterSchema }]),
  ],
  providers: [TransactionRunner, SequenceService],
  exports: [TransactionRunner, SequenceService, MongooseModule],
})
export class DatabaseModule {}
