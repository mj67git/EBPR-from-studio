import { describe, expect, it } from 'vitest';
import { unitsOf } from '../data/mockProducts';
import { INITIAL_SEED } from '../data/seedProducts';
import type { ChangeRequest } from './changeRequest';
import type { Complaint } from './complaint';
import { recordsOfUnits } from './divisionView';

const apiUnits = unitsOf(['API']).map((u) => u.id);
const finishUnits = unitsOf(['FINISHED']).map((u) => u.id);

// A syrup product and batch beside the demo catalogue (which is all API)
const apiMbr = INITIAL_SEED.mbrs[0];
const apiBatch = INITIAL_SEED.batches[0];
const syrupMbr = { ...apiMbr, id: 'mbr-syrup', productId: 'prod-syrup', unitId: 'FINISH_1' as const };
const syrupBatch = { ...apiBatch, id: 'batch-syrup', productId: 'prod-syrup', unitId: 'FINISH_1' as const };
const complaint = (id: string, batchId?: string) => ({ id, batchId }) as Complaint;
const request = (id: string, fields: Partial<ChangeRequest>) => ({ id, requestingUnit: '', ...fields }) as ChangeRequest;

const records = {
  mbrs: [...INITIAL_SEED.mbrs, syrupMbr],
  batches: [...INITIAL_SEED.batches, syrupBatch],
  complaints: [complaint('c-api', apiBatch.id), complaint('c-syrup', syrupBatch.id), complaint('c-none')],
  changeRequests: [
    request('r-api', { productId: apiMbr.productId }),
    request('r-syrup', { productId: 'prod-syrup' }),
    request('r-created', { createdProductId: 'prod-syrup' }),
    request('r-named', { requestingUnit: 'خط شربت ۱' }),
    request('r-none', { requestingUnit: 'واحد دیگر' }),
  ],
  initialLoadEnabled: false,
};

describe('recordsOfUnits', () => {
  it('keeps the MBRs and batches of the chosen lines only', () => {
    const syrup = recordsOfUnits(records, finishUnits);
    expect(syrup.mbrs.map((m) => m.id)).toEqual(['mbr-syrup']);
    expect(syrup.batches.map((b) => b.id)).toEqual(['batch-syrup']);
    const api = recordsOfUnits(records, apiUnits);
    expect(api.mbrs).toHaveLength(INITIAL_SEED.mbrs.length);
    expect(api.batches.map((b) => b.id)).not.toContain('batch-syrup');
  });

  it('puts a complaint with its batch’s line, and one without a batch with the API division', () => {
    expect(recordsOfUnits(records, finishUnits).complaints.map((c) => c.id)).toEqual(['c-syrup']);
    expect(recordsOfUnits(records, apiUnits).complaints.map((c) => c.id)).toEqual(['c-api', 'c-none']);
  });

  it('puts a change request with its product’s line, else the line its requesting unit names, else API', () => {
    expect(recordsOfUnits(records, finishUnits).changeRequests.map((r) => r.id)).toEqual(['r-syrup', 'r-created', 'r-named']);
    expect(recordsOfUnits(records, apiUnits).changeRequests.map((r) => r.id)).toEqual(['r-api', 'r-none']);
  });

  it('keeps the rest of the store as it is', () => {
    expect(recordsOfUnits(records, finishUnits).initialLoadEnabled).toBe(false);
  });
});
