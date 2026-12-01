import fs from 'node:fs';
import path from 'node:path';
import {randomBytes} from 'node:crypto';
import {MongoClient,ObjectId} from 'mongodb';
import {assertInvocation,ownershipHash,type IntegrationManifest} from './isolation-attestation.js';

/** Explicitly register ownership of the previously created isolated fixture; never seed/drop a business database. */
async function main(){
  const runtime=process.argv[process.argv.indexOf('--runtime')+1];
  if(!process.argv.includes('--runtime')||!path.isAbsolute(runtime))throw new Error('Absolute --runtime required');
  const auth=JSON.parse(fs.readFileSync(path.join(runtime,'auth.json'),'utf8'));
  const pickup=JSON.parse(fs.readFileSync(path.join(runtime,'pickup.json'),'utf8'));
  const m:IntegrationManifest={runId:randomBytes(16).toString('hex'),nonce:randomBytes(32).toString('hex'),expiresAt:new Date(Date.now()+8*3600000).toISOString(),uri:auth.uri,database:'pickup_remaining_20261121_e2e',replicaSet:'pickupE2E',mongoPort:27191,apiPort:4107,dbPath:path.resolve(runtime,'../data'),identities:{customer:auth.ids.customer,admin:auth.ids.admin,employeeUser:auth.ids.employeeUser,employee:auth.ids.employee,otherCustomer:auth.ids.otherCustomer,otherEmployeeUser:auth.ids.otherEmployeeUser}};
  assertInvocation(process.env,m);
  const client=new MongoClient(m.uri,{serverSelectionTimeoutMS:5000});await client.connect();
  try{
    const db=client.db();if(db.databaseName!==m.database)throw new Error('Wrong database');
    const hello=await db.admin().command({hello:1});if(hello.setName!==m.replicaSet||hello.hosts?.some((host:string)=>host!=='127.0.0.1:27191'))throw new Error('Wrong replica set');
    const command=await db.admin().command({getCmdLineOpts:1});if(path.resolve(command.parsed?.storage?.dbPath||'')!==path.resolve(m.dbPath)||command.parsed?.net?.bindIp!=='127.0.0.1')throw new Error('Wrong MongoDB process');
    const record=await db.collection('pickups').findOne({_id:new ObjectId(pickup.id),customerId:new ObjectId(m.identities.customer),pickupCode:pickup.code});
    if(!record||record.status!=='SCHEDULED')throw new Error('Expected isolated scheduled pickup is missing; refusing adoption');
    for(const [key,role] of [['customer','CUSTOMER'],['admin','ADMIN'],['employeeUser','EMPLOYEE'],['otherCustomer','CUSTOMER'],['otherEmployeeUser','EMPLOYEE']] as const){const u=await db.collection('users').findOne({_id:new ObjectId(m.identities[key])});if(!u||u.status!=='ACTIVE'||!u.roles.includes(role)||!/^900001\d{4}$/.test(u.mobile))throw new Error('Unexpected fixture user');}
    await db.collection('integration_test_ownership').insertOne({_id:m.runId as never,database:m.database,ownershipHash:ownershipHash(m),expiresAt:new Date(m.expiresAt)});
    fs.writeFileSync(path.join(runtime,'integration-manifest.json'),JSON.stringify(m,null,2));
    console.log(`Integration ownership registered for ${m.database}; application connection must still attest independently.`);
  }finally{await client.close();}
}
main().catch(e=>{console.error(e);process.exitCode=1});
