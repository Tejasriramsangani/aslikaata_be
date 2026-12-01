import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { validateEnv } from './common/config/validate-env.js';
import { ApplicationCoreModule } from './application-core.module.js';

@Module({ imports: [ConfigModule.forRoot({ isGlobal: true, envFilePath: '.env', validate: validateEnv }), ApplicationCoreModule] })
export class AppModule {}
