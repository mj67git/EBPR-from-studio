import type { ReportParams } from './reportParams';

export const savedViewKeys = {
  ledger: ['line', 'product', 'year', 'status', 'sort'],
  monitor: ['line', 'stage', 'sort', 'duration', 'outcome'],
} as const;

export type ViewScreen = keyof typeof savedViewKeys;
export interface SavedView {
  id: string;
  name: string;
  params: ReportParams;
  search: string;
}
