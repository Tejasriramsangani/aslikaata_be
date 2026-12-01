import { describe, expect, it } from 'vitest';
import { assertScrapEvidenceOwnership } from './scrap-evidence-ownership.js';

const owner = {
  pickupId: 'pickup-a', assignedEmployeeId: 'employee-a', lineItemId: 'line-a',
  productId: 'product-a', pickupStatus: 'IN_PROGRESS', finalized: false,
};
const request = { pickupId: 'pickup-a', employeeId: 'employee-a', lineItemId: 'line-a', productId: 'product-a' };

describe('scrap evidence persistence ownership contract', () => {
  it('allows the assigned employee to create evidence for the exact active line', () => {
    expect(() => assertScrapEvidenceOwnership(owner, request, 'CREATE')).not.toThrow();
  });
  it.each([
    ['cross pickup', { ...request, pickupId: 'pickup-b' }],
    ['cross line', { ...request, lineItemId: 'line-b' }],
    ['cross product', { ...request, productId: 'product-b' }],
    ['unauthorized employee', { ...request, employeeId: 'employee-b' }],
  ])('rejects %s evidence association', (_name, invalid) => {
    expect(() => assertScrapEvidenceOwnership(owner, invalid as typeof request, 'CREATE')).toThrow();
  });
  it('prevents evidence creation outside an active pickup lifecycle', () => {
    expect(() => assertScrapEvidenceOwnership({ ...owner, pickupStatus: 'REQUESTED' }, request, 'CREATE')).toThrow();
  });
  it('keeps finalized evidence immutable', () => {
    expect(() => assertScrapEvidenceOwnership({ ...owner, finalized: true }, request, 'MUTATE')).toThrow();
  });
});
