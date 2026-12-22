import { describe, expect, it } from 'vitest';
import { divisionOfUnit, PRODUCTION_UNITS, unitsOf } from '../data/mockProducts';
import { lineSummaries } from './batchList';
import { DEFAULT_ROLE_PERMISSIONS, divisionsOf, effectivePermissions, withLocks } from './permissions';
import { productionUnitCards } from './productFamilies';

describe('divisions of the plant', () => {
  it('puts the seven API lines and the syrup line in their divisions', () => {
    expect(unitsOf(['API']).map((u) => u.id)).toEqual(['PROD_1', 'PROD_2', 'LVHV_1', 'LVHV_2', 'PILOT', 'PELLET', 'DISSOLUTION']);
    expect(unitsOf(['FINISHED']).map((u) => u.id)).toEqual(['FINISH_1']);
    expect(unitsOf(['API', 'FINISHED'])).toEqual(PRODUCTION_UNITS);
    expect(divisionOfUnit('FINISH_1')).toBe('FINISHED');
    expect(divisionOfUnit('nowhere')).toBeUndefined();
  });

  it('reads a user’s divisions from the role matrix: API roles, the syrup roles, the administrator both', () => {
    const of = (role: keyof typeof DEFAULT_ROLE_PERMISSIONS) => divisionsOf(effectivePermissions([role], withLocks(DEFAULT_ROLE_PERMISSIONS)));
    expect(of('QA_MANAGER')).toEqual(['API']);
    expect(of('PRODUCTION')).toEqual(['API']);
    expect(of('REGULATORY_FP_HEAD')).toEqual(['FINISHED']);
    expect(of('FINISH_QA_OFFICER')).toEqual(['FINISHED']);
    expect(of('FINISH_TECHNICAL_MANAGER')).toEqual(['FINISHED']);
    expect(of('ADMIN')).toEqual(['API', 'FINISHED']);
    expect(divisionsOf(effectivePermissions(['QA_OFFICER', 'FINISH_PRODUCTION'], withLocks(DEFAULT_ROLE_PERMISSIONS)))).toEqual(['API', 'FINISHED']);
  });

  it('keeps drafting and approving apart on the syrup side too', () => {
    const m = DEFAULT_ROLE_PERMISSIONS;
    expect(m.FINISH_QA_OFFICER).toContain('mbr.edit');
    expect(m.FINISH_QA_OFFICER).not.toContain('mbr.approve');
    expect(m.FINISH_TECHNICAL_MANAGER).toContain('mbr.approve');
    expect(m.FINISH_TECHNICAL_MANAGER).not.toContain('mbr.edit');
  });

  it('lists only the user’s lines on the line cards and in the batch list', () => {
    const syrup = unitsOf(['FINISHED']);
    expect(productionUnitCards([], syrup).map((c) => c.unit.id)).toEqual(['FINISH_1']);
    expect(lineSummaries([], syrup).map((r) => r.unit.id)).toEqual(['FINISH_1']);
    expect(lineSummaries([])).toHaveLength(PRODUCTION_UNITS.length);
  });
});
