import { describe,it,expect,vi,afterEach } from 'vitest';
import { EventEmitter } from 'node:events';
import { randomBytes } from 'node:crypto';
import { assertInvocation, IsolationAttestation, ownershipHash, type IntegrationManifest } from './isolation-attestation.js';
import { TestDispatchPermission } from './test-dispatch-permission.js';
import { ProductionDispatchPermission } from '../../src/common/security/dispatch-permission.js';
import { restrictNetwork } from './network-isolation.js';
import net from 'node:net';
import path from 'node:path';
const id=(n:number)=>n.toString(16).padStart(24,'0');
const manifest=():IntegrationManifest=>({runId:randomBytes(16).toString('hex'),nonce:randomBytes(32).toString('hex'),expiresAt:new Date(Date.now()+3600000).toISOString(),uri:'mongodb://127.0.0.1:27191/pickup_remaining_20261121_e2e?replicaSet=pickupE2E',database:'pickup_remaining_20261121_e2e',replicaSet:'pickupE2E',mongoPort:27191,apiPort:4107,dbPath:'D:/AsliKaata-Pickup-E2E/data',identities:{customer:id(1),admin:id(2),employeeUser:id(3),employee:id(4),otherCustomer:id(10),otherEmployeeUser:id(11)}});
function harness(m=manifest()){
  const client=Object.assign(new EventEmitter(),{options:{replicaSet:m.replicaSet,hosts:[{host:'127.0.0.1',port:m.mongoPort}]}});
  const marker={_id:m.runId,database:m.database,ownershipHash:ownershipHash(m)};
  let forged=false,remote=false,wrongReplica=false,otherUser=false,relativeDbPath=false;
  const collections:any={};
  const connection:any=Object.assign(new EventEmitter(),{readyState:1,name:m.database,getClient:()=>client,db:{
    admin:()=>({command:async(cmd:any)=>cmd.hello?{setName:wrongReplica?'foreign':m.replicaSet,isWritablePrimary:true,hosts:remote?['example.invalid:27017']:[`127.0.0.1:${m.mongoPort}`],primary:`127.0.0.1:${m.mongoPort}`}:{parsed:{storage:{dbPath:relativeDbPath?path.relative(process.cwd(),m.dbPath):m.dbPath},net:{bindIp:'127.0.0.1'}}}}),
    collection:(name:string)=>collections[name]||{findOne:async(query:any)=>{
      if(name==='integration_test_ownership')return forged?{...marker,ownershipHash:'f'.repeat(64)}:marker;
      if(name==='users'){const key=Object.entries(m.identities).find(([,v])=>String(query._id)===v)?.[0];return otherUser?null:{status:'ACTIVE',mobile:'9000010001',roles:[key==='admin'?'ADMIN':key?.includes('Employee')||key==='employeeUser'?'EMPLOYEE':'CUSTOMER']};}
      if(name==='employeeprofiles')return{employeeCode:'TEST-EMP-1'};
      if(name==='admincredentials')return{email:'isolated-admin@example.test'};
      if(name==='pickups')return{customerId:m.identities.customer};
    }},
  }});
  return{connection,client,m,collections,attestation:new IsolationAttestation(connection,m),forge:()=>{forged=true},remote:()=>{remote=true},wrongReplica:()=>{wrongReplica=true},otherUser:()=>{otherUser=true},relativeDbPath:()=>{relativeDbPath=true}};
}
describe('Integration isolation preflight',()=>{
  const env={NODE_ENV:'test',INTEGRATION_LIFECYCLE_TESTS:'explicit-local-run'};
  it('accepts only explicit local invocation',()=>expect(()=>assertInvocation(env,manifest())).not.toThrow());
  it.each([{NODE_ENV:'production'},{APP_ENV:'staging'},{VERCEL:'1'},{AWS_EXECUTION_ENV:'lambda'},{SMS_PROVIDER:'fast2sms'},{FB_PRIVATE_KEY:'secret'},{FAST2SMS_API_KEY:'secret'},{INTEGRATION_LIFECYCLE_TESTS:''},{MONGODB_URI:'mongodb://remote.invalid/business'}])('rejects unsafe environment %j',extra=>expect(()=>assertInvocation({...env,...extra},manifest())).toThrow());
  it.each(['mongodb+srv://example.invalid/db','mongodb://example.invalid:27191/pickup_test_e2e?replicaSet=pickupE2E','mongodb://127.0.0.1:27191/business?replicaSet=pickupE2E','mongodb://127.0.0.1:27191/pickup_remaining_20261121_e2e?replicaSet=foreign','mongodb://127.0.0.1:27191/pickup_remaining_20261121_e2e?replicaSet=pickupE2E&directConnection=true'])('rejects unsafe URI %s',uri=>expect(()=>assertInvocation(env,{...manifest(),uri})).toThrow());
  it('rejects expired ownership and duplicated identity IDs',()=>{const m=manifest();expect(()=>assertInvocation(env,{...m,expiresAt:'2020-01-01'})).toThrow();expect(()=>assertInvocation(env,{...m,identities:{...m.identities,admin:m.identities.customer}})).toThrow();});
  it('rejects malformed expiry rather than accepting NaN comparisons',()=>expect(()=>assertInvocation(env,{...manifest(),expiresAt:'invalid'})).toThrow());
});
describe('Actual application connection attestation',()=>{
  it('grants assignment only after connection checks',async()=>{const h=harness(),p=new TestDispatchPermission(h.attestation);expect(p.capabilities().assignment).toBe(false);await h.attestation.verify();expect(p.capabilities()).toEqual({assignment:true,unassignment:false,reassignment:false});await expect(p.assertAllowed('assignment',{pickupId:id(20),adminUserId:h.m.identities.admin,employeeProfileId:h.m.identities.employee})).resolves.toBeUndefined();});
  it('resolves a relative MongoDB dbPath against the backend working directory',async()=>{const m=manifest();m.dbPath=path.resolve('.pricing-qa/data');const h=harness(m);h.relativeDbPath();await expect(h.attestation.verify()).resolves.toBeUndefined();expect(h.attestation.isReady).toBe(true);});
  it.each(['database','disconnected','replica','remote','forged','missing','identity'] as const)('rejects %s',async condition=>{const h=harness();if(condition==='database')h.connection.name='business';if(condition==='disconnected')h.connection.readyState=0;if(condition==='replica')h.wrongReplica();if(condition==='remote')h.remote();if(condition==='forged')h.forge();if(condition==='missing')h.collections.integration_test_ownership={findOne:async()=>null};if(condition==='identity')h.otherUser();await expect(h.attestation.verify()).rejects.toThrow();expect(h.attestation.isReady).toBe(false);});
  it.each(['disconnected','close','error','topologyDescriptionChanged'])('revokes on %s',async event=>{const h=harness();await h.attestation.verify();(event==='topologyDescriptionChanged'?h.client:h.connection).emit(event,new Error('test'));expect(h.attestation.isReady).toBe(false);});
  it('refuses readiness when transaction proof fails',async()=>{const h=harness();h.connection.startSession=async()=>({withTransaction:async()=>{throw new Error('transaction failed');},endSession:vi.fn()});await expect(h.attestation.verify(true)).rejects.toThrow('transaction failed');expect(h.attestation.isReady).toBe(false);});
  it('notifies the bootstrap to stop on failed re-attestation',async()=>{const h=harness();await h.attestation.verify();const fail=vi.fn();h.attestation.onFailure=fail;h.forge();await expect(h.attestation.verify()).rejects.toThrow();expect(fail).toHaveBeenCalledOnce();expect(h.attestation.isReady).toBe(false);});
  it('rejects another admin/employee/customer and unsupported actions',async()=>{const h=harness(),p=new TestDispatchPermission(h.attestation);await h.attestation.verify();await expect(p.assertAllowed('assignment',{pickupId:id(20),adminUserId:id(999),employeeProfileId:h.m.identities.employee})).rejects.toThrow();await expect(p.assertAllowed('assignment',{pickupId:id(20),adminUserId:h.m.identities.admin,employeeProfileId:id(999)})).rejects.toThrow();h.collections.pickups={findOne:async()=>({customerId:id(999)})};await expect(p.assertAllowed('assignment',{pickupId:id(20),adminUserId:h.m.identities.admin,employeeProfileId:h.m.identities.employee})).rejects.toThrow();await expect(p.assertAllowed('reassignment',{pickupId:id(20),adminUserId:h.m.identities.admin})).rejects.toThrow();});
});
describe('Production permission is unchanged',()=>{
  afterEach(()=>vi.unstubAllEnvs());
  it('does not grant permission from integration markers',()=>{vi.stubEnv('ENABLE_VERIFIED_DISPATCH_ASSIGNMENT','false');vi.stubEnv('INTEGRATION_LIFECYCLE_TESTS','explicit-local-run');const p=new ProductionDispatchPermission();expect(p.capabilities().assignment).toBe(false);expect(()=>p.assertAllowed('assignment',{pickupId:id(20),adminUserId:id(2)})).toThrow('Assignment is disabled');});
  it('continues to respect existing production flags',()=>{vi.stubEnv('ENABLE_VERIFIED_DISPATCH_ASSIGNMENT','true');expect(new ProductionDispatchPermission().capabilities().assignment).toBe(true);});
  it('blocks external TCP connections',()=>{const restore=restrictNetwork([27191]);try{const s=new net.Socket();expect(()=>s.connect(443,'example.invalid')).toThrow('egress denied');s.destroy();}finally{restore();}});
});
