import { describe, expect, it, vi } from 'vitest';
import { INITIAL_SEED } from '../data/seedProducts';
import type { Permission } from '../domain/permissions';
import type { BprProduct, MasterBatchRecord } from '../types/bpr';
import { documentActions, type DocumentOpeners } from './documentActions';

const cot = INITIAL_SEED.mbrs.find((m) => m.code === 'COT-01')!;
const batch0 = INITIAL_SEED.batches.find((b) => b.productId === cot.productId)!;
const ALL: Permission[] = ['mbr.edit', 'mbr.approve', 'batch.issue', 'batch.track', 'batch.edit', 'document.print', 'deviation.review', 'users.manage'];

const openers = (): DocumentOpeners =>
  Object.fromEntries(
    ['sign', 'returnCheck', 'qaReview', 'reprocess', 'rejectReprocess', 'blend', 'retention', 'header', 'reconcile', 'reprint', 'issue', 'derivedIssue', 'version', 'reason', 'discard', 'rename', 'moveLine', 'toggleHistory'].map((k) => [k, vi.fn()])
  ) as unknown as DocumentOpeners;

const issuance = (patch: Record<string, unknown> = {}) =>
  ({ loaded: true, printableReprint: null, original: null, inProduction: true, busy: null, copies: [], issued: [], openRequest: null, printReprint: vi.fn(), printOriginal: vi.fn(), ...patch }) as never;

const run = (o: { batch?: BprProduct; mbr?: MasterBatchRecord; can?: Permission[]; issuance?: never; fitted?: boolean; userId?: string; draftSaving?: boolean; draftProblems?: number }) => {
  const open = openers();
  const act = { approveReprocess: vi.fn(), submitMbr: vi.fn(), approveMbr: vi.fn() };
  const r = documentActions({
    batch: o.batch,
    mbr: o.mbr,
    mbrs: INITIAL_SEED.mbrs,
    batches: INITIAL_SEED.batches,
    issuance: o.issuance ?? issuance(),
    fitted: o.fitted ?? true,
    retention: null,
    user: { id: o.userId ?? 'u-me', roles: ['QA_OFFICER'] },
    can: (p) => (o.can ?? ALL).includes(p),
    draftSaving: o.draftSaving ?? false,
    draftProblems: o.draftProblems ?? 0,
    showMbrHistory: false,
    open,
    act,
  });
  return { ...r, open, act, labels: r.menuGroups.flatMap((g) => g.entries.map((e) => e.label)) };
};

describe('the next step of an MBR version', () => {
  it('sends a draft for QA approval with a signature, not while it is saving', () => {
    const draft = { ...cot, status: 'DRAFT' as const };
    const r = run({ mbr: draft });
    expect(r.primaryAction?.label).toBe('ارسال برای تأیید QA');
    r.primaryAction!.onClick();
    const request = (r.open.sign as ReturnType<typeof vi.fn>).mock.calls[0][0];
    expect(request.meaning).toContain(cot.code);
    void request.sign('pw');
    expect(r.act.submitMbr).toHaveBeenCalledWith(draft, 'pw');
    expect(run({ mbr: draft, draftSaving: true }).primaryAction?.disabled).toBe(true);
    // Not sent while the recipe has problems: the signature would be asked for nothing
    const incomplete = run({ mbr: draft, draftProblems: 3 }).primaryAction!;
    expect(incomplete.disabled).toBe(true);
    expect(incomplete.blockedReason).toBe('۳ مورد باید پیش از ارسال تکمیل شود');
    expect(r.labels).toContain('حذف پیش‌نویس');
  });

  it('issues a batch from a version in force, and a reprocess batch from a reprocess method', () => {
    const r = run({ mbr: cot });
    expect(r.primaryAction?.label).toBe('صدور بچ جدید');
    r.primaryAction!.onClick();
    expect(r.open.issue).toHaveBeenCalledWith(cot.id);
    const method = run({ mbr: { ...cot, reprocessOfProductId: 'p-x' } });
    expect(method.primaryAction?.label).toBe('صدور بچ ری‌پروسس');
    expect(run({ mbr: cot, can: ['mbr.edit'] }).primaryAction).toBeNull();
  });

  it('disables MBR approval for the submitter or when the submitter is unknown', () => {
    const submitted = { ...cot, status: 'IN_REVIEW' as const, history: [{ action: 'SUBMITTED' as const, atIso: '', by: 'کاربر', byUserId: 'u-me' }] };
    const own = run({ mbr: submitted });
    expect(own.primaryAction?.disabled).toBe(true);
    expect(own.primaryAction?.blockedReason).toContain('فرد مستقل');
    const unknown = run({ mbr: { ...submitted, history: [{ ...submitted.history[0], byUserId: undefined }] } });
    expect(unknown.primaryAction?.disabled).toBe(true);
    expect(unknown.primaryAction?.blockedReason).toContain('هویت ارسال‌کننده');
    expect(run({ mbr: submitted, userId: 'u-other' }).primaryAction?.disabled).toBe(false);
  });

  it('offers a new MBR version for name changes without direct rename', () => {
    expect(run({ mbr: cot }).labels).toEqual(expect.arrayContaining(['نسخه جدید MBR', 'انتقال به خط دیگر']));
    expect(run({ mbr: cot }).labels).not.toContain('اصلاح نام محصول');
    expect(run({ mbr: cot }).labels).not.toContain('حذف کامل بچ‌رکورد');
    expect(run({ mbr: cot, can: ['mbr.edit'] }).labels).not.toContain('حذف کامل بچ‌رکورد');
  });
});

