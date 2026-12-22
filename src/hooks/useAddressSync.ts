import { useEffect, useMemo, useRef, useState } from 'react';
import type { AppView } from '../components/AppHeader';
import { Place, placeFromRoute, placeHome, placeRoute, placeTitle, Records } from '../domain/navigation';
import { parseRouteHash, Route, routeHash } from '../domain/route';

/**
 * Keeps the address bar and the screen in step (domain/navigation.ts turns the place into a route,
 * route.ts into text):
 * - on load the address picks the screen; back, forward and an edited address move to theirs;
 * - each screen change is one history entry, so back returns to the previous screen; an address
 *   the app did not write (the first one, or one typed by hand) is corrected in place;
 * - a screen this account may not open (`mayOpen`) is ignored, the address going back to the screen shown;
 * - each screen names itself in the browser tab (WCAG 2.4.2), and the name of a new screen is
 *   returned for a screen reader to hear (an opened record speaks for itself as a dialog).
 * `onRecordChange` runs when an address opens another record (it is shown, not edited).
 */
export function useAddressSync({
  place,
  setPlace,
  records,
  homeView,
  mayOpen,
  onRecordChange,
}: {
  place: Place;
  setPlace: (change: (p: Place) => Place) => void;
  records: Records;
  homeView: AppView;
  mayOpen: (view: AppView) => boolean;
  onRecordChange: () => void;
}): { screenAnnouncement: string; batchListOrigin?: string } {
  /** The screen as an address: the record shown, the open dialog, the report tab, the filters */
  const currentHash = useMemo(() => routeHash(placeRoute(place, records)), [place, records]);
  useEffect(() => {
    document.title = placeTitle(place, records);
  }, [place, records]);
  const screenTitle = useMemo(
    () => placeTitle({ ...place, open: { COMPLAINTS: null, CHANGE_REQUESTS: null } }, records).replace(' · TEMAD BPR', ''),
    [place, records]
  );
  const [screenAnnouncement, setScreenAnnouncement] = useState('');
  const announcedTitle = useRef<string | null>(null);
  useEffect(() => {
    if (announcedTitle.current !== null && announcedTitle.current !== screenTitle) setScreenAnnouncement(screenTitle);
    announcedTitle.current = screenTitle;
  }, [screenTitle]);

  /** The address the app last wrote or followed; any other address was typed or traversed */
  const knownHash = useRef<string | null>(null);
  /** Shows the screen an address names; an empty address is the home screen */
  const applyRoute = (route: Route | null) => {
    if (!route) {
      setPlace((p) => placeHome(p, homeView));
      return;
    }
    if (!mayOpen(route.view)) {
      window.history.replaceState(null, '', currentHash);
      knownHash.current = currentHash;
      return;
    }
    const next = placeFromRoute(place, route, records);
    if (next.selection !== place.selection) onRecordChange();
    setPlace(() => next);
  };
  const applyRouteRef = useRef(applyRoute);
  applyRouteRef.current = applyRoute;

  const [batchListOrigin, setBatchListOrigin] = useState<string>();
  const [routeReady, setRouteReady] = useState(false);
  useEffect(() => {
    const route = parseRouteHash(window.location.hash);
    if (route) applyRouteRef.current(route);
    setRouteReady(true);
    const onAddressChange = () => applyRouteRef.current(parseRouteHash(window.location.hash));
    window.addEventListener('popstate', onAddressChange);
    window.addEventListener('hashchange', onAddressChange);
    return () => {
      window.removeEventListener('popstate', onAddressChange);
      window.removeEventListener('hashchange', onAddressChange);
    };
  }, []);
  useEffect(() => {
    if (!routeReady) return;
    const shown = window.location.hash || '#/';
    if (currentHash !== shown) {
      const push = shown === knownHash.current;
      const listEntry = push && parseRouteHash(shown)?.view === 'BATCH_LIST' && currentHash.startsWith('#/batch/')
        ? window.history.state?.batchListEntry : undefined;
      window.history[push ? 'pushState' : 'replaceState'](listEntry ? { batchListOrigin: listEntry } : null, '', currentHash);
    }
    setBatchListOrigin(window.history.state?.batchListOrigin);
    knownHash.current = currentHash;
  }, [currentHash, routeReady]);

  return { screenAnnouncement, batchListOrigin };
}
