import type React from 'react';
import {
  Archive,
  ArrowRightLeft,
  Blend,
  CalendarClock,
  CheckCircle2,
  ClipboardCheck,
  CopyPlus,
  Edit3,
  FilePlus2,
  FileText,
  History,
  Printer,
  RotateCcw,
  Send,
  ShieldCheck,
  Trash2,
  Undo2,
} from 'lucide-react';
import type { MenuGroup } from '../components/ui/Menu';
import { awaitsArchive } from '../domain/batch';
import { blendMethodsFor } from '../domain/blend';
import { getPendingMbr, MBR_STATUS_LABELS_FA } from '../domain/mbr';
import { bypassesSegregation, type Permission, type Role } from '../domain/permissions';
import { isQaReviewPending, needsReprocessIssue } from '../domain/qaReview';
import { isReprocessPending, mayReprocess, nextReprocessBatchNo, reprocessMethodsFor, reprocessRootOf } from '../domain/reprocess';
import type { retentionOf } from '../domain/retention';
import type { useBatchIssuance } from '../hooks/useBatchIssuance';
import type { BprProduct, MasterBatchRecord } from '../types/bpr';
import { toPersianDigits } from '../utils/pagination';

/** The one next step for the open document, shown as the toolbar's primary button */
export type PrimaryAction = {
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  onClick: () => void;
  disabled?: boolean;
  busy?: boolean;
  hint?: string;
  /** Why it cannot be done yet, shown beside the button (a disabled button shows no tooltip) */
  blockedReason?: string;
};

/** The dialogs and screens an action opens */
export interface DocumentOpeners {
  sign: (request: { meaning: string; sign: (password: string) => Promise<unknown> }) => void;
  returnCheck: () => void;
  qaReview: () => void;
  reprocess: (batchId: string) => void;
  rejectReprocess: (batchId: string) => void;
  blend: (batchId: string) => void;
  retention: (kind: 'ARCHIVE' | 'EXPIRY' | 'DESTRUCTION') => void;
  header: () => void;
  reconcile: () => void;
  reprint: () => void;
  issue: (mbrId: string) => void;
  derivedIssue: (mbrId: string) => void;
  version: (mbrId: string) => void;
  reason: (kind: 'NEW_VERSION' | 'RETURN_TO_DRAFT') => void;
  discard: (mbrId: string) => void;
  rename: (mbrId: string) => void;
  moveLine: (mbrId: string) => void;
  toggleHistory: () => void;
}

/** What signs on the server */
export interface DocumentActs {
  approveReprocess: (batchId: string, password: string) => Promise<unknown>;
  /** Sends the draft for QA approval (and closes the editor) */
  submitMbr: (mbr: MasterBatchRecord, password: string) => Promise<unknown>;
  approveMbr: (mbr: MasterBatchRecord, password: string) => Promise<unknown>;
}

/**
 * What can be done with the open document: its one next step, as the toolbar's primary button,
 * and everything else, in the «⋯» menu. A batch (`batch`) or an MBR version (`mbr`) is open; the
 * user's permissions (`can`), the batch's controlled copies (`issuance`), whether the pages fit
 * (`fitted`) and its retention decide what is offered.
 */