describe('the next step of a batch', () => {
  const inProduction: BprProduct = { ...batch0, status: 'IN_PROGRESS', returnDateFa: undefined, archiveDateFa: undefined, reprocessApproval: undefined, qaReview: undefined, hasDeviation: false };

  it('prints the controlled copy once the pages fit', () => {
    const r = run({ batch: inProduction });
    expect(r.primaryAction?.label).toBe('صدور و چاپ نسخه کنترل‌شده');
    expect(r.primaryAction?.disabled).toBe(false);
    expect(run({ batch: inProduction, fitted: false }).primaryAction?.disabled).toBe(true);
  });

  it('takes the copy back once printed, and archives a returned batch', () => {
    const printed = run({ batch: inProduction, issuance: issuance({ original: { serial: 'C01' }, issued: [{ id: 'i1' }] }) });
    expect(printed.primaryAction?.label).toBe('تحویل و تطبیق بچ‌رکورد');
    const returned = run({ batch: { ...inProduction, status: 'COMPLETED_RETURNED', returnDateFa: '۱۴۰۵/۰۲/۰۴' }, issuance: issuance({ inProduction: false }) });
    expect(returned.primaryAction?.label).toBe('ثبت بایگانی');
    returned.primaryAction!.onClick();
    expect(returned.open.retention).toHaveBeenCalledWith('ARCHIVE');
  });

  it('keeps QR reconciliation available for copies left open by visual hand-over', () => {
    const returned = run({
      batch: { ...inProduction, status: 'COMPLETED_RETURNED', returnDateFa: '۱۴۰۵/۰۲/۰۴' },
      issuance: issuance({ inProduction: false, issued: [{ id: 'i1' }] }),
    });
    const action = returned.menuGroups.flatMap((group) => group.entries).find((entry) => entry.label === 'تطبیق نسخه‌های باز با بارکد');
    expect(action).toBeDefined();
    action?.onSelect();
    expect(returned.open.reconcile).toHaveBeenCalled();
  });

  it('lists concurrent archive and expiry tasks, reusing the existing dialogs and permissions', () => {
    const batch = { ...inProduction, status: 'COMPLETED_RETURNED' as const, expiryDateFa: '', returnDateFa: '۱۴۰۵/۰۲/۰۴' };
    const args = { batch, issuance: issuance({ inProduction: false }) };
    const r = run(args);
    expect(r.batchActions.map(a => a.label)).toEqual(['ثبت بایگانی', 'ثبت تاریخ انقضای محصول']);
    r.batchActions[1].onClick();
    expect(r.open.retention).toHaveBeenCalledWith('EXPIRY');
    expect(run({ ...args, can: [] }).batchActions).toEqual([]);
  });

  it('disables archive until the last printed copy has been reconciled', () => {
    const batch = { ...inProduction, status: 'COMPLETED_RETURNED' as const, returnDateFa: '۱۴۰۵/۰۲/۰۴' };
    const open = run({ batch, issuance: issuance({ inProduction: false, issued: [{ id: 'i1' }] }) });
    expect(open.primaryAction?.label).toBe('ثبت بایگانی');
    expect(open.primaryAction?.disabled).toBe(true);
    expect(open.primaryAction?.blockedReason).toContain('نسخه‌های چاپی باز');
    expect(run({ batch, issuance: issuance({ loaded: false }) }).primaryAction?.disabled).toBe(true);
    expect(run({ batch, issuance: issuance({ inProduction: false, copies: [{ status: 'PRINTING' }] }) }).primaryAction?.disabled).toBe(true);
    const closed = run({ batch, issuance: issuance({ inProduction: false }) });
    expect(closed.primaryAction?.disabled).toBe(false);
    closed.primaryAction?.onClick();
    expect(closed.open.retention).toHaveBeenCalledWith('ARCHIVE');
  });

  it('offers reprint approval only when eligible and keeps the return action available', () => {
    const args = (requestedByMe: boolean) => ({
      batch: inProduction, can: ['issuance.approve', 'batch.track'] as Permission[],
      issuance: issuance({ original: {}, issued: [{}], openRequest: { serial: 'C02', status: 'REQUESTED', requestedByMe } }),
    });
    expect(run(args(true)).batchActions.map(a => a.label)).toEqual(['تحویل و تطبیق بچ‌رکورد']);
    const r = run(args(false));
    r.batchActions[1].onClick();
    expect(r.open.sign).toHaveBeenCalledOnce();
  });

  it('reprocesses only a batch back from production or with a deviation: the entry says why it is off', () => {
    const entry = (b: BprProduct) => run({ batch: b }).menuGroups.flatMap((g) => g.entries).find((e) => e.label === 'صدور بچ ری‌پروسس')!;
    expect(entry(inProduction).disabled).toBe(true);
    expect(entry(inProduction).hint).toMatch(/برگشت‌داده‌شده یا دارای انحراف/);
    expect(entry({ ...inProduction, hasDeviation: true }).disabled).toBeFalsy();
    expect(entry({ ...inProduction, status: 'COMPLETED_RETURNED', returnDateFa: '۱۴۰۵/۰۲/۰۴' }).disabled).toBeFalsy();
  });

  it('lets someone other than the requester approve a pending reprocess', () => {
    const pending = { ...inProduction, reprocessApproval: { status: 'PENDING' as const, requestedByUserId: 'u-other', requestedBy: 'دیگری', requestedAtIso: '' } };
    const r = run({ batch: pending });
    expect(r.pendingReprocess?.id).toBe(pending.id);
    expect(r.primaryAction?.label).toBe('تأیید ری‌پروسس');
    expect(run({ batch: pending, userId: 'u-other' }).primaryAction).toBeNull();
    expect(r.labels).toContain('رد درخواست ری‌پروسس');
  });
});
