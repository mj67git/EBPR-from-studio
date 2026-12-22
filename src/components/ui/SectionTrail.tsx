import React, { createContext, useContext } from 'react';
import { Archive, BarChart3, ChevronDown, ChevronLeft, ClipboardList, FileText, FileUp, ListTree, MessageSquareWarning, ScrollText, Settings, Users } from 'lucide-react';
import { Menu } from './Menu';
import type { PageSection, SectionPage } from '../../domain/sections';

/** The section of the screen shown, given by the app to every page heading */
export const SectionTrailContext = createContext<{ section: PageSection; onOpen: (page: SectionPage) => void } | null>(null);

const icon = (p: SectionPage) => {
  switch (p.view) {
    case 'LINE_WORKSPACE':
      return FileText;
    case 'BATCH_LIST':
      return ListTree;
    case 'IMPORT':
      return FileUp;
    case 'COMPLAINTS':
      return MessageSquareWarning;
    case 'CHANGE_REQUESTS':
      return ClipboardList;
    case 'STATISTICS_DASHBOARD':
      return p.reportsTab === 'MONITOR' ? Archive : BarChart3;
    case 'USERS':
      return Users;
    case 'SETTINGS':
      return Settings;
    default:
      return ScrollText;
  }
};

/**
 * «کیفیت ▾ › شکایات مشتری» above a page's title (see `domain/sections`): where the page sits, and the
 * section opens a list of its pages to move to. Renders nothing outside a section.
 */
export function SectionTrail() {
  const trail = useContext(SectionTrailContext);
  if (!trail) return null;
  const { section, onOpen } = trail;
  const current = section.pages.find((p) => p.current);
  return (
    <nav aria-label="مسیر صفحه" className="no-print mb-1">
      <ol className="flex flex-wrap items-center gap-1 text-xs text-slate-600">
        <li>
          <Menu
            trigger={
              <>
                {section.label}
                <ChevronDown className="w-3 h-3" aria-hidden="true" />
              </>
            }
            triggerLabel={`${section.label}: صفحه‌های این بخش`}
            triggerClassName="touch-hit inline-flex items-center gap-0.5 rounded-md px-1 -mx-1 py-0.5 font-semibold hover:text-brand-800 hover:bg-slate-900/[0.04] cursor-pointer"
            align="right"
            width="w-64"
            groups={[{ entries: section.pages.map((p) => ({ label: p.label, icon: icon(p), active: p.current, onSelect: () => onOpen(p) })) }]}
          />
        </li>
        {current && (
          <li className="flex items-center gap-1">
            <ChevronLeft className="w-3 h-3 text-slate-500" aria-hidden="true" />
            <span aria-current="page">{current.label}</span>
          </li>
        )}
      </ol>
    </nav>
  );
}
