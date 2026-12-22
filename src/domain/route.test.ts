import { describe, expect, it } from 'vitest';
import { parseRouteHash, Route, routeHash } from './route';

describe('screen addresses', () => {
  const routes: Array<[Route, string]> = [
    [{ view: 'UNITS_PORTAL' }, '#/inbox'],
    [{ view: 'UNITS_PORTAL', params: { line: 'PELL' } }, '#/inbox?line=PELL'],
    [{ view: 'DASHBOARD' }, '#/'],
    [{ view: 'DASHBOARD', params: { p: 'year', y: '1404', line: 'PELLET' } }, '#/?line=PELLET&p=year&y=1404'],
    [{ view: 'LINE_WORKSPACE', batchNo: 'COT5030906' }, '#/batch/COT5030906'],
    [{ view: 'LINE_WORKSPACE', batchNo: 'COT5030106.1' }, '#/batch/COT5030106.1'],
    [{ view: 'LINE_WORKSPACE', mbr: { code: 'COT-01', version: 3 } }, '#/mbr/COT-01/v3'],
    [{ view: 'LINE_WORKSPACE' }, '#/batches'],
    [{ view: 'CHANGE_REQUESTS' }, '#/changes'],
    [{ view: 'CHANGE_REQUESTS', requestNo: 'CR-1405-001' }, '#/changes/CR-1405-001'],
    [{ view: 'COMPLAINTS', complaintNo: 'CMP-1405-002' }, '#/complaints/CMP-1405-002'],
    [{ view: 'STATISTICS_DASHBOARD', tab: 'MONITOR' }, '#/reports/monitor'],
    [{ view: 'BATCH_LIST' }, '#/batches/list'],
    [{ view: 'BATCH_LIST', params: { year: '1405', line: 'PELL' } }, '#/batches/list?line=PELL&year=1405'],
    [{ view: 'STATISTICS_DASHBOARD', tab: 'CHANGES', params: { p: 'range', from: '1405/01/01' } }, '#/reports/changes?from=1405%2F01%2F01&p=range'],
    [{ view: 'AUDIT' }, '#/audit'],
    // The column a list is sorted by
    [{ view: 'COMPLAINTS', params: { sort: '-received' } }, '#/complaints?sort=-received'],
    [{ view: 'CHANGE_REQUESTS', params: { sort: 'status' } }, '#/changes?sort=status'],
    [{ view: 'USERS', params: { sort: '-lastLogin' } }, '#/users?sort=-lastLogin'],
    [{ view: 'AUDIT', params: { sort: 'at' } }, '#/audit?sort=at'],
  ];

  it.each(routes)('writes and reads %j as %s', (route, hash) => {
    expect(routeHash(route)).toBe(hash);
    // A bare #/ is the home page, which depends on the account (the dashboard, or else the inbox)
    if (hash !== '#/') expect(parseRouteHash(hash)).toEqual(route);
  });

  it('opens the dashboard for a link to the former management report, with its filters', () => {
    expect(parseRouteHash('#/reports')).toEqual({ view: 'DASHBOARD', params: {} });
    // The inspection file was removed: an old link is not a page (the app opens the home page)
    expect(parseRouteHash('#/inspection?reg=complaints')).toBeNull();
    expect(parseRouteHash('#/reports?line=PELLET&product=p1&yp=p1&p=year&y=1404')).toEqual({
      view: 'DASHBOARD',
      params: { line: 'PELLET', product: 'p1', yp: 'p1', p: 'year', y: '1404' },
    });
  });

  it('opens the batch list, now under the batch records, for a link to its former tab', () => {
    expect(parseRouteHash('#/reports/batches?line=PELL&year=1405')).toEqual({ view: 'BATCH_LIST', params: { line: 'PELL', year: '1405' } });
  });

  it('encodes characters a code may hold', () => {
    const route: Route = { view: 'LINE_WORKSPACE', mbr: { code: 'TAB 5%/X', version: 1 } };
    expect(parseRouteHash(routeHash(route))).toEqual(route);
  });

  it('keeps names in the filters of a report', () => {
    const route: Route = { view: 'BATCH_LIST', params: { product: 'امپرازول پلت 8.5 %' } };
    expect(parseRouteHash(routeHash(route))).toEqual(route);
  });

  it('reads nothing from an empty, unknown or broken address', () => {
    for (const hash of ['', '#', '#/', '#/nowhere', '#/batch', '#/mbr/COT-01', '#/mbr/COT-01/vx', '#/reports/nothing', '#/batch/%E0%A4%A']) {
      expect(parseRouteHash(hash)).toBeNull();
    }
  });
});