export function documentActions({
  batch,
  mbr,
  mbrs,
  batches,
  issuance,
  fitted,
  retention: activeRetention,
  user,
  can,
  draftSaving,
  draftProblems,
  showMbrHistory,
  open,
  act,
}: {
  batch: BprProduct | undefined;
  mbr: MasterBatchRecord | undefined;
  mbrs: MasterBatchRecord[];
  batches: BprProduct[];
  issuance: ReturnType<typeof useBatchIssuance>;
  fitted: boolean;
  retention: ReturnType<typeof retentionOf> | null;
  user: { id: string; roles?: readonly Role[] } | null | undefined;
  can: (permission: Permission) => boolean;
  draftSaving: boolean;
  /** Problems of the open draft's recipe (`recipeProblems`), once its content is loaded */
  draftProblems: number;
  showMbrHistory: boolean;
  open: DocumentOpeners;
  act: DocumentActs;
}): { batchActions: PrimaryAction[]; primaryAction: PrimaryAction | null; menuGroups: MenuGroup[]; pendingReprocess: BprProduct | null } {
  const batchActions: PrimaryAction[] = [];
  let primaryAction: PrimaryAction | null = null;
  const pendingReprocess = batch && isReprocessPending(batch) ? batch : null;
  if (pendingReprocess) {
    // Nothing is printed before the QA manager approves the reprocess
    const mine = pendingReprocess.reprocessApproval?.requestedByUserId === user?.id;
    if (can('mbr.approve') && (!mine || bypassesSegregation(user?.roles))) {
      batchActions.push({
        label: 'تأیید ری‌پروسس',
        icon: CheckCircle2,
        hint: 'با امضای الکترونیکی',
        onClick: () =>
          open.sign({
            meaning: `تأیید صدور بچ ری‌پروسس ${pendingReprocess.batchNo} (بچ مادر ${pendingReprocess.parentBatchNo ?? '—'})`,
            sign: (password) => act.approveReprocess(pendingReprocess.id, password),
          }),
      });
    }
  } else if (batch && issuance.loaded) {
    const reprint = issuance.printableReprint;
    if (reprint && can('document.print')) {
      batchActions.push({
        label: `چاپ ${reprint.serial}`,
        icon: Printer,
        onClick: () => void issuance.printReprint(reprint),
        disabled: !fitted || issuance.busy !== null,
        busy: issuance.busy === 'print',
        hint: 'چاپ مجدد تأییدشده',
      });
    }
    if (!issuance.original && issuance.inProduction && can('document.print')) {
      batchActions.push({
        label: 'صدور و چاپ نسخه کنترل‌شده',
        icon: Printer,
        onClick: () => void issuance.printOriginal(),
        disabled: !fitted || issuance.busy !== null,
        busy: issuance.busy === 'original',
        hint: 'نسخه اصلی با سریال و کد QR روی هر صفحه؛ فقط یک‌بار چاپ می‌شود',
      });
    }
    if (issuance.issued.length > 0 && can('batch.track') && batch.status === 'IN_PROGRESS') {
      batchActions.push({
        label: 'تحویل و تطبیق بچ‌رکورد',
        icon: ClipboardCheck,
        onClick: () => open.returnCheck(),
        hint: 'بچ‌رکورد برگشتی از تولید: تطبیق چشمی، انحراف و راندمان',
      });
    }
  } else if (mbr) {
    if (mbr.status === 'DRAFT' && can('mbr.edit')) {
      primaryAction = {
        label: 'ارسال برای تأیید QA',
        icon: Send,
        disabled: !!mbr.summary || draftSaving || draftProblems > 0,
        hint: 'با امضای الکترونیکی',
        blockedReason: draftProblems > 0 ? `${toPersianDigits(draftProblems)} مورد باید پیش از ارسال تکمیل شود` : undefined,
        onClick: () =>
          open.sign({
            meaning: `ارسال MBR ${mbr.code} نسخه ${mbr.version} برای تأیید QA`,
            sign: (password) => act.submitMbr(mbr, password),
          }),
      };
    } else if (mbr.status === 'IN_REVIEW' && can('mbr.approve')) {
      const submittedById = [...mbr.history].reverse().find((entry) => entry.action === 'SUBMITTED')?.byUserId;
      const blockedReason = !submittedById
        ? 'هویت ارسال‌کننده قابل احراز نیست؛ نیازمند تصمیم QA'
        : submittedById === user?.id ? 'ارسال‌کننده نمی‌تواند نسخهٔ خودش را تأیید کند؛ فرد مستقل لازم است' : undefined;
      primaryAction = {
        label: 'تأیید و لازم‌الاجرا کردن',
        icon: CheckCircle2,
        disabled: !!mbr.summary || !!blockedReason,
        hint: 'با امضای الکترونیکی',
        blockedReason,
        onClick: () =>
          open.sign({
            meaning: `تأیید و لازم‌الاجرا کردن MBR ${mbr.code} نسخه ${mbr.version}`,
            sign: (password) => act.approveMbr(mbr, password),
          }),
      };
    } else if (mbr.status === 'EFFECTIVE' && can('batch.issue') && (mbr.reprocessOfProductId || mbr.blendOfProductId)) {
      primaryAction = {
        label: mbr.blendOfProductId ? 'صدور بچ مخلوطی' : 'صدور بچ ری‌پروسس',
        icon: mbr.blendOfProductId ? Blend : RotateCcw,
        onClick: () => open.derivedIssue(mbr.id),
      };
    } else if (mbr.status === 'EFFECTIVE' && can('batch.issue')) {
      primaryAction = { label: 'صدور بچ جدید', icon: CopyPlus, onClick: () => open.issue(mbr.id) };
    }
  }

  // A deviation or an out-of-range yield waits for the QA decision; a reprocess decision for its batch
  if (batch && !pendingReprocess) {
    const recordedByMe = !!batch.returnCheck?.byUserId && batch.returnCheck.byUserId === user?.id;
    if (isQaReviewPending(batch) && can('deviation.review') && (!recordedByMe || bypassesSegregation(user?.roles))) {
      batchActions.push({
        label: 'بررسی و تصمیم QA',
        icon: ShieldCheck,
        onClick: () => open.qaReview(),
        hint: 'انحراف / راندمان خارج از محدوده — با امضای الکترونیکی',
      });
    }
    if (needsReprocessIssue(batch) && can('batch.issue')) {
      batchActions.push({
        label: 'صدور بچ ری‌پروسس',
        icon: RotateCcw,
        onClick: () => open.reprocess(batch.id),
        hint: 'طبق تصمیم QA',
      });
    }
    if (awaitsArchive(batch) && can('batch.track')) {
      const archiveBlockedReason = !issuance.loaded
        ? 'در حال بررسی نسخه‌های چاپی؛ پس از بارگذاری دوباره تلاش کنید'
        : issuance.issued.length > 0 || issuance.copies.some((copy) => copy.status === 'PRINTING')
          ? 'تا تطبیق تمام نسخه‌های چاپی باز، بایگانی امکان‌پذیر نیست'
          : undefined;
      batchActions.push({
        label: 'ثبت بایگانی',
        icon: Archive,
        onClick: () => open.retention('ARCHIVE'),
        disabled: !!archiveBlockedReason,
        blockedReason: archiveBlockedReason,
        hint: archiveBlockedReason ?? (batch.expiryDateFa ? 'تاریخ بایگانی بچ‌رکورد برگشتی' : 'تاریخ بایگانی و تاریخ انقضای محصول'),
      });
    }
    if (activeRetention?.state === 'DUE' && can('batch.track')) {
      batchActions.push({
        label: 'ثبت امحا',
        icon: Trash2,
        onClick: () => open.retention('DESTRUCTION'),
        hint: `سررسید امحا ${activeRetention.dueDateFa} — با امضای الکترونیکی`,
      });
    }
  }

  if (batch) {
    primaryAction = batchActions[0] ?? null;
    if (!pendingReprocess && !batch.destruction) {
      const requested = issuance.openRequest;
      if (requested?.status === 'REQUESTED' && can('issuance.approve') && requested.requestedByMe === false) {
        batchActions.push({
          label: `تأیید چاپ مجدد ${requested.serial}`,
          icon: ShieldCheck,
          hint: requested.pages ? `صفحات ${requested.pages.join('، ')}` : 'کل سند',
          onClick: () => open.sign({
            meaning: `تأیید چاپ مجدد ${requested.serial}${requested.pages ? ` (صفحات ${requested.pages.join('، ')})` : ''} بچ ${batch.batchNo}`,
            sign: password => issuance.approveReprint(requested, password),
          }),
        });
      }
      if (batch.status !== 'IN_PROGRESS' && !batch.expiryDateFa && can('batch.track')) {
        batchActions.push({ label: 'ثبت تاریخ انقضای محصول', icon: CalendarClock, onClick: () => open.retention('EXPIRY') });
      }
    }
  }

  // Everything else that can be done with the open document
  const menuGroups: MenuGroup[] = [];
  if (batch) {
    menuGroups.push({
      entries: [
        ...(can('batch.edit') && batch.status === 'IN_PROGRESS'
          ? [{ label: 'اصلاح مشخصات بچ', icon: Edit3, onSelect: () => open.header() }]
          : []),
        ...(can('batch.issue') && !pendingReprocess
          ? [
              {
                label: 'صدور بچ ری‌پروسس',
                icon: RotateCcw,
                onSelect: () => open.reprocess(batch.id),
                // A batch still in production with no deviation is not reprocessed: the entry stays, off, saying why
                disabled: !mayReprocess(batch),
                hint: !mayReprocess(batch)
                  ? 'ری‌پروسس فقط برای بچ برگشت‌داده‌شده یا دارای انحراف'
                  : reprocessMethodsFor(mbrs, batch.productId).length === 0
                    ? 'روش ری‌پروسس این محصول هنوز تعریف نشده است'
                    : `شماره: ${nextReprocessBatchNo(reprocessRootOf(batch), batches)}`,
              },
            ]
          : []),
        ...(can('batch.issue') && !pendingReprocess
          ? [
              {
                label: 'صدور بچ مخلوطی',
                icon: Blend,
                onSelect: () => open.blend(batch.id),
                hint:
                  blendMethodsFor(mbrs, batch.productId).length === 0
                    ? 'روش مخلوطی این محصول هنوز تعریف نشده است'
                    : 'شماره و سایز طبق فرم تولید',
              },
            ]
          : []),
        ...(pendingReprocess && can('mbr.approve')
          ? [{ label: 'رد درخواست ری‌پروسس', icon: Trash2, onSelect: () => open.rejectReprocess(pendingReprocess.id), danger: true }]
          : []),
        ...(can('batch.track') && batch.status !== 'IN_PROGRESS' && !batch.destruction
          ? [
              {
                label: batch.expiryDateFa ? 'اصلاح تاریخ انقضای محصول' : 'ثبت تاریخ انقضای محصول',
                icon: CalendarClock,
                onSelect: () => open.retention('EXPIRY'),
                hint: 'سررسید امحا: یک سال پس از انقضا',
              },
            ]
          : []),
        ...(issuance.issued.length > 0 && can('batch.track')
          ? [
              {
                label: 'تطبیق نسخه‌های باز با بارکد',
                icon: ClipboardCheck,
                onSelect: () => open.reconcile(),
                hint: 'فقط نسخه‌هایی پس از دریافت همهٔ صفحات خود برگشت‌خورده ثبت می‌شوند',
              },
            ]
          : []),
        // A reprint replaces pages spoiled in production: before the return, once the original is
        // printed. Otherwise the item stays, disabled, saying why, so it is found where it is expected
        ...(issuance.loaded && can('document.print') && (!issuance.inProduction || issuance.issued.length === 0)
          ? [
              {
                label: 'درخواست چاپ مجدد',
                icon: RotateCcw,
                onSelect: () => undefined,
                disabled: true,
                hint: !issuance.inProduction
                  ? 'چاپ مجدد فقط تا پیش از ثبت برگشت بچ از تولید ممکن است'
                  : 'ابتدا نسخهٔ کنترل‌شدهٔ اصلی را چاپ کنید',
              },
            ]
          : []),
        ...(issuance.issued.length > 0 && issuance.inProduction && can('document.print')
          ? [
              {
                label: 'درخواست چاپ مجدد',
                icon: RotateCcw,
                onSelect: () => open.reprint(),
                disabled: !!issuance.openRequest,
                hint: issuance.openRequest ? 'یک درخواست چاپ مجدد باز وجود دارد' : undefined,
              },
            ]
          : []),
      ],
    });
  } else if (mbr) {
    const pending = getPendingMbr(mbrs, mbr.productId);
    menuGroups.push({
      entries: [
        ...((mbr.status === 'EFFECTIVE' || mbr.status === 'SUPERSEDED') && pending
          ? [
              {
                label: `رفتن به نسخه ${toPersianDigits(pending.version)} (${MBR_STATUS_LABELS_FA[pending.status]})`,
                icon: FileText,
                onSelect: () => open.version(pending.id),
                hint: 'نسخهٔ بعدی این محصول باز است؛ نسخهٔ جدید دیگری تا تأیید یا حذف آن باز نمی‌شود',
              },
            ]
          : (mbr.status === 'EFFECTIVE' || mbr.status === 'SUPERSEDED') && can('mbr.edit')
            ? [{ label: 'نسخه جدید MBR', icon: FilePlus2, onSelect: () => open.reason('NEW_VERSION') }]
            : []),
        ...(mbr.status === 'DRAFT' && can('mbr.edit')
          ? [{ label: 'حذف پیش‌نویس', icon: Trash2, onSelect: () => open.discard(mbr.id), danger: true }]
          : []),
        ...(mbr.status === 'IN_REVIEW' && can('mbr.approve')
          ? [{ label: 'برگشت به پیش‌نویس', icon: Undo2, onSelect: () => open.reason('RETURN_TO_DRAFT') }]
          : []),
        ...(can('users.manage')
          ? [
              { label: 'انتقال به خط دیگر', icon: ArrowRightLeft, onSelect: () => open.moveLine(mbr.id) },
            ]
          : []),
      ],
    });
    menuGroups.push({
      entries: [
        {
          label: `سابقه و امضاها (${toPersianDigits(mbr.history.length)})`,
          icon: History,
          onSelect: () => open.toggleHistory(),
          active: showMbrHistory,
        },
      ],
    });
  }

  return { batchActions, primaryAction, menuGroups, pendingReprocess };
}
