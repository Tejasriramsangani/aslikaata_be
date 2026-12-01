import { createHash, timingSafeEqual } from 'node:crypto';
import path from 'node:path';
import type { Connection } from 'mongoose';

export interface IntegrationManifest {
  runId: string; nonce: string; expiresAt: string;
  uri: string; database: string; replicaSet: string; mongoPort: number; apiPort: number;
  dbPath: string;
  identities: { customer: string; admin: string; employeeUser: string; employee: string; otherCustomer: string; otherEmployeeUser: string };
}
const loopback = (host: string) => host === '127.0.0.1' || host === '::1';
export function assertInvocation(env: NodeJS.ProcessEnv, manifest: IntegrationManifest) {
  if (env.NODE_ENV !== 'test' || env.INTEGRATION_LIFECYCLE_TESTS !== 'explicit-local-run') throw new Error('Explicit local integration invocation required');
  for (const name of ['CI','VERCEL','AWS_EXECUTION_ENV','AWS_LAMBDA_FUNCTION_NAME','NETLIFY','RENDER','KUBERNETES_SERVICE_HOST']) if (env[name]) throw new Error(`Hosted execution forbidden: ${name}`);
  for (const name of ['APP_ENV','ENVIRONMENT','DEPLOYMENT_ENV','VERCEL_ENV']) if (env[name] && !['test','local'].includes(env[name]!)) throw new Error(`Unsafe environment: ${name}`);
  for (const [key,value] of Object.entries(env)) if (value && /^(FB_|FIREBASE_|GOOGLE_APPLICATION_CREDENTIALS$|FAST2SMS.*(KEY|TOKEN)|AWS_(ACCESS_KEY_ID|SECRET_ACCESS_KEY)|STRIPE_|RAZORPAY_|PAYPAL_)/i.test(key)) throw new Error(`Real external credentials forbidden: ${key}`);
  const u = new URL(manifest.uri);
  if(env.MONGODB_URI && env.MONGODB_URI!==manifest.uri)throw new Error('Inherited database configuration conflicts with manifest');
  if(env.SMS_PROVIDER && env.SMS_PROVIDER!=='mock')throw new Error('Real messaging provider forbidden');
  if (u.protocol !== 'mongodb:' || u.hostname !== '127.0.0.1' || Number(u.port) !== manifest.mongoPort || u.username || u.password || u.hash) throw new Error('Only explicit loopback MongoDB permitted');
  if (!/^pickup_[a-z0-9_]+_e2e$/.test(manifest.database) || u.pathname !== '/' + manifest.database || u.searchParams.get('replicaSet') !== manifest.replicaSet || [...u.searchParams.keys()].some(k => k !== 'replicaSet')) throw new Error('Database/replica identity mismatch');
  if (!Number.isInteger(manifest.mongoPort) || manifest.mongoPort < 1024 || !Number.isInteger(manifest.apiPort) || manifest.apiPort < 1024 || manifest.mongoPort === manifest.apiPort) throw new Error('Dedicated ports required');
  if (!/^[a-f0-9]{64}$/.test(manifest.nonce) || !/^[a-f0-9]{32}$/.test(manifest.runId) || !Number.isFinite(Date.parse(manifest.expiresAt)) || Date.parse(manifest.expiresAt) <= Date.now() || Date.parse(manifest.expiresAt) > Date.now()+24*3600000) throw new Error('Invalid/expired integration ownership');
  if (!/^[A-Z]:[\\/]/i.test(manifest.dbPath)) throw new Error('Absolute dedicated dbPath required');
  if (Object.values(manifest.identities).some(v=>! /^[a-f0-9]{24}$/.test(v)) || new Set(Object.values(manifest.identities)).size !== 6) throw new Error('Distinct fixture identities required');
}
export const ownershipHash = (m: IntegrationManifest) => createHash('sha256').update(JSON.stringify({runId:m.runId,nonce:m.nonce,database:m.database,replicaSet:m.replicaSet,identities:m.identities,expiresAt:m.expiresAt,dbPath:m.dbPath})).digest('hex');

