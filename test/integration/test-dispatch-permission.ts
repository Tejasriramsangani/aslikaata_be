import { ForbiddenException, ServiceUnavailableException } from '@nestjs/common';
import { DispatchPermission, type DispatchAction, type DispatchContext } from '../../src/common/security/dispatch-permission.js';
import { IsolationAttestation } from './isolation-attestation.js';
import { ObjectId } from 'mongodb';

/** Never imported by production. Capability comes from a verified connection, not an environment switch. */
export class TestDispatchPermission extends DispatchPermission {
  constructor(readonly attestation: IsolationAttestation){super();}
  capabilities(){return {assignment:this.attestation.isReady,unassignment:false,reassignment:false};}
  async assertAllowed(action: DispatchAction, context: DispatchContext){
    if(action!=='assignment' || !this.attestation.isReady)throw new ServiceUnavailableException('Verified test assignment is unavailable');
    await this.attestation.verify();
    const m=this.attestation.manifest;
    if(context.adminUserId!==m.identities.admin || context.employeeProfileId!==m.identities.employee || !ObjectId.isValid(context.pickupId))throw new ForbiddenException('Only declared fixture identities may dispatch');
    const pickup=await this.attestation.connection.db!.collection('pickups').findOne({_id:new ObjectId(context.pickupId)});
    if(!pickup || String(pickup.customerId)!==m.identities.customer)throw new ForbiddenException('Pickup is outside this integration fixture');
  }
}
