import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { getConnectionToken } from '@nestjs/mongoose';
import type { Connection } from 'mongoose';
import mongoose from 'mongoose';
import { ApplicationCoreModule } from '../../src/application-core.module.js';
import { validateEnv } from '../../src/common/config/validate-env.js';
import { DispatchPermission } from '../../src/common/security/dispatch-permission.js';
import { SMS_SERVICE } from '../../src/modules/identity/sms/sms.interface.js';
import { PushService } from '../../src/modules/notifications/push.service.js';
import { WhatsappNotificationsService } from '../../src/modules/notifications/whatsapp-notifications.service.js';
import { IsolationAttestation, type IntegrationManifest } from './isolation-attestation.js';
import { TestDispatchPermission } from './test-dispatch-permission.js';

export async function createLifecycleTestModule(manifest: IntegrationManifest) {
  const deliveries: {channel:string;purpose?:string}[]=[];
  const compiled=await Test.createTestingModule({ imports:[
    ConfigModule.forRoot({isGlobal:true,ignoreEnvFile:true,validate:validateEnv}), ApplicationCoreModule,
  ]})
    .overrideProvider(getConnectionToken()).useFactory({factory:async()=>mongoose.createConnection(manifest.uri,{autoIndex:false,autoCreate:false}).asPromise()})
    .overrideProvider(SMS_SERVICE).useValue({sendOtp:async(_mobile:string,_code:string,purpose:string)=>{deliveries.push({channel:'sms',purpose});return true;},sendText:async()=>{deliveries.push({channel:'sms'});return true;}})
    .overrideProvider(PushService).useValue({sendToUser:async()=>{deliveries.push({channel:'push'});},registerToken:async()=>undefined,unregisterToken:async()=>undefined})
    .overrideProvider(WhatsappNotificationsService).useValue({handleDomainEvent:async()=>{deliveries.push({channel:'whatsapp'});},processPending:async()=>undefined,deliver:async()=>undefined,recordDelivery:async()=>undefined})
    .overrideProvider(DispatchPermission).useFactory({factory:(connection:Connection)=>new TestDispatchPermission(new IsolationAttestation(connection,manifest)),inject:[getConnectionToken()]})
    .compile();
  const connection=compiled.get<Connection>(getConnectionToken());
  // Use the same object injected into the dispatch permission. No second database can authorize it.
  const permission=compiled.get(DispatchPermission) as TestDispatchPermission;
  return {compiled,connection,permission,deliveries};
}