export class IsolationAttestation {
  private ready = false;
  private topologyVersion = 0;
  onFailure?: (error: Error) => void;
  constructor(readonly connection: Connection, readonly manifest: IntegrationManifest) {
    const revoke=(reason:string)=>{this.ready=false;this.topologyVersion++;this.onFailure?.(new Error(reason));};
    connection.on('disconnected',()=>revoke('Integration database disconnected'));
    connection.on('close',()=>revoke('Integration database closed'));
    connection.on('error',(error)=>revoke(`Integration database error: ${error.message}`));
    connection.getClient().on('topologyDescriptionChanged',(event)=>revoke(`Integration topology changed: ${event?.previousDescription?.type} -> ${event?.newDescription?.type}; servers=${[...(event?.newDescription?.servers||[])].map(([address,server]:any)=>`${address}:${server.type}:${server.error?.message||'healthy'}`).join(',')}`));
  }
  get isReady(){ return this.ready && this.connection.readyState===1 && Date.parse(this.manifest.expiresAt)>Date.now(); }
  async verify(proveTransaction = false) {
    const version=this.topologyVersion;
    try { await this.verifyConnection(proveTransaction);if(version!==this.topologyVersion)throw new Error('Topology changed during attestation'); }
    catch(error){this.ready=false;this.onFailure?.(error instanceof Error?error:new Error(String(error)));throw error;}
  }
  private async verifyConnection(proveTransaction: boolean) {
    this.ready=false;
    const c=this.connection,m=this.manifest;
    if(c.readyState!==1 || !c.db || c.name!==m.database) throw new Error('Application database is disconnected or incorrect');
    const options=c.getClient().options;
    if(options.replicaSet!==m.replicaSet || options.hosts.some(h=>!loopback(h.host||'')||h.port!==m.mongoPort)) throw new Error('Application connection options changed');
    const hello=await c.db.admin().command({hello:1});
    const members=[...(hello.hosts||[]),...(hello.passives||[]),...(hello.arbiters||[]),hello.primary].filter(Boolean);
    if(hello.setName!==m.replicaSet || !hello.isWritablePrimary || !members.length || members.some((s:string)=>s!==`127.0.0.1:${m.mongoPort}`)) throw new Error('Untrusted MongoDB topology');
    const startup=await c.db.admin().command({getCmdLineOpts:1});
    const configuredDbPath = startup.parsed?.storage?.dbPath;
    const actualDbPath = typeof configuredDbPath === 'string' ? path.resolve(configuredDbPath) : '';
    const expectedDbPath = path.resolve(m.dbPath);
    const normalize=(p:string)=>path.normalize(p).replaceAll('\\','/').replace(/\/$/,'').toLowerCase();
    if(normalize(actualDbPath)!==normalize(expectedDbPath) || startup.parsed?.net?.bindIp!=='127.0.0.1') throw new Error('MongoDB process is not the dedicated loopback runtime');
    const marker=await c.db.collection('integration_test_ownership').findOne({_id:m.runId as never});
    const expected=ownershipHash(m), actual=String(marker?.ownershipHash||'');
    if(!marker || marker.database!==m.database || actual.length!==expected.length || !timingSafeEqual(Buffer.from(actual),Buffer.from(expected))) throw new Error('Missing/forged database ownership marker');
    const {ObjectId}=await import('mongodb');
    for(const [key,role] of [['customer','CUSTOMER'],['admin','ADMIN'],['employeeUser','EMPLOYEE'],['otherCustomer','CUSTOMER'],['otherEmployeeUser','EMPLOYEE']] as const){
      const user=await c.db.collection('users').findOne({_id:new ObjectId(m.identities[key])});
      if(!user || user.status!=='ACTIVE' || !user.roles?.includes(role) || !/^900001\d{4}$/.test(user.mobile)) throw new Error(`Invalid fixture identity: ${key}`);
    }
    const employee=await c.db.collection('employeeprofiles').findOne({_id:new ObjectId(m.identities.employee),userId:new ObjectId(m.identities.employeeUser)});
    const admin=await c.db.collection('admincredentials').findOne({userId:new ObjectId(m.identities.admin),role:'SUPER_ADMIN'});
    if(!employee || employee.employeeCode!=='TEST-EMP-1' || !admin || admin.email!=='isolated-admin@example.test') throw new Error('Fixture identity relationship mismatch');
    if(proveTransaction){const session=await c.startSession();try{await session.withTransaction(async()=>{await c.db!.collection('integration_test_transactions').insertOne({runId:m.runId,createdAt:new Date()},{session});});}finally{await session.endSession();}if(!await c.db.collection('integration_test_transactions').findOne({runId:m.runId}))throw new Error('Transaction proof missing');}
    this.ready=true;
  }
}
