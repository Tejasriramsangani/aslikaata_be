import fs from 'node:fs';
import path from 'node:path';
import { assertInvocation, type IntegrationManifest } from './isolation-attestation.js';
import { restrictNetwork } from './network-isolation.js';

/** Separate entry point. Nothing in src/ imports this file or its test providers. */
async function main() {
  const flag=process.argv.indexOf('--manifest');
  const filename=flag>=0?process.argv[flag+1]:'';
  if(!filename||!path.isAbsolute(filename))throw new Error('Explicit absolute --manifest path required');
  const manifest=JSON.parse(fs.readFileSync(filename,'utf8')) as IntegrationManifest;
  assertInvocation(process.env,manifest);
  const runtime=path.dirname(filename);
  Object.assign(process.env,{
    MONGODB_URI:manifest.uri,PORT:String(manifest.apiPort),
    E2E_BROWSER_TESTS:'true',E2E_ISOLATION_CONFIRMED:'true',E2E_DATABASE_NAME:manifest.database,
    SMS_PROVIDER:'mock',FAST2SMS_WA_NOTIFICATIONS_ENABLED:'false',FAST2SMS_WA_WEBHOOK_ENABLED:'false',SEED_DEMO_DATA:'false',
    ENABLE_VERIFIED_DISPATCH_ASSIGNMENT:'false',ENABLE_VERIFIED_DISPATCH_UNASSIGN:'false',ENABLE_VERIFIED_DISPATCH_REASSIGNMENT:'false',
  });
  // Secrets must be supplied explicitly; no business environment files are loaded.
  if(!process.env.JWT_ACCESS_SECRET||!process.env.ENCRYPTION_MASTER_KEY)throw new Error('Explicit test authentication/encryption secrets required');
  restrictNetwork([manifest.mongoPort,manifest.apiPort]);
  const [{createLifecycleTestModule},{ValidationPipe}]=await Promise.all([import('./lifecycle-test.module.js'),import('@nestjs/common')]);
  const {compiled,permission,deliveries}=await createLifecycleTestModule(manifest);
  try {
    await permission.attestation.verify(true);
    for(const model of Object.values(permission.attestation.connection.models)){await model.createCollection();await model.syncIndexes();}
    const app=compiled.createNestApplication();
    app.enableCors({origin:['http://127.0.0.1:4310','http://127.0.0.1:4311','http://127.0.0.1:4312','http://localhost:4310','http://localhost:4311','http://localhost:4312'],credentials:true});
    app.useGlobalPipes(new ValidationPipe({whitelist:true,forbidNonWhitelisted:true,transform:true}));
    app.use((req:any,res:any,next:()=>void)=>{
      if(!['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress)||req.headers.forwarded||Object.keys(req.headers).some(k=>k.startsWith('x-forwarded-'))){res.status(403).json({error:'Loopback integration requests only'});return;}
      if(!permission.attestation.isReady){res.status(503).json({error:'Integration isolation is no longer attested; restart required'});return;}
      next();
    });
    const {json}=await import('express');app.use(json({limit:'1mb'}));
    app.use(async(req:any,res:any,next:()=>void)=>{
      if(['GET','HEAD','OPTIONS'].includes(req.method)){next();return;}
      try{await permission.attestation.verify();next();}catch{res.status(503).json({error:'Integration isolation failed; restart required'});}
    });
    // Runs after JSON parsing, before controllers. Exercise the real CASH ledger only.
    app.use((req:any,res:any,next:()=>void)=>{
      if(req.body && ((req.path.endsWith('/settle')&&req.body.type!=='CASH')||(req.path.endsWith('/verify-closing-otp')&&req.body.paymentType&&req.body.paymentType!=='CASH')||(req.path.endsWith('/pickups/request')&&req.body.settlementPreference!=='CASH'))){res.status(400).json({error:'Only isolated test CASH settlement is permitted'});return;}next();
    });
    await app.init();
    // Startup jobs may perform local fixture setup; re-attest before accepting requests.
    await permission.attestation.verify();
    // Unit-aware valuation is exposed only by this separately invoked, loopback-only
    // integration process after database ownership/topology attestation succeeds.
    process.env.ENABLE_UNIT_AWARE_PICKUP_SETTLEMENT='true';
    await app.listen(manifest.apiPort,'127.0.0.1');
    fs.writeFileSync(path.join(runtime,'integration-ready.json'),JSON.stringify({runId:manifest.runId,database:manifest.database,apiPort:manifest.apiPort,capabilities:permission.capabilities()}));
    let stopping=false;
    const stop=async()=>{if(stopping)return;stopping=true;fs.writeFileSync(path.join(runtime,'mock-deliveries.json'),JSON.stringify(deliveries,null,2));await app.close();};
    permission.attestation.onFailure=(error)=>{if(stopping)return;console.error('Integration isolation revoked:',error.message);process.exitCode=1;void stop();};
    process.once('SIGINT',()=>void stop());process.once('SIGTERM',()=>void stop());
    console.log(`Verified integration server listening on 127.0.0.1:${manifest.apiPort}`);
  } catch(error){await compiled.close();throw error;}
}
main().catch(error=>{console.error(error);process.exitCode=1;});
