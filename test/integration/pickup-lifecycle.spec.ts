// Opt-in persisted suite. Security tests run separately before this suite is invoked.
import fs from 'node:fs';
import path from 'node:path';
import {describe,it,expect} from 'vitest';
import {MongoClient,ObjectId} from 'mongodb';
import {assertInvocation,type IntegrationManifest} from './isolation-attestation.js';

const enabled=process.env.RUN_PERSISTED_LIFECYCLE==='explicit-local-run';
describe.skipIf(!enabled)('Persisted pickup lifecycle over actual HTTP APIs',()=>{
  it('assigns and completes the same isolated pickup with a reconciled CASH settlement',async()=>{
    const runtime=process.env.INTEGRATION_RUNTIME!;
    if(!runtime||!path.isAbsolute(runtime))throw new Error('Absolute INTEGRATION_RUNTIME required');
    const manifest=JSON.parse(fs.readFileSync(path.join(runtime,'integration-manifest.json'),'utf8')) as IntegrationManifest;
    assertInvocation(process.env,manifest);
    const auth=JSON.parse(fs.readFileSync(path.join(runtime,'auth.json'),'utf8'));
    const fixture=JSON.parse(fs.readFileSync(path.join(runtime,'pickup.json'),'utf8'));
    const selectedItems=auth.items??[{id:auth.ids.product,pricingModel:'FIXED_PER_KG',unit:'KG',grossWeightGrams:10000,wastageGrams:500}];
    const client=new MongoClient(manifest.uri);await client.connect();const db=client.db();expect(db.databaseName).toBe(manifest.database);
    const id=fixture.id,base=`http://127.0.0.1:${manifest.apiPort}/api/v1`,results:any[]=[];
    let expectedNetWeightGrams=0, expectedPieces=0, expectedAmount=0;
    let expectedLineAmounts:number[]=[];
    const api=async(actor:string,endpoint:string,method='GET',body?:unknown)=>{
      const response=await fetch(base+endpoint,{method,headers:{Authorization:`Bearer ${auth.tokens[actor]}`,'Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})});
      const json=await response.json();return{status:response.status,body:json};
    };
    const good=async(actor:string,endpoint:string,method='GET',body?:unknown)=>{const r=await api(actor,endpoint,method,body);expect(r.status,JSON.stringify(r)).toBeLessThan(300);return r.body.data;};
    const persisted=async()=>{const record=await db.collection('pickups').findOne({_id:new ObjectId(id)});expect(record).toBeTruthy();return record!;};
    const step=async(name:string)=>{const record=await persisted();results.push({name,id,status:record.status,totals:record.totals,assignment:record.assignment});};
    try{
      const phase=process.env.LIFECYCLE_PHASE||'all';
      if(phase==='assign'||phase==='all'){
        expect((await persisted()).status).toBe('SCHEDULED');
        expect((await good('admin','/admin/dispatch/capabilities')).assignment).toBe(true);
        expect((await good('admin','/admin/dispatch/capabilities')).unassignment).toBe(false);
        await good('customer',`/customer/pickups/${id}/preparation`,'PATCH',{tools:['Cutting Tools','Ladder'],remarks:'Scrap is on the second floor. Please bring cutting tools.'});
        const before=await db.collection('pickups').countDocuments();
        const assignments=await Promise.all([1,2].map(()=>api('admin',`/admin/pickups/${id}/assign`,'POST',{employeeProfileId:auth.ids.employee,vehicleType:auth.ids.vehicleType||'AUTO',vehicleNumber:auth.ids.vehicleNumber||'TEST-E2E-01'})));
        expect(assignments.filter(r=>r.status===201)).toHaveLength(1);expect(assignments.filter(r=>r.status>=400)).toHaveLength(1);
        expect(await db.collection('pickups').countDocuments()).toBe(before);
        expect(await db.collection('pickupevents').countDocuments({pickupId:new ObjectId(id),eventType:'STATUS_ASSIGNED'})).toBe(1);
        const record=await persisted();expect(String(record.assignment.employeeProfileId)).toBe(auth.ids.employee);
        const employeeList=await good('employeeUser','/employee/pickups');expect(employeeList.some((p:any)=>p._id===id)).toBe(true);
        expect((await api('otherEmployeeUser',`/pickups/${id}`)).status).toBe(403);
        await step('assignment-and-employee-receipt');
      }
      if(phase==='finish'||phase==='all'){
        expect((await persisted()).status).toBe('ASSIGNED');
        const reads=await Promise.all(['customer','admin','employeeUser'].map(actor=>good(actor,`/pickups/${id}`)));
        for(const field of ['_id','pickupCode','customerId','pickupSize','categories','addressSnapshot','scheduledDate','timeSlotSnapshot','estimatedWeightSnapshot','preparation'])for(const read of reads.slice(1))expect(read[field]).toEqual(reads[0][field]);
        await good('employeeUser',`/employee/pickups/${id}/on-the-way`,'POST',{});await step('journey');
        await good('employeeUser',`/employee/pickups/${id}/arrived`,'POST',{});await step('arrival');
        const qr=await good('customer',`/customer/pickups/${id}/qr`);
        await good('employeeUser',`/employee/pickups/${id}/verify-qr`,'POST',{qrToken:qr.qrToken});await step('qr-verification');
        expect((await api('employeeUser',`/employee/pickups/${id}/verify-qr`,'POST',{qrToken:qr.qrToken})).status).toBe(400);
        await good('employeeUser',`/employee/pickups/${id}/start`,'POST',{});await step('start');
        const rates=await Promise.all(selectedItems.map((item:any)=>db.collection('scraprates').findOne({productId:new ObjectId(item.id),effectiveTo:null})));expect(rates.every(Boolean)).toBe(true);
        const measurementItems=selectedItems.map((item:any)=>item.unit==='KG'
          ? {productId:item.id,grossWeightGrams:item.grossWeightGrams??10000,wastageGrams:item.wastageGrams??500,wastageReason:'Isolated test deduction'}
          : {productId:item.id,pieceCount:item.pieceCount??2,...(item.pricingModel==='RANGE_PER_PIECE'?{evaluatedRatePaise:item.evaluatedRatePaise,valuationReason:item.valuationReason??'Verified condition during isolated test'}:{})});
        expectedNetWeightGrams=selectedItems.reduce((sum:number,item:any)=>sum+(item.unit==='KG'?(item.grossWeightGrams??10000)-(item.wastageGrams??500):0),0);
        expectedPieces=selectedItems.reduce((sum:number,item:any)=>sum+(item.unit==='PCS'?(item.pieceCount??2):0),0);
        expectedLineAmounts=selectedItems.map((item:any)=>item.unit==='KG'
          ? Math.round(((item.grossWeightGrams??10000)-(item.wastageGrams??500))*rates[index].ratePerKg/1000)
          : (item.pieceCount??2)*(item.pricingModel==='FIXED_PER_PIECE'?rates[index].ratePerPiece:item.evaluatedRatePaise));
        expectedAmount=expectedLineAmounts.reduce((sum:number,amount:number)=>sum+amount,0);
        await good('employeeUser',`/employee/pickups/${id}/items`,'POST',{items:measurementItems});
        let record=await persisted();expect(record.totals.netWeightGrams).toBe(expectedNetWeightGrams);expect(record.totals.totalAmount).toBe(expectedAmount);expect(record.items.map((item:any)=>item.amount)).toEqual(expectedLineAmounts);
        expect(record.items.map((item:any)=>item.unit)).toEqual(selectedItems.map((item:any)=>item.unit==='KG'?'KG':'PIECE'));
        expect(record.items.reduce((sum:number,item:any)=>sum+(item.pieceCount||0),0)).toBe(expectedPieces);
        for(let n=0;n<selectedItems.length;n++)if(selectedItems[n].unit==='PCS'&&selectedItems[n].pricingModel==='RANGE_PER_PIECE')expect({evaluatedBy:String(record.items[n].evaluatedBy),valuationReason:record.items[n].valuationReason}).toEqual({evaluatedBy:auth.ids.employeeUser,valuationReason:selectedItems[n].valuationReason??'Verified condition during isolated test'});
        await step('weighing');
        const summary=await good('customer',`/customer/pickups/${id}/summary`);
        const hash=summary.summaryHash||summary.confirmation?.summaryHash||record.confirmation.summaryHash;
        await good('customer',`/customer/pickups/${id}/approve`,'POST',{summaryHash:hash});await step('customer-confirmation');
        expect((await api('employeeUser',`/employee/pickups/${id}/settle`,'POST',{type:'UPI',idempotencyKey:'blocked-external-method'})).status).toBe(400);
        await good('employeeUser',`/employee/pickups/${id}/settle`,'POST',{type:'CASH',idempotencyKey:`integration-${id}`});await step('test-cash-settlement');
        // Retry must fail or return the existing settlement; it must never create a second row.
        await api('employeeUser',`/employee/pickups/${id}/settle`,'POST',{type:'CASH',idempotencyKey:`integration-${id}`});
        expect(await db.collection('settlements').countDocuments({pickupId:new ObjectId(id)})).toBe(1);
        const closing=await good('customer',`/customer/pickups/${id}/closing-code`);
        expect((await api('employeeUser',`/employee/pickups/${id}/verify-closing-otp`,'POST',{code:closing.code==='000000'?'000001':'000000',paymentType:'CASH'})).status).toBe(400);
        await good('employeeUser',`/employee/pickups/${id}/verify-closing-otp`,'POST',{code:closing.code,paymentType:'CASH'});await step('closing-and-completion');
        expect((await api('employeeUser',`/employee/pickups/${id}/verify-closing-otp`,'POST',{code:closing.code,paymentType:'CASH'})).status).toBeGreaterThanOrEqual(400);
      }
      if(['finish','all','reconcile'].includes(phase)){
        const record=await persisted();expect(record.status).toBe('COMPLETED');
        const rate=await db.collection('scraprates').findOne({_id:record.items[0].rateId});
        expect(rate).toBeTruthy();
        const savedSettlement=await db.collection('settlements').findOne({pickupId:new ObjectId(id)}),invoice=await db.collection('invoices').findOne({pickupId:new ObjectId(id)});
        expect(savedSettlement!.amount).toBe(expectedAmount);expect(invoice!.totalAmount).toBe(expectedAmount);expect(String(invoice!.settlementDetails.settlementId)).toBe(String(savedSettlement!._id));
        expect(await db.collection('invoices').countDocuments({pickupId:new ObjectId(id)})).toBe(1);
        const receipt=await db.collection('operations_pickup_receipts').findOne({pickupId:new ObjectId(id)});
        expect(receipt).toBeTruthy();
        expect(receipt!.idempotencyKey).toBe(`pickup-completion:${id}`);
        expect(receipt!.totalAcquisitionValuePaise).toBe(expectedAmount);
        expect(receipt!.lines).toHaveLength(record.items.length);
        expect(receipt!.lines.reduce((total:number,line:any)=>total+line.acquisitionValuePaise,0)).toBe(expectedAmount);
        expect(await db.collection('operations_pickup_receipts').countDocuments({pickupId:new ObjectId(id)})).toBe(1);
        expect(receipt!.lines.every((line:any)=>line.unit==='KG' ? line.pieceCount===0 : line.quantityGrams===0)).toBe(true);
        expect(receipt!.lines.map((line:any)=>[line.unit,line.quantityGrams,line.pieceCount,line.acquisitionValuePaise])).toEqual(record.items.map((item:any)=>[item.unit==='KG'?'KG':'PCS',item.unit==='KG'?item.netWeightGrams:0,item.unit==='PIECE'?item.pieceCount:0,item.amount]));
        const finance=await good('admin',`/admin/settlements?search=${encodeURIComponent(fixture.code)}`);
        expect(finance.items).toHaveLength(1);expect(finance.items[0]._id).toBe(String(savedSettlement!._id));expect(finance.items[0].amount).toBe(expectedAmount);expect(finance.items[0].pickupStatus).toBe('COMPLETED');
        expect(finance.items[0].customerName).toBe('Isolated Pickup Customer');expect(finance.items[0].customerPhone).toBe('9000010001');
        const activity=await good('admin',`/admin/pickups/${id}/activity`);
        expect(activity.events.some((e:any)=>e.toStatus==='COMPLETED')).toBe(true);
        const productHistories=await Promise.all(selectedItems.map(async(item:any)=>good('admin',`/admin/catalog/products/${item.id}/completed-transactions?serviceLocationId=${encodeURIComponent(auth.ids.division)}`)));
        for(let n=0;n<productHistories.length;n++){
          const productHistory=productHistories[n];
          expect(productHistory.summary.completedPickups).toBeGreaterThanOrEqual(1);
          expect(productHistory.summary.totalWeightGrams).toBeGreaterThanOrEqual(selectedItems[n].unit==='KG'?expectedNetWeightGrams:0);
          expect(productHistory.summary.totalPieces).toBeGreaterThanOrEqual(selectedItems[n].unit==='PCS'?selectedItems[n].pieceCount??2:0);
          expect(productHistory.summary.totalPaidPaise).toBeGreaterThanOrEqual(expectedLineAmounts[n]);
          const transaction=productHistory.items.find((entry:any)=>entry.pickupId===id);
          expect(transaction).toMatchObject({pickupCode:fixture.code,paidPaise:expectedLineAmounts[n],serviceLocationId:auth.ids.division,quantityGrams:selectedItems[n].unit==='KG'?expectedNetWeightGrams:0,pieceCount:selectedItems[n].unit==='PCS'?selectedItems[n].pieceCount??2:0});
        }
        const finalReads=await Promise.all(['customer','admin','employeeUser'].map(actor=>good(actor,`/pickups/${id}`)));
        for(const read of finalReads){expect(read.status).toBe('COMPLETED');expect(read.totals.totalAmount).toBe(expectedAmount);expect(read.totals.netWeightGrams).toBe(expectedNetWeightGrams);}
        results.push({name:'finance-reconciliation',pickupId:id,pickupCode:fixture.code,netWeightGrams:expectedNetWeightGrams,pieceCount:expectedPieces,lineAmountsPaise:expectedLineAmounts,amountPaise:expectedAmount,settlementId:String(savedSettlement!._id),invoiceNumber:invoice!.invoiceNumber,invoiceSettlementId:String(invoice!.settlementDetails.settlementId),finance,productHistories,activityEvents:activity.events.map((e:any)=>e.eventType)});
      }
    }finally{fs.writeFileSync(path.join(runtime,`lifecycle-${fixture.scenario||'kg'}-${process.env.LIFECYCLE_PHASE||'all'}-results.json`),JSON.stringify(results,null,2));await client.close();}
  },120000);
});
