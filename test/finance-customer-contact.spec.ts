import {describe,it,expect,vi} from 'vitest';
import {SettlementsService} from '../src/modules/settlements/settlements.service.js';
describe('Finance settlement customer identity enrichment',()=>{
  function harness(profile: boolean){
    const service=Object.create(SettlementsService.prototype);
    const settlement={_id:'settlement',pickupId:'pickup',amount:17100,type:'CASH',status:'COMPLETED'};
    service.settlementModel={find:()=>({sort:()=>({skip:()=>({limit:()=>({lean:async()=>[settlement]})})})}),countDocuments:async()=>1};
    service.pickupModel={find:()=>({select:()=>({lean:async()=>[{_id:'pickup',customerId:'customer',pickupCode:'AK-TEST',status:'COMPLETED',addressSnapshot:{name:'Legacy name',phone:'Legacy phone'}}]})})};
    service.userModel={find:vi.fn(()=>({select:()=>({lean:async()=>[{_id:'customer',mobile:'9000010001'}]})}))};
    if(profile)service.customerProfileModel={find:vi.fn(()=>({select:()=>({lean:async()=>[{userId:'customer',fullName:'Isolated Pickup Customer'}]})}))};
    return service;
  }
  it('uses the authoritative customer profile and authorized mobile on the same settlement',async()=>{const r=await harness(true).querySettlements({});expect(r.items[0]).toMatchObject({pickupId:'pickup',amount:17100,customerName:'Isolated Pickup Customer',customerPhone:'9000010001'});});
  it('keeps legacy snapshot fallbacks when profile lookup is unavailable',async()=>{const r=await harness(false).querySettlements({});expect(r.items[0]).toMatchObject({customerName:'Legacy name',customerPhone:'Legacy phone'});});
});
