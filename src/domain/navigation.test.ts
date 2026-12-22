import { describe, expect, it } from 'vitest';
import { goTo, initialPlace, openInWorkspace, openRecord, Place, placeFromRoute, placeHome, placeRoute, placeTitle, Records, withParams } from './navigation';
import { parseRouteHash, routeHash } from './route';

const records: Records = {
  batches: [{ id: 'b1', batchNo: 'COT5030906' }],
  mbrs: [{ id: 'm3', code: 'COT-01', version: 3 }],
  complaints: [{ id: 'c1', complaintNo: 'CMP-1405-002' }],
  changeRequests: [{ id: 'r1', requestNo: 'CR-1405-001' }],
};
const start = initialPlace('DASHBOARD', null);
/** A place written as an address and read back from a fresh start */
const roundTrip = (place: Place) => {
  const hash = routeHash(placeRoute(place, records));
  const route = parseRouteHash(hash);
  return { hash, back: route ? placeFromRoute(start, route, records) : placeHome(start, 'DASHBOARD') };
};

describe('where the user is, as an address and back', () => {
  it.each([
    ['the dashboard with its filters', goTo(start, 'DASHBOARD', { p: 'year', y: '1404', line: 'PELLET' }), '#/?line=PELLET&p=year&y=1404'],
    ['the inbox', goTo(start, 'UNITS_PORTAL'), '#/inbox'],
    ['the inbox on one line', goTo(start, 'UNITS_PORTAL', { line: 'PELL' }), '#/inbox?line=PELL'],
    ['a batch', openInWorkspace(start, { kind: 'BATCH', id: 'b1' }), '#/batch/COT5030906'],
    ['an MBR version', openInWorkspace(start, { kind: 'MBR', id: 'm3' }), '#/mbr/COT-01/v3'],
    ['the batch list with its filters', goTo(start, 'BATCH_LIST', { year: '1405' }), '#/batches/list?year=1405'],
    ['an open complaint, sorted', withParams(openRecord(start, 'COMPLAINTS', 'c1'), 'COMPLAINTS', { sort: '-received' }), '#/complaints/CMP-1405-002?sort=-received'],
    ['an open change request', openRecord(start, 'CHANGE_REQUESTS', 'r1'), '#/changes/CR-1405-001'],
    ['a report tab with its filters', withParams({ ...goTo(start, 'STATISTICS_DASHBOARD'), reportsTab: 'CHANGES' }, 'STATISTICS_DASHBOARD', { year: '1405' }), '#/reports/changes?year=1405'],
    ['the audit trail, sorted', goTo(start, 'AUDIT', { sort: 'at' }), '#/audit?sort=at'],
  ])('%s', (_name, place, hash) => {
    const trip = roundTrip(place);
    expect(trip.hash).toBe(hash);
    expect(trip.back.view).toBe(place.view);
    expect(trip.back.params[place.view] ?? {}).toEqual(place.params[place.view] ?? {});
    if (place.view === 'LINE_WORKSPACE') expect(trip.back.selection).toEqual(place.selection);
    if (place.view === 'COMPLAINTS' || place.view === 'CHANGE_REQUESTS') expect(trip.back.open[place.view]).toBe(place.open[place.view]);
    if (place.view === 'STATISTICS_DASHBOARD') expect(trip.back.reportsTab).toBe(place.reportsTab);
  });

  it('reads record numbers in any letter case, and keeps the shown record when an address names an unknown one', () => {
    const shown = openInWorkspace(start, { kind: 'BATCH', id: 'b1' });
    expect(placeFromRoute(start, { view: 'LINE_WORKSPACE', batchNo: 'cot5030906' }, records).selection).toEqual({ kind: 'BATCH', id: 'b1' });
    expect(placeFromRoute(shown, { view: 'LINE_WORKSPACE', batchNo: 'NOPE' }, records).selection).toBe(shown.selection);
    // The bare workspace address opens nothing: the user picks a product, never a batch picked for them
    expect(placeFromRoute(shown, { view: 'LINE_WORKSPACE' }, records).selection).toBeNull();
  });

  it('closes the open record for a register address without a number, and keeps each screen its own filters', () => {
    const open = withParams(openRecord(start, 'COMPLAINTS', 'c1'), 'AUDIT', { sort: 'at' });
    const list = placeFromRoute(open, { view: 'COMPLAINTS' }, records);
    expect(list.open.COMPLAINTS).toBeNull();
    expect(list.params.AUDIT).toEqual({ sort: 'at' });
    // Coming back to the audit trail finds its sort
    expect(placeRoute(goTo(list, 'AUDIT'), records)).toEqual({ view: 'AUDIT', params: { sort: 'at' } });
  });

  it('opens the home page with the dashboard’s default filters', () => {
    const filtered = goTo(start, 'DASHBOARD', { p: 'year', y: '1404' });
    expect(placeHome(goTo(filtered, 'AUDIT'), 'DASHBOARD')).toMatchObject({ view: 'DASHBOARD', params: { DASHBOARD: {} } });
    expect(placeHome(start, 'UNITS_PORTAL').view).toBe('UNITS_PORTAL');
  });

  it('merges filter changes into a screen’s own set', () => {
    const p = withParams(withParams(start, 'BATCH_LIST', { status: 'OPEN', year: '1405' }), 'BATCH_LIST', { status: null, line: 'PELLET' });
    expect(p.params.BATCH_LIST).toEqual({ year: '1405', line: 'PELLET' });
  });
});

describe('the browser tab title of a place', () => {
  it('names the screen, and the record shown on it first', () => {
    expect(placeTitle(start, records)).toBe('داشبورد مدیریتی · TEMAD BPR');
    expect(placeTitle(goTo(start, 'UNITS_PORTAL'), records)).toBe('کارتابل · TEMAD BPR');
    expect(placeTitle(openInWorkspace(start, { kind: 'BATCH', id: 'b1' }), records)).toBe('بچ COT5030906 · TEMAD BPR');
    expect(placeTitle(openInWorkspace(start, { kind: 'MBR', id: 'm3' }), records)).toBe('MBR COT-01 v3 · TEMAD BPR');
    expect(placeTitle(openRecord(start, 'COMPLAINTS', 'c1'), records)).toBe('CMP-1405-002 · شکایات مشتری · TEMAD BPR');
    expect(placeTitle({ ...goTo(start, 'STATISTICS_DASHBOARD'), reportsTab: 'CHANGES' }, records)).toBe('تغییرات بچ‌رکوردها · TEMAD BPR');
  });

  it('gives every screen a title of its own', () => {
    const views = ['DASHBOARD', 'UNITS_PORTAL', 'BATCH_LIST', 'LINE_WORKSPACE', 'CHANGE_REQUESTS', 'COMPLAINTS', 'USERS', 'SETTINGS', 'AUDIT', 'IMPORT'] as const;
    const titles = [
      ...views.map((v) => placeTitle(goTo(start, v), records)),
      placeTitle({ ...goTo(start, 'STATISTICS_DASHBOARD'), reportsTab: 'MONITOR' }, records),
      placeTitle({ ...goTo(start, 'STATISTICS_DASHBOARD'), reportsTab: 'CHANGES' }, records),
    ];
    expect(new Set(titles).size).toBe(titles.length);
  });
});
