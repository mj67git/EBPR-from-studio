import React, { useCallback, useEffect, useState } from 'react';
import { AnimatePresence } from 'framer-motion';
import { BellRing, FileCode2, FileUp, Settings } from 'lucide-react';
import { api, ApiError } from '../api/client';
import type { FormCodeKey, SopReference } from '../domain/formCodes';
import type { QualityAlertDays } from '../domain/qualityAlerts';
import { FormCodesSetting } from './FormCodesSetting';
import { InitialLoadSetting } from './InitialLoadSetting';
import { QualityAlertSetting } from './QualityAlertSetting';
import { StageAlertSetting } from './StageAlertSetting';
import { SkeletonRows } from './ui/EmptyState';
import { ErrorNotice } from './ui/ErrorNotice';
import { PageHeader } from './ui/PageHeader';
import { Tabs } from './ui/Tabs';
import { KeptTabPanel, ViewPanel } from './ui/MotionPanel';

export type SettingsTab = 'FORM_CODES' | 'STAGE_ALERT' | 'INITIAL_LOAD';
const TABS: SettingsTab[] = ['FORM_CODES', 'STAGE_ALERT', 'INITIAL_LOAD'];

interface SettingsData {
  formCodes: Record<FormCodeKey, string>;
  sopReference: SopReference;
  stageAlertDays: number;
  qualityAlertDays: QualityAlertDays;
  initialLoadEnabled: boolean;
  initialLoadSince: { atIso: string; by: string } | null;
}

/**
 * System settings of the administrator, one tab per setting; every change is audited. The
 * settings are read once for all tabs, and every tab stays mounted, so a change not yet saved
 * on one tab is still there after looking at another. The tab is kept in the address (?tab=…).
 */
export function SettingsView({ tabParam, onTab, onChanged }: { tabParam?: string; onTab: (tab: string | null) => void; onChanged: () => void }) {
  const tab: SettingsTab = TABS.includes(tabParam as SettingsTab) ? (tabParam as SettingsTab) : 'FORM_CODES';
  const [data, setData] = useState<SettingsData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => {
    setError(null);
    api<SettingsData>('GET', '/settings')
      .then(setData)
      .catch((err) => setError(err instanceof ApiError ? err.message : 'خطا در دریافت تنظیمات.'));
  }, []);
  useEffect(load, [load]);
  /** A saved change: the app reloads what depends on it, and this page what it says (since when…) */
  const changed = () => {
    onChanged();
    api<SettingsData>('GET', '/settings').then(setData).catch(() => undefined);
  };

  return (
    <div className="page">
      <PageHeader
        title="تنظیمات سامانه"
        icon={Settings}
        description="تنظیماتی که بر همهٔ کاربران اثر دارد. هر تغییر با دلیل آن در سابقهٔ ممیزی ثبت می‌شود."
      />
      <Tabs
        label="بخش تنظیمات"
        value={tab}
        onChange={(t) => onTab(t === 'FORM_CODES' ? null : t)}
        items={[
          { id: 'FORM_CODES', label: 'کد فرم‌ها', icon: FileCode2 },
          { id: 'STAGE_ALERT', label: 'مهلت‌ها', icon: BellRing },
          { id: 'INITIAL_LOAD', label: 'ورود اولیه', icon: FileUp },
        ]}
      />
      <AnimatePresence mode="wait" initial={false}>
        {error ? (
          <ViewPanel key="error" panelKey="error">
            <ErrorNotice onRetry={load}>تنظیمات دریافت نشد. ({error})</ErrorNotice>
          </ViewPanel>
        ) : !data ? (
          <ViewPanel key="loading" panelKey="loading" className="card">
            <SkeletonRows rows={6} columns={2} />
          </ViewPanel>
        ) : (
          <ViewPanel key="loaded" panelKey="loaded">
            <KeptTabPanel active={tab === 'FORM_CODES'} ariaLabel="کد فرم‌ها">
              <FormCodesSetting initial={{ formCodes: data.formCodes, sopReference: data.sopReference }} onChanged={changed} />
            </KeptTabPanel>
            <KeptTabPanel active={tab === 'STAGE_ALERT'} ariaLabel="مهلت‌ها" className="space-y-4">
              <StageAlertSetting initial={data.stageAlertDays} onChanged={changed} />
              <QualityAlertSetting initial={data.qualityAlertDays} onChanged={changed} />
            </KeptTabPanel>
            <KeptTabPanel active={tab === 'INITIAL_LOAD'} ariaLabel="ورود اولیه">
              <InitialLoadSetting initial={data.initialLoadEnabled} since={data.initialLoadSince} onChanged={changed} />
            </KeptTabPanel>
          </ViewPanel>
        )}
      </AnimatePresence>
    </div>
  );
}
