/**
 * Which screens an account works with, in one place: its home page and the screens it may open
 * (from the menu or an address). The server still decides what may be done.
 */
import type { AppView } from '../components/AppHeader';
import type { Permission } from './permissions';

export interface Access {
  /** The home page (an empty address) */
  home: AppView;
  mayOpen: (view: AppView) => boolean;
}

export function accessOf(can: (permission: Permission) => boolean): Access {
  const mayOpen = (view: AppView): boolean => {
    switch (view) {
      case 'LINE_WORKSPACE':
        return true;
      // Each module is in the role matrix: one the user does not have is not in their app at all
      case 'UNITS_PORTAL':
        return can('inbox.view');
      case 'BATCH_LIST':
        return can('batchList.view');
      case 'COMPLAINTS':
        return can('complaints.view');
      case 'CHANGE_REQUESTS':
        return can('changeRequests.view');
      case 'STATISTICS_DASHBOARD':
        return can('reports.view');
      case 'DASHBOARD':
        return can('dashboard.view');
      case 'USERS':
      case 'SETTINGS':
        return can('users.manage');
      case 'AUDIT':
        return can('audit.view');
      case 'IMPORT':
        return can('mbr.import');
      default:
        return true;
    }
  };
  return {
    home: can('dashboard.view') ? 'DASHBOARD' : can('inbox.view') ? 'UNITS_PORTAL' : 'LINE_WORKSPACE',
    mayOpen,
  };
}
