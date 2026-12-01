import { afterEach, describe, expect, it, vi } from 'vitest';
import { PickupsService } from '../src/modules/pickups/pickups.service.js';
import { PaymentInstructionSchema } from '../src/modules/payment-authorization/payment-authorization.schema.js';

const pickupId = '640000000000000000000001';
const employeeId = '640000000000000000000002';
const employeeUserId = '640000000000000000000003';
const session = { id: 'transaction' };
function chain(value: unknown) {
  const query = Object.assign(Promise.resolve(value), { session: vi.fn(), exec: vi.fn().mockResolvedValue(value) });
  query.session.mockReturnValue(query);
  return query;
}
function setup(instruction: unknown = null) {
  const service = Object.create(PickupsService.prototype) as PickupsService;
  const pickup = { _id: pickupId, status: 'ASSIGNED', assignment: { employeeProfileId: employeeId } };
  const transition = vi.fn().mockResolvedValue(pickup);
  const updateOne = vi.fn().mockResolvedValue({ matchedCount: 1 });
  const findOne = vi.fn().mockReturnValue(chain(instruction));
  const runInTransaction = vi.fn(async (fn: (s: typeof session) => Promise<unknown>) => fn(session));
  Object.assign(service, {
    employeeProfileModel: { findOne: vi.fn().mockResolvedValue({ _id: employeeId, fullName: 'QA Employee' }), updateOne },
    pickupModel: { findById: vi.fn().mockReturnValue(chain(pickup)) },
    paymentInstructionModel: { findOne }, stateMachine: { transition }, transactionRunner: { runInTransaction },
  });
  return { service, transition, updateOne, findOne, runInTransaction };
}
afterEach(() => { delete process.env.ENABLE_TRANSACTION_AUTHORIZATION; });

describe('P5.1 unresolved online payment journey gate', () => {
  it('indexes unresolved instructions by employee and state', () => {
    expect(PaymentInstructionSchema.indexes()).toEqual(expect.arrayContaining([
      expect.arrayContaining([{ employeeProfileId: 1, state: 1 }]),
    ]));
  });
  it('blocks direct start-journey calls while an earlier online instruction is unresolved', async () => {
    process.env.ENABLE_TRANSACTION_AUTHORIZATION = 'true';
    const { service, transition, updateOne, findOne } = setup({ _id: 'pending' });
    await expect(service.startJourney(pickupId, employeeUserId)).rejects.toThrow(/earlier online pickup payment is unresolved/);
    expect(updateOne).toHaveBeenCalledWith({ _id: employeeId }, { $inc: { operationalGateVersion: 1 } }, { session });
    expect(findOne).toHaveBeenCalledWith({ employeeProfileId: employeeId, state: { $ne: 'SUCCESSFUL' } });
    expect(transition).not.toHaveBeenCalled();
  });
  it('permits a queued pickup journey only after no unresolved instruction remains', async () => {
    process.env.ENABLE_TRANSACTION_AUTHORIZATION = 'true';
    const { service, transition } = setup();
    await service.startJourney(pickupId, employeeUserId);
    expect(transition).toHaveBeenCalledWith(expect.objectContaining({ session, toStatus: 'ON_THE_WAY' }));
  });
  it('preserves the existing feature-disabled journey path', async () => {
    const { service, transition, updateOne } = setup();
    await service.startJourney(pickupId, employeeUserId);
    expect(updateOne).not.toHaveBeenCalled();
    expect(transition).toHaveBeenCalledWith(expect.objectContaining({ toStatus: 'ON_THE_WAY' }));
  });
  it('does not release a committed instruction merely because the feature flag was disabled', async () => {
    const { service, transition } = setup({ _id: 'pending' });
    await expect(service.startJourney(pickupId, employeeUserId)).rejects.toThrow(/unresolved/);
    expect(transition).not.toHaveBeenCalled();
  });
  it('fails closed when the payment gate model is unavailable', async () => {
    process.env.ENABLE_TRANSACTION_AUTHORIZATION = 'true';
    const { service, transition } = setup();
    Object.assign(service, { paymentInstructionModel: undefined });
    await expect(service.startJourney(pickupId, employeeUserId)).rejects.toThrow(/departure protection is unavailable/);
    expect(transition).not.toHaveBeenCalled();
  });
});
