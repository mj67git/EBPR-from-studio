import React from 'react';
import { ArrowDown, ArrowUp, Plus, RotateCcw, Split, Trash2 } from 'lucide-react';
import type {
  BprProduct,
  FixedPageKey,
  FixedPagesConfig,
  PrimaryWeighingItemConfig,
  SignatureBoxConfig,
  StageReconciliationRowConfig,
  TableFormMetaOverride,
} from '../types/bpr';
import {
  cloneSignatures,
  countFixedPageChanges,
  DEFAULT_COVER,
  DEFAULT_DEVIATION,
  DEFAULT_EFFICIENCY,
  DEFAULT_HEADER,
  DEFAULT_IN_PROCESS_ANALYSIS,
  DEFAULT_LABEL_VERIFICATION,
  DEFAULT_LINE_CLEARANCE,
  DEFAULT_PACKAGING_CONTROL,
  DEFAULT_PRIMARY_WEIGHING,
  DEFAULT_PRODUCT_RELEASE,
  DEFAULT_REQUEST_AND_TOC,
  DEFAULT_STAGE_RECONCILIATION,
  DEFAULT_TABLE_FORM_META,
  FIXED_PAGE_LABELS_FA,
  resetFixedPage,
  withFixedPagePatch,
} from '../domain/fixedPages';
import { FormCodeKey, formCodeOf } from '../domain/formCodes';
import { rowId } from '../domain/editorRows';
import { toPersianDigits } from '../utils/pagination';
import { RichTextField } from './ui/RichTextField';

type Update = (updater: (prev: BprProduct) => BprProduct) => void;

const PAGE_KEY_ORDER: FixedPageKey[] = [
  'cover',
  'requestAndToc',
  'bomMeta',
  'primaryWeighing',
  'lineClearance',
  'deviation',
  'packagingControl',
  'inProcessAnalysis',
  'labelVerification',
  'efficiency',
  'stageReconciliation',
  'reconciliationMeta',
  'weighingPackagingMeta',
  'mixedLotsMeta',
  'productRelease',
  'header',
];

export interface FixedPageEditorProps {
  product: BprProduct;
  selectedKey: FixedPageKey;
  onSelectKey: (key: FixedPageKey) => void;
  /** Typing edits: merged into one undo step */
  onChange: Update;
  /** Structural edits (add/remove/reorder): own undo step */
  onStep: Update;
  /** Undoable action with toast notification */
  onUndoable: (message: string, updater: (prev: BprProduct) => BprProduct) => void;
}

/**
 * Structured editor for all fixed BPR pages (Cover to Product Release + shared header and
 * table-form titles/signatures), shown exclusively inside the pre-save Word import editor.
 */
export function FixedPageEditor({
  product,
  selectedKey,
  onSelectKey,
  onChange,
  onStep,
  onUndoable,
}: FixedPageEditorProps) {
  const fp = product.fixedPages;
  const changes = countFixedPageChanges(fp, selectedKey);

  const patch = <K extends FixedPageKey>(
    key: K,
    next: Partial<NonNullable<FixedPagesConfig[K]>>,
    ownStep = false
  ) => {
    const run = ownStep ? onStep : onChange;
    run((prev) => ({
      ...prev,
      fixedPages: withFixedPagePatch(prev.fixedPages, key, next),
    }));
  };

  const handleReset = () => {
    onUndoable(`بخش «${FIXED_PAGE_LABELS_FA[selectedKey]}» به قالب استاندارد برگشت`, (prev) => ({
      ...prev,
      fixedPages: resetFixedPage(prev.fixedPages, selectedKey),
    }));
  };

  const formCodeField = (
    codeKey: FormCodeKey,
    value: string | undefined,
    onSet: (v: string | undefined) => void,
    label = 'کد فرم (اختیاری)'
  ) => (
    <label className="grid gap-1">
      <span className="font-semibold text-slate-700">{label}</span>
      <input
        type="text"
        dir="ltr"
        value={value ?? ''}
        placeholder={formCodeOf(product, codeKey)}
        onChange={(e) => onSet(e.target.value || undefined)}
        className="field h-9 font-mono-num text-end"
      />
    </label>
  );

  return (
    <div className="space-y-3 text-xs">
      {/* Page selector & status bar */}
      <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5 space-y-2">
        <label className="grid gap-1">
          <span className="font-semibold text-slate-700">صفحه یا بخش ثابت</span>
          <select
            className="field h-9 bg-white"
            value={selectedKey}
            onChange={(e) => onSelectKey(e.target.value as FixedPageKey)}
          >
            {PAGE_KEY_ORDER.map((k) => {
              const n = countFixedPageChanges(fp, k);
              return (
                <option key={k} value={k}>
                  {FIXED_PAGE_LABELS_FA[k]}
                  {n > 0 ? ` (${toPersianDigits(n)} تغییر)` : ''}
                </option>
              );
            })}
          </select>
        </label>
        <div className="flex flex-wrap items-center justify-between gap-2">
          {changes > 0 ? (
            <span className="chip chip-warning">دارای {toPersianDigits(changes)} تغییر نسبت به قالب استاندارد</span>
          ) : (
            <span className="chip chip-neutral">مطابق قالب استاندارد</span>
          )}
          {changes > 0 && (
            <button
              type="button"
              onClick={handleReset}
              className="btn btn-sm btn-ghost text-red-700 hover:bg-red-50"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              بازگشت به قالب استاندارد
            </button>
          )}
        </div>
      </div>

      {/* Section-specific structured form */}
      {selectedKey === 'header' && (
        <SectionCard title="سربرگ مشترک تمامی صفحات">
          <TextRow
            label="نام فارسی شرکت"
            value={fp?.header?.companyFa ?? DEFAULT_HEADER.companyFa}
            onChange={(companyFa) => patch('header', { companyFa })}
          />
          <TextRow
            label="نام انگلیسی شرکت"
            dir="ltr"
            value={fp?.header?.companyEn ?? DEFAULT_HEADER.companyEn}
            onChange={(companyEn) => patch('header', { companyEn })}
          />
          <TextRow
            label="عنوان فارسی صفحهٔ درخواست (صفحهٔ ۲)"
            value={fp?.header?.requestHeaderFa ?? DEFAULT_HEADER.requestHeaderFa}
            onChange={(requestHeaderFa) => patch('header', { requestHeaderFa })}
          />
          <TextRow
            label="عنوان انگلیسی صفحهٔ درخواست"
            dir="ltr"
            value={fp?.header?.requestHeaderEn ?? DEFAULT_HEADER.requestHeaderEn}
            onChange={(requestHeaderEn) => patch('header', { requestHeaderEn })}
          />
        </SectionCard>
      )}

      {selectedKey === 'cover' && (
        <SectionCard
          title="صفحهٔ جلد (صفحهٔ ۱)"
          hint="نام محصول و سایز بچ از تب «مشخصات محصول» خوانده می‌شود و شمارهٔ بچ هنگام صدور درج می‌گردد."
        >
          <TextRow
            label="عنوان اصلی انگلیسی"
            dir="ltr"
            value={fp?.cover?.mainTitleEn ?? DEFAULT_COVER.mainTitleEn}
            onChange={(mainTitleEn) => patch('cover', { mainTitleEn })}
          />
          <div className="grid grid-cols-2 gap-2">
            <TextRow
              label="برچسب نام فارسی"
              value={fp?.cover?.nameFaLabel ?? DEFAULT_COVER.nameFaLabel}
              onChange={(nameFaLabel) => patch('cover', { nameFaLabel })}
            />
            <TextRow
              label="برچسب نام انگلیسی"
              dir="ltr"
              value={fp?.cover?.nameEnLabel ?? DEFAULT_COVER.nameEnLabel}
              onChange={(nameEnLabel) => patch('cover', { nameEnLabel })}
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <TextRow
              label="برچسب سایز بچ"
              dir="ltr"
              value={fp?.cover?.batchSizeLabel ?? DEFAULT_COVER.batchSizeLabel}
              onChange={(batchSizeLabel) => patch('cover', { batchSizeLabel })}
            />
            <TextRow
              label="برچسب شمارهٔ بچ (اختیاری)"
              dir="ltr"
              placeholder={product.pelletRole === 'PRODUCTION' ? 'Lot No.' : 'Batch No.'}
              value={fp?.cover?.batchNoLabel ?? ''}
              onChange={(batchNoLabel) => patch('cover', { batchNoLabel })}
            />
          </div>
          <TextRow
            label="برچسب تاریخ صدور"
            dir="ltr"
            value={fp?.cover?.issueDateLabel ?? DEFAULT_COVER.issueDateLabel}
            onChange={(issueDateLabel) => patch('cover', { issueDateLabel })}
          />
          <div className="grid grid-cols-2 gap-2">
            <TextRow
              label="عنوان فارسی مجوز شروع"
              value={fp?.cover?.permissionTitleFa ?? DEFAULT_COVER.permissionTitleFa}
              onChange={(permissionTitleFa) => patch('cover', { permissionTitleFa })}
            />
            <TextRow
              label="عنوان انگلیسی مجوز شروع"
              dir="ltr"
              value={fp?.cover?.permissionTitleEn ?? DEFAULT_COVER.permissionTitleEn}
              onChange={(permissionTitleEn) => patch('cover', { permissionTitleEn })}
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <TextRow
              label="برچسب فارسی تاریخ و امضا"
              value={fp?.cover?.dateSignatureFa ?? DEFAULT_COVER.dateSignatureFa}
              onChange={(dateSignatureFa) => patch('cover', { dateSignatureFa })}
            />
            <TextRow
              label="برچسب انگلیسی تاریخ و امضا"
              dir="ltr"
              value={fp?.cover?.dateSignatureEn ?? DEFAULT_COVER.dateSignatureEn}
              onChange={(dateSignatureEn) => patch('cover', { dateSignatureEn })}
            />
          </div>
        </SectionCard>
      )}

      {selectedKey === 'requestAndToc' && (
        <>
          <SectionCard title="فرم درخواست بچ‌رکورد (نیمهٔ بالای صفحهٔ ۲)">
            {formCodeField('REQUEST', fp?.requestAndToc?.requestFormCode, (requestFormCode) =>
              patch('requestAndToc', { requestFormCode })
            , 'کد فرم درخواست (اختیاری)')}
            <TextRow
              label="توضیحات پیش‌فرض فرم درخواست"
              multiline
              value={fp?.requestAndToc?.defaultRemarks ?? DEFAULT_REQUEST_AND_TOC.defaultRemarks}
              onChange={(defaultRemarks) => patch('requestAndToc', { defaultRemarks })}
            />
            <div className="grid grid-cols-2 gap-2">
              <TextRow
                label="برچسب درخواست‌کننده"
                value={fp?.requestAndToc?.requesterLabel ?? DEFAULT_REQUEST_AND_TOC.requesterLabel}
                onChange={(requesterLabel) => patch('requestAndToc', { requesterLabel })}
              />
              <TextRow
                label="برچسب تأییدکننده"
                value={fp?.requestAndToc?.approverLabel ?? DEFAULT_REQUEST_AND_TOC.approverLabel}
                onChange={(approverLabel) => patch('requestAndToc', { approverLabel })}
              />
            </div>
          </SectionCard>

          <SectionCard
            title="چک‌لیست مدارک و فهرست مطالب (نیمهٔ پایین صفحهٔ ۲)"
            hint="شمارهٔ صفحات مدارک تولید به‌طور خودکار محاسبه می‌شود."
          >
            {formCodeField('CHECKLIST', fp?.requestAndToc?.checklistFormCode, (checklistFormCode) =>
              patch('requestAndToc', { checklistFormCode })
            , 'کد فرم چک‌لیست مدارک (اختیاری)')}
            <TextRow
              label="عنوان فارسی چک‌لیست"
              value={fp?.requestAndToc?.checklistTitleFa ?? DEFAULT_REQUEST_AND_TOC.checklistTitleFa}
              onChange={(checklistTitleFa) => patch('requestAndToc', { checklistTitleFa })}
            />
            <TextRow
              label="عنوان انگلیسی چک‌لیست"
              dir="ltr"
              value={fp?.requestAndToc?.checklistTitleEn ?? DEFAULT_REQUEST_AND_TOC.checklistTitleEn}
              onChange={(checklistTitleEn) => patch('requestAndToc', { checklistTitleEn })}
            />
            <div className="grid grid-cols-2 gap-2">
              <TextRow
                label="عنوان بخش ۱ (فارسی)"
                value={fp?.requestAndToc?.section1TitleFa ?? DEFAULT_REQUEST_AND_TOC.section1TitleFa}
                onChange={(section1TitleFa) => patch('requestAndToc', { section1TitleFa })}
              />
              <TextRow
                label="عنوان بخش ۱ (انگلیسی)"
                dir="ltr"
                value={fp?.requestAndToc?.section1TitleEn ?? DEFAULT_REQUEST_AND_TOC.section1TitleEn}
                onChange={(section1TitleEn) => patch('requestAndToc', { section1TitleEn })}
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <TextRow
                label="عنوان بخش ۲ (فارسی)"
                value={fp?.requestAndToc?.section2TitleFa ?? DEFAULT_REQUEST_AND_TOC.section2TitleFa}
                onChange={(section2TitleFa) => patch('requestAndToc', { section2TitleFa })}
              />
              <TextRow
                label="عنوان بخش ۲ (انگلیسی)"
                dir="ltr"
                value={fp?.requestAndToc?.section2TitleEn ?? DEFAULT_REQUEST_AND_TOC.section2TitleEn}
                onChange={(section2TitleEn) => patch('requestAndToc', { section2TitleEn })}
              />
            </div>
            <StringListEditor
              title="مدارک آنالیز (بخش ۲)"
              items={fp?.requestAndToc?.analysisDocs ?? DEFAULT_REQUEST_AND_TOC.analysisDocs}
              addLabel="افزودن مدرک آنالیز"
              onChange={(analysisDocs, own) => patch('requestAndToc', { analysisDocs }, own)}
            />
            <SignatureListEditor
              title="امضاهای پایین صفحه"
              signatures={fp?.requestAndToc?.signatures ?? cloneSignatures(DEFAULT_REQUEST_AND_TOC.signatures)}
              onChange={(signatures, own) => patch('requestAndToc', { signatures }, own)}
            />
          </SectionCard>
        </>
      )}

      {selectedKey === 'primaryWeighing' && (
        <SectionCard title="چک‌لیست توزین اولیه">
          {formCodeField('PRIMARY_WEIGHING', fp?.primaryWeighing?.formCode, (formCode) =>
            patch('primaryWeighing', { formCode })
          )}
          <TextRow
            label="عنوان فارسی"
            value={fp?.primaryWeighing?.titleFa ?? DEFAULT_PRIMARY_WEIGHING.titleFa}
            onChange={(titleFa) => patch('primaryWeighing', { titleFa })}
          />
          <TextRow
            label="عنوان انگلیسی"
            dir="ltr"
            value={fp?.primaryWeighing?.titleEn ?? DEFAULT_PRIMARY_WEIGHING.titleEn}
            onChange={(titleEn) => patch('primaryWeighing', { titleEn })}
          />
          <PrimaryWeighingItemsEditor
            items={fp?.primaryWeighing?.items ?? DEFAULT_PRIMARY_WEIGHING.items}
            onChange={(items, own) => patch('primaryWeighing', { items }, own)}
          />
          <TextRow
            label="برچسب توضیحات"
            value={fp?.primaryWeighing?.remarksLabel ?? DEFAULT_PRIMARY_WEIGHING.remarksLabel}
            onChange={(remarksLabel) => patch('primaryWeighing', { remarksLabel })}
          />
          <SignatureListEditor
            title="امضاهای پایین صفحه"
            signatures={fp?.primaryWeighing?.signatures ?? cloneSignatures(DEFAULT_PRIMARY_WEIGHING.signatures)}
            onChange={(signatures, own) => patch('primaryWeighing', { signatures }, own)}
          />
        </SectionCard>
      )}

      {selectedKey === 'lineClearance' && (
        <>
          <SectionCard title="پاکسازی خطوط و توزین ثانویه — سربرگ و بخش پاکسازی">
            {formCodeField('LINE_CLEARANCE', fp?.lineClearance?.formCode, (formCode) =>
              patch('lineClearance', { formCode })
            )}
            <TextRow
              label="عنوان فارسی"
              value={fp?.lineClearance?.titleFa ?? DEFAULT_LINE_CLEARANCE.titleFa}
              onChange={(titleFa) => patch('lineClearance', { titleFa })}
            />
            <TextRow
              label="عنوان انگلیسی"
              dir="ltr"
              value={fp?.lineClearance?.titleEn ?? DEFAULT_LINE_CLEARANCE.titleEn}
              onChange={(titleEn) => patch('lineClearance', { titleEn })}
            />
            <TextRow
              label="نام بخش پیش‌فرض (Section Name)"
              placeholder="مثلاً سنتز ۱"
              value={fp?.lineClearance?.defaultSectionName ?? DEFAULT_LINE_CLEARANCE.defaultSectionName}
              onChange={(defaultSectionName) => patch('lineClearance', { defaultSectionName })}
            />
            <TextRow
              label="عنوان جدول پاکسازی خطوط"
              value={fp?.lineClearance?.clearanceTitle ?? DEFAULT_LINE_CLEARANCE.clearanceTitle}
              onChange={(clearanceTitle) => patch('lineClearance', { clearanceTitle })}
            />
            <StringListEditor
              title="بندهای چک‌لیست پاکسازی خطوط"
              multiline
              items={fp?.lineClearance?.clearanceItems ?? DEFAULT_LINE_CLEARANCE.clearanceItems}
              addLabel="افزودن بند پاکسازی"
              onChange={(clearanceItems, own) => patch('lineClearance', { clearanceItems }, own)}
            />
            <SignatureListEditor
              title="امضاهای بخش پاکسازی"
              signatures={
                fp?.lineClearance?.clearanceSignatures ?? cloneSignatures(DEFAULT_LINE_CLEARANCE.clearanceSignatures)
              }
              onChange={(clearanceSignatures, own) => patch('lineClearance', { clearanceSignatures }, own)}
            />
          </SectionCard>

          <SectionCard title="بخش چک‌لیست توزین ثانویه">
            <TextRow
              label="عنوان جدول توزین ثانویه"
              value={fp?.lineClearance?.secondaryTitle ?? DEFAULT_LINE_CLEARANCE.secondaryTitle}
              onChange={(secondaryTitle) => patch('lineClearance', { secondaryTitle })}
            />
            <SecondaryWeighingItemsEditor
              items={fp?.lineClearance?.secondaryItems ?? DEFAULT_LINE_CLEARANCE.secondaryItems}
              onChange={(secondaryItems, own) => patch('lineClearance', { secondaryItems }, own)}
            />
            <SignatureListEditor
              title="امضاهای بخش توزین ثانویه"
              signatures={
                fp?.lineClearance?.secondarySignatures ?? cloneSignatures(DEFAULT_LINE_CLEARANCE.secondarySignatures)
              }
              onChange={(secondarySignatures, own) => patch('lineClearance', { secondarySignatures }, own)}
            />
          </SectionCard>
        </>
      )}

      {selectedKey === 'deviation' && (
        <SectionCard title="الصاق فرم انحراف و فرم توقف تولید">
          {formCodeField('DEVIATION', fp?.deviation?.formCode, (formCode) => patch('deviation', { formCode }))}
          <TextRow
            label="عنوان فارسی"
            value={fp?.deviation?.titleFa ?? DEFAULT_DEVIATION.titleFa}
            onChange={(titleFa) => patch('deviation', { titleFa })}
          />
          <TextRow
            label="عنوان انگلیسی"
            dir="ltr"
            value={fp?.deviation?.titleEn ?? DEFAULT_DEVIATION.titleEn}
            onChange={(titleEn) => patch('deviation', { titleEn })}
          />
          <TextRow
            label="متن راهنمای فارسی"
            multiline
            value={fp?.deviation?.instructionFa ?? DEFAULT_DEVIATION.instructionFa}
            onChange={(instructionFa) => patch('deviation', { instructionFa })}
          />
          <TextRow
            label="متن راهنمای انگلیسی"
            dir="ltr"
            multiline
            value={fp?.deviation?.instructionEn ?? DEFAULT_DEVIATION.instructionEn}
            onChange={(instructionEn) => patch('deviation', { instructionEn })}
          />
          <SignatureListEditor
            title="امضاهای پایین صفحه"
            signatures={fp?.deviation?.signatures ?? cloneSignatures(DEFAULT_DEVIATION.signatures)}
            onChange={(signatures, own) => patch('deviation', { signatures }, own)}
          />
        </SectionCard>
      )}

      {selectedKey === 'packagingControl' && (
        <>
          <SectionCard title="کنترل بسته‌بندی — بخش‌های ثابت و کنترل پیش از بسته‌بندی">
            {formCodeField('PACKAGING_CONTROL', fp?.packagingControl?.formCode, (formCode) =>
              patch('packagingControl', { formCode })
            )}
            <TextRow
              label="عنوان فارسی"
              value={fp?.packagingControl?.titleFa ?? DEFAULT_PACKAGING_CONTROL.titleFa}
              onChange={(titleFa) => patch('packagingControl', { titleFa })}
            />
            <TextRow
              label="عنوان انگلیسی"
              dir="ltr"
              value={fp?.packagingControl?.titleEn ?? DEFAULT_PACKAGING_CONTROL.titleEn}
              onChange={(titleEn) => patch('packagingControl', { titleEn })}
            />
            <TextRow
              label="تیتر کنترل پیش از بسته‌بندی"
              value={fp?.packagingControl?.preTitle ?? DEFAULT_PACKAGING_CONTROL.preTitle}
              onChange={(preTitle) => patch('packagingControl', { preTitle })}
            />
            <StringListEditor
              title="بندهای کنترل پیش از بسته‌بندی"
              items={fp?.packagingControl?.preChecks ?? DEFAULT_PACKAGING_CONTROL.preChecks}
              addLabel="افزودن بند کنترل"
              onChange={(preChecks, own) => patch('packagingControl', { preChecks }, own)}
            />
            <TextRow
              label="متن مجوز صدور لیبل (از {nameFa} و {batchNo} برای درج خودکار استفاده کنید)"
              multiline
              value={fp?.packagingControl?.permitText ?? DEFAULT_PACKAGING_CONTROL.permitText}
              onChange={(permitText) => patch('packagingControl', { permitText })}
            />
            <div className="grid grid-cols-2 gap-2">
              <TextRow
                label="سمت امضاکننده پیش از بسته‌بندی"
                value={fp?.packagingControl?.preSignerTitle ?? DEFAULT_PACKAGING_CONTROL.preSignerTitle}
                onChange={(preSignerTitle) => patch('packagingControl', { preSignerTitle })}
              />
              <TextRow
                label="زیرنویس امضا"
                value={fp?.packagingControl?.preSignerSub ?? DEFAULT_PACKAGING_CONTROL.preSignerSub}
                onChange={(preSignerSub) => patch('packagingControl', { preSignerSub })}
              />
            </div>
          </SectionCard>

          <SectionCard title="کنترل پس از بسته‌بندی و امضاها">
            <TextRow
              label="تیتر کنترل پس از بسته‌بندی"
              value={fp?.packagingControl?.postTitle ?? DEFAULT_PACKAGING_CONTROL.postTitle}
              onChange={(postTitle) => patch('packagingControl', { postTitle })}
            />
            <StringListEditor
              title="بندهای کنترل پس از بسته‌بندی"
              items={fp?.packagingControl?.postChecks ?? DEFAULT_PACKAGING_CONTROL.postChecks}
              addLabel="افزودن بند پس از بسته‌بندی"
              onChange={(postChecks, own) => patch('packagingControl', { postChecks }, own)}
            />
            <TextRow
              label="خط خلاصهٔ لیبل‌ها"
              multiline
              value={fp?.packagingControl?.labelSummaryLine ?? DEFAULT_PACKAGING_CONTROL.labelSummaryLine}
              onChange={(labelSummaryLine) => patch('packagingControl', { labelSummaryLine })}
            />
            <div className="grid grid-cols-2 gap-2">
              <TextRow
                label="سمت امضاکننده پس از بسته‌بندی"
                value={fp?.packagingControl?.postSignerTitle ?? DEFAULT_PACKAGING_CONTROL.postSignerTitle}
                onChange={(postSignerTitle) => patch('packagingControl', { postSignerTitle })}
              />
              <TextRow
                label="زیرنویس امضا"
                value={fp?.packagingControl?.postSignerSub ?? DEFAULT_PACKAGING_CONTROL.postSignerSub}
                onChange={(postSignerSub) => patch('packagingControl', { postSignerSub })}
              />
            </div>
            <SignatureListEditor
              title="امضاهای پایین صفحه"
              signatures={fp?.packagingControl?.signatures ?? cloneSignatures(DEFAULT_PACKAGING_CONTROL.signatures)}
              onChange={(signatures, own) => patch('packagingControl', { signatures }, own)}
            />
          </SectionCard>
        </>
      )}

      {selectedKey === 'inProcessAnalysis' && (
        <>
          <SectionCard title="ردیف‌های آزمایشات حین فرآیند (IPQC)">
            <p className="text-slate-600 leading-5">
              مراحل و نوع آزمایشاتی که در سند Word از پیش درج شده‌اند در جدول چاپ می‌شوند؛ ستون‌های نتیجه و امضا در زمان تولید تکمیل می‌گردند.
            </p>
            <IpqcRowsEditor product={product} onChange={onChange} onStep={onStep} />
          </SectionCard>

          <SectionCard title="عنوان، برچسب‌ها و امضاهای صفحهٔ IPQC">
            {formCodeField('IPQC', fp?.inProcessAnalysis?.formCode, (formCode) =>
              patch('inProcessAnalysis', { formCode })
            )}
            <TextRow
              label="عنوان فارسی"
              value={fp?.inProcessAnalysis?.titleFa ?? DEFAULT_IN_PROCESS_ANALYSIS.titleFa}
              onChange={(titleFa) => patch('inProcessAnalysis', { titleFa })}
            />
            <TextRow
              label="عنوان انگلیسی"
              dir="ltr"
              value={fp?.inProcessAnalysis?.titleEn ?? DEFAULT_IN_PROCESS_ANALYSIS.titleEn}
              onChange={(titleEn) => patch('inProcessAnalysis', { titleEn })}
            />
            <div className="grid grid-cols-2 gap-2">
              <TextRow
                label="برچسب نتیجه آزمایش"
                value={fp?.inProcessAnalysis?.testResultLabel ?? DEFAULT_IN_PROCESS_ANALYSIS.testResultLabel}
                onChange={(testResultLabel) => patch('inProcessAnalysis', { testResultLabel })}
              />
              <TextRow
                label="برچسب ملاحظات"
                value={fp?.inProcessAnalysis?.remarksLabel ?? DEFAULT_IN_PROCESS_ANALYSIS.remarksLabel}
                onChange={(remarksLabel) => patch('inProcessAnalysis', { remarksLabel })}
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <TextRow
                label="عنوان فارسی مهر آزمایشگاه"
                value={fp?.inProcessAnalysis?.stampTitleFa ?? DEFAULT_IN_PROCESS_ANALYSIS.stampTitleFa}
                onChange={(stampTitleFa) => patch('inProcessAnalysis', { stampTitleFa })}
              />
              <TextRow
                label="عنوان انگلیسی مهر"
                dir="ltr"
                value={fp?.inProcessAnalysis?.stampTitleEn ?? DEFAULT_IN_PROCESS_ANALYSIS.stampTitleEn}
                onChange={(stampTitleEn) => patch('inProcessAnalysis', { stampTitleEn })}
              />
            </div>
            <SignatureListEditor
              title="امضاهای پایین صفحه"
              signatures={fp?.inProcessAnalysis?.signatures ?? cloneSignatures(DEFAULT_IN_PROCESS_ANALYSIS.signatures)}
              onChange={(signatures, own) => patch('inProcessAnalysis', { signatures }, own)}
            />
          </SectionCard>
        </>
      )}

      {selectedKey === 'labelVerification' && (
        <SectionCard title="فرم تأیید مندرجات لیبل">
          {formCodeField('LABEL', fp?.labelVerification?.formCode, (formCode) =>
            patch('labelVerification', { formCode })
          )}
          <TextRow
            label="عنوان فارسی"
            value={fp?.labelVerification?.titleFa ?? DEFAULT_LABEL_VERIFICATION.titleFa}
            onChange={(titleFa) => patch('labelVerification', { titleFa })}
          />
          <TextRow
            label="عنوان انگلیسی"
            dir="ltr"
            value={fp?.labelVerification?.titleEn ?? DEFAULT_LABEL_VERIFICATION.titleEn}
            onChange={(titleEn) => patch('labelVerification', { titleEn })}
          />
          <TextRow
            label="متن فارسی محل الصاق"
            value={fp?.labelVerification?.areaTitleFa ?? DEFAULT_LABEL_VERIFICATION.areaTitleFa}
            onChange={(areaTitleFa) => patch('labelVerification', { areaTitleFa })}
          />
          <TextRow
            label="متن انگلیسی محل الصاق"
            dir="ltr"
            value={fp?.labelVerification?.areaTitleEn ?? DEFAULT_LABEL_VERIFICATION.areaTitleEn}
            onChange={(areaTitleEn) => patch('labelVerification', { areaTitleEn })}
          />
          <SignatureListEditor
            title="امضاهای پایین صفحه"
            signatures={fp?.labelVerification?.signatures ?? cloneSignatures(DEFAULT_LABEL_VERIFICATION.signatures)}
            onChange={(signatures, own) => patch('labelVerification', { signatures }, own)}
          />
        </SectionCard>
      )}

      {selectedKey === 'efficiency' && (
        <SectionCard title="راندمان و وضعیت نهایی محصول">
          {formCodeField('EFFICIENCY', fp?.efficiency?.formCode, (formCode) => patch('efficiency', { formCode }))}
          <TextRow
            label="عنوان فارسی"
            value={fp?.efficiency?.titleFa ?? DEFAULT_EFFICIENCY.titleFa}
            onChange={(titleFa) => patch('efficiency', { titleFa })}
          />
          <TextRow
            label="عنوان انگلیسی"
            dir="ltr"
            value={fp?.efficiency?.titleEn ?? DEFAULT_EFFICIENCY.titleEn}
            onChange={(titleEn) => patch('efficiency', { titleEn })}
          />
          <TextRow
            label="واحد وزن / مقدار (مثلاً کیلوگرم، گرم، لیتر)"
            value={fp?.efficiency?.amountUnit ?? DEFAULT_EFFICIENCY.amountUnit}
            onChange={(amountUnit) => patch('efficiency', { amountUnit })}
          />
          <div className="grid grid-cols-2 gap-2">
            <TextRow
              label="عنوان بخش محاسبات (فارسی)"
              value={fp?.efficiency?.calculationsTitleFa ?? DEFAULT_EFFICIENCY.calculationsTitleFa}
              onChange={(calculationsTitleFa) => patch('efficiency', { calculationsTitleFa })}
            />
            <TextRow
              label="عنوان بخش محاسبات (انگلیسی)"
              dir="ltr"
              value={fp?.efficiency?.calculationsTitleEn ?? DEFAULT_EFFICIENCY.calculationsTitleEn}
              onChange={(calculationsTitleEn) => patch('efficiency', { calculationsTitleEn })}
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <TextRow
              label="عنوان وضعیت نهایی (فارسی)"
              value={fp?.efficiency?.finalStatusTitleFa ?? DEFAULT_EFFICIENCY.finalStatusTitleFa}
              onChange={(finalStatusTitleFa) => patch('efficiency', { finalStatusTitleFa })}
            />
            <TextRow
              label="عنوان وضعیت نهایی (انگلیسی)"
              dir="ltr"
              value={fp?.efficiency?.finalStatusTitleEn ?? DEFAULT_EFFICIENCY.finalStatusTitleEn}
              onChange={(finalStatusTitleEn) => patch('efficiency', { finalStatusTitleEn })}
            />
          </div>
          <TextRow
            label="مقدمهٔ تعیین تکلیف (از {nameFa} و {batchNo} استفاده کنید)"
            multiline
            value={fp?.efficiency?.dispositionIntro ?? DEFAULT_EFFICIENCY.dispositionIntro}
            onChange={(dispositionIntro) => patch('efficiency', { dispositionIntro })}
          />
          <TextRow
            label="متن گزینهٔ تأیید نهایی"
            multiline
            value={fp?.efficiency?.approvedText ?? DEFAULT_EFFICIENCY.approvedText}
            onChange={(approvedText) => patch('efficiency', { approvedText })}
          />
          <div className="grid grid-cols-2 gap-2">
            <TextRow
              label="برچسب وزن تحویلی"
              value={fp?.efficiency?.deliveryWeightLabel ?? DEFAULT_EFFICIENCY.deliveryWeightLabel}
              onChange={(deliveryWeightLabel) => patch('efficiency', { deliveryWeightLabel })}
            />
            <TextRow
              label="برچسب تعداد بسته‌بندی"
              value={fp?.efficiency?.deliveryCountLabel ?? DEFAULT_EFFICIENCY.deliveryCountLabel}
              onChange={(deliveryCountLabel) => patch('efficiency', { deliveryCountLabel })}
            />
          </div>
          <div className="grid grid-cols-3 gap-2">
            <TextRow
              label="واحد تعداد بسته"
              value={fp?.efficiency?.deliveryCountUnit ?? DEFAULT_EFFICIENCY.deliveryCountUnit}
              onChange={(deliveryCountUnit) => patch('efficiency', { deliveryCountUnit })}
            />
            <TextRow
              label="برچسب نوع بسته"
              value={fp?.efficiency?.deliveryTypeLabel ?? DEFAULT_EFFICIENCY.deliveryTypeLabel}
              onChange={(deliveryTypeLabel) => patch('efficiency', { deliveryTypeLabel })}
            />
            <TextRow
              label="واحد نوع بسته"
              value={fp?.efficiency?.deliveryTypeUnit ?? DEFAULT_EFFICIENCY.deliveryTypeUnit}
              onChange={(deliveryTypeUnit) => patch('efficiency', { deliveryTypeUnit })}
            />
          </div>
          <TextRow
            label="متن گزینهٔ ادغامی (Blended)"
            multiline
            value={fp?.efficiency?.blendedText ?? DEFAULT_EFFICIENCY.blendedText}
            onChange={(blendedText) => patch('efficiency', { blendedText })}
          />
          <TextRow
            label="متن گزینهٔ ری‌پروسس (Reject)"
            value={fp?.efficiency?.rejectedText ?? DEFAULT_EFFICIENCY.rejectedText}
            onChange={(rejectedText) => patch('efficiency', { rejectedText })}
          />
          <TextRow
            label="متن گزینهٔ قرنطینه / بررسی بیشتر (Hold)"
            value={fp?.efficiency?.holdText ?? DEFAULT_EFFICIENCY.holdText}
            onChange={(holdText) => patch('efficiency', { holdText })}
          />
          <TextRow
            label="برچسب توضیحات"
            value={fp?.efficiency?.remarksLabel ?? DEFAULT_EFFICIENCY.remarksLabel}
            onChange={(remarksLabel) => patch('efficiency', { remarksLabel })}
          />
          <SignatureListEditor
            title="امضاهای پایین صفحه"
            signatures={fp?.efficiency?.signatures ?? cloneSignatures(DEFAULT_EFFICIENCY.signatures)}
            onChange={(signatures, own) => patch('efficiency', { signatures }, own)}
          />
        </SectionCard>
      )}

      {selectedKey === 'stageReconciliation' && (
        <SectionCard title="تطبیق مراحل تولید (پلت)">
          {formCodeField('STAGE_RECONCILIATION', fp?.stageReconciliation?.formCode, (formCode) =>
            patch('stageReconciliation', { formCode })
          )}
          <TextRow
            label="عنوان فارسی"
            value={fp?.stageReconciliation?.titleFa ?? DEFAULT_STAGE_RECONCILIATION.titleFa}
            onChange={(titleFa) => patch('stageReconciliation', { titleFa })}
          />
          <TextRow
            label="عنوان انگلیسی (اختیاری)"
            dir="ltr"
            value={fp?.stageReconciliation?.titleEn ?? DEFAULT_STAGE_RECONCILIATION.titleEn}
            onChange={(titleEn) => patch('stageReconciliation', { titleEn })}
          />
          <TextRow
            label="سرستون پارامترها"
            value={fp?.stageReconciliation?.paramHeader ?? DEFAULT_STAGE_RECONCILIATION.paramHeader}
            onChange={(paramHeader) => patch('stageReconciliation', { paramHeader })}
          />
          <StringListEditor
            title="سرستون‌های مراحل (تعداد ستون‌ها)"
            items={fp?.stageReconciliation?.stageHeaders ?? DEFAULT_STAGE_RECONCILIATION.stageHeaders}
            addLabel="افزودن ستون مرحله"
            onChange={(stageHeaders, own) => patch('stageReconciliation', { stageHeaders }, own)}
          />
          <StageRowsEditor
            rows={fp?.stageReconciliation?.rows ?? DEFAULT_STAGE_RECONCILIATION.rows}
            onChange={(rows, own) => patch('stageReconciliation', { rows }, own)}
          />
          <TextRow
            label="برچسب توضیحات"
            value={fp?.stageReconciliation?.remarksLabel ?? DEFAULT_STAGE_RECONCILIATION.remarksLabel}
            onChange={(remarksLabel) => patch('stageReconciliation', { remarksLabel })}
          />
          <SignatureListEditor
            title="امضاهای پایین صفحه"
            signatures={fp?.stageReconciliation?.signatures ?? cloneSignatures(DEFAULT_STAGE_RECONCILIATION.signatures)}
            onChange={(signatures, own) => patch('stageReconciliation', { signatures }, own)}
          />
        </SectionCard>
      )}

      {selectedKey === 'productRelease' && (
        <SectionCard title="فرم آزادسازی محصول (صفحهٔ پایانی)">
          {formCodeField('RELEASE', fp?.productRelease?.formCode, (formCode) => patch('productRelease', { formCode }))}
          <TextRow
            label="عنوان فارسی"
            value={fp?.productRelease?.titleFa ?? DEFAULT_PRODUCT_RELEASE.titleFa}
            onChange={(titleFa) => patch('productRelease', { titleFa })}
          />
          <TextRow
            label="عنوان انگلیسی"
            dir="ltr"
            value={fp?.productRelease?.titleEn ?? DEFAULT_PRODUCT_RELEASE.titleEn}
            onChange={(titleEn) => patch('productRelease', { titleEn })}
          />
          <TextRow
            label="زیرتیتر بررسی"
            value={fp?.productRelease?.subHeading ?? DEFAULT_PRODUCT_RELEASE.subHeading}
            onChange={(subHeading) => patch('productRelease', { subHeading })}
          />
          <StringListEditor
            title="عناوین جدول مدارک آزادسازی"
            dir="ltr"
            items={fp?.productRelease?.documents ?? DEFAULT_PRODUCT_RELEASE.documents}
            addLabel="افزودن ردیف مدرک"
            onChange={(documents, own) => patch('productRelease', { documents }, own)}
          />
          <TextRow
            label="متن تحویل به رگولاتوری (از {batchNo}، [ناقص] و [کامل] استفاده کنید)"
            multiline
            value={fp?.productRelease?.deliveryParagraph ?? DEFAULT_PRODUCT_RELEASE.deliveryParagraph}
            onChange={(deliveryParagraph) => patch('productRelease', { deliveryParagraph })}
          />
          <TextRow
            label="متن رفع نواقص و بایگانی (از {batchNo} استفاده کنید)"
            multiline
            value={fp?.productRelease?.defectClearanceParagraph ?? DEFAULT_PRODUCT_RELEASE.defectClearanceParagraph}
            onChange={(defectClearanceParagraph) => patch('productRelease', { defectClearanceParagraph })}
          />
          <SignatureListEditor
            title="امضاهای پایین صفحه"
            signatures={fp?.productRelease?.signatures ?? cloneSignatures(DEFAULT_PRODUCT_RELEASE.signatures)}
            onChange={(signatures, own) => patch('productRelease', { signatures }, own)}
          />
        </SectionCard>
      )}

      {(selectedKey === 'bomMeta' ||
        selectedKey === 'reconciliationMeta' ||
        selectedKey === 'weighingPackagingMeta' ||
        selectedKey === 'mixedLotsMeta') && (
        <TableFormMetaSection
          metaKey={selectedKey}
          product={product}
          override={fp?.[selectedKey]}
          onPatch={(next, own) => patch(selectedKey, next, own)}
        />
      )}
    </div>
  );
}

// --- Sub-editors -----------------------------------------------------------------------------

function SectionCard({
  title,
  hint,
  children,
}: {
  title: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-lg border border-slate-200 bg-white p-3 space-y-2.5">
      <div className="space-y-0.5 border-b border-slate-100 pb-1.5">
        <h3 className="font-bold text-slate-800">{title}</h3>
        {hint && <p className="text-slate-600 leading-5">{hint}</p>}
      </div>
      {children}
    </section>
  );
}

function TextRow({
  label,
  value,
  onChange,
  dir,
  multiline = false,
  placeholder,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  dir?: 'ltr' | 'rtl' | 'auto';
  multiline?: boolean;
  placeholder?: string;
}) {
  return (
    <label className="grid gap-1">
      <span className="font-semibold text-slate-700">{label}</span>
      {multiline ? (
        <textarea
          rows={3}
          dir={dir}
          value={value}
          placeholder={placeholder}
          onChange={(e) => onChange(e.target.value)}
          className="field py-1.5 leading-5 resize-y"
        />
      ) : (
        <input
          type="text"
          dir={dir}
          value={value}
          placeholder={placeholder}
          onChange={(e) => onChange(e.target.value)}
          className="field h-9"
        />
      )}
    </label>
  );
}

function StringListEditor({
  title,
  items,
  addLabel,
  onChange,
  dir,
  multiline = false,
}: {
  title: string;
  items: string[];
  addLabel: string;
  onChange: (next: string[], ownStep: boolean) => void;
  dir?: 'ltr' | 'rtl' | 'auto';
  multiline?: boolean;
}) {
  const move = (from: number, to: number) => {
    const next = [...items];
    const [row] = next.splice(from, 1);
    next.splice(to, 0, row);
    onChange(next, true);
  };
  return (
    <div className="space-y-1.5 pt-1">
      <div className="flex items-center justify-between gap-2">
        <span className="font-semibold text-slate-700">
          {title} ({toPersianDigits(items.length)})
        </span>
        <button
          type="button"
          onClick={() => onChange([...items, ''], true)}
          className="btn btn-sm btn-secondary h-7 px-2"
        >
          <Plus className="w-3.5 h-3.5" />
          {addLabel}
        </button>
      </div>
      <div className="space-y-1.5">
        {items.map((item, idx) => (
          <div key={idx} className="flex items-start gap-1.5">
            <span className="w-5 pt-2 text-center font-mono-num text-slate-500">{toPersianDigits(idx + 1)}</span>
            {multiline ? (
              <textarea
                rows={2}
                dir={dir}
                value={item}
                onChange={(e) => {
                  const next = [...items];
                  next[idx] = e.target.value;
                  onChange(next, false);
                }}
                className="field flex-1 py-1 leading-5 resize-y"
              />
            ) : (
              <input
                type="text"
                dir={dir}
                value={item}
                onChange={(e) => {
                  const next = [...items];
                  next[idx] = e.target.value;
                  onChange(next, false);
                }}
                className="field flex-1 h-8"
              />
            )}
            <div className="flex items-center gap-0.5 shrink-0 pt-0.5">
              <button
                type="button"
                disabled={idx === 0}
                onClick={() => move(idx, idx - 1)}
                className="btn btn-ghost btn-icon h-7 w-7"
                title="انتقال به بالا"
                aria-label="انتقال به بالا"
              >
                <ArrowUp className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                disabled={idx === items.length - 1}
                onClick={() => move(idx, idx + 1)}
                className="btn btn-ghost btn-icon h-7 w-7"
                title="انتقال به پایین"
                aria-label="انتقال به پایین"
              >
                <ArrowDown className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => onChange(items.filter((_, i) => i !== idx), true)}
                className="btn btn-ghost btn-icon h-7 w-7 hover:text-red-700"
                title="حذف"
                aria-label="حذف"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function PrimaryWeighingItemsEditor({
  items,
  onChange,
}: {
  items: PrimaryWeighingItemConfig[];
  onChange: (next: PrimaryWeighingItemConfig[], ownStep: boolean) => void;
}) {
  const move = (from: number, to: number) => {
    const next = [...items];
    const [row] = next.splice(from, 1);
    next.splice(to, 0, row);
    onChange(next, true);
  };
  return (
    <div className="space-y-2 pt-1">
      <div className="flex items-center justify-between gap-2">
        <span className="font-semibold text-slate-700">بندهای چک‌لیست ({toPersianDigits(items.length)})</span>
        <button
          type="button"
          onClick={() => onChange([...items, { text: '', hasProductionCheck: true }], true)}
          className="btn btn-sm btn-secondary h-7 px-2"
        >
          <Plus className="w-3.5 h-3.5" />
          افزودن بند
        </button>
      </div>
      <div className="space-y-2">
        {items.map((item, idx) => (
          <div key={idx} className="rounded-md border border-slate-200 bg-slate-50/70 p-2 space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono-num font-bold text-slate-600">بند {toPersianDigits(idx + 1)}</span>
              <div className="flex items-center gap-2">
                <label className="inline-flex items-center gap-1 text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={item.hasProductionCheck}
                    onChange={(e) => {
                      const next = items.map((it, i) =>
                        i === idx ? { ...it, hasProductionCheck: e.target.checked } : it
                      );
                      onChange(next, true);
                    }}
                  />
                  ستون تولید (بلی/خیر)
                </label>
                <button
                  type="button"
                  disabled={idx === 0}
                  onClick={() => move(idx, idx - 1)}
                  className="btn btn-ghost btn-icon h-6 w-6"
                  aria-label="بالا"
                >
                  <ArrowUp className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  disabled={idx === items.length - 1}
                  onClick={() => move(idx, idx + 1)}
                  className="btn btn-ghost btn-icon h-6 w-6"
                  aria-label="پایین"
                >
                  <ArrowDown className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => onChange(items.filter((_, i) => i !== idx), true)}
                  className="btn btn-ghost btn-icon h-6 w-6 hover:text-red-700"
                  aria-label="حذف"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
            <RichTextField
              value={item.text}
              onChange={(text) => {
                const next = items.map((it, i) => (i === idx ? { ...it, text } : it));
                onChange(next, false);
              }}
              ariaLabel={`متن بند ${toPersianDigits(idx + 1)}`}
            />
          </div>
        ))}
      </div>
    </div>
  );
}

function SecondaryWeighingItemsEditor({
  items,
  onChange,
}: {
  items: Array<string | string[]>;
  onChange: (next: Array<string | string[]>, ownStep: boolean) => void;
}) {
  const move = (from: number, to: number) => {
    const next = [...items];
    const [row] = next.splice(from, 1);
    next.splice(to, 0, row);
    onChange(next, true);
  };
  return (
    <div className="space-y-2 pt-1">
      <div className="flex items-center justify-between gap-2">
        <span className="font-semibold text-slate-700">بندهای توزین ثانویه ({toPersianDigits(items.length)})</span>
        <button
          type="button"
          onClick={() => onChange([...items, ''], true)}
          className="btn btn-sm btn-secondary h-7 px-2"
        >
          <Plus className="w-3.5 h-3.5" />
          افزودن بند
        </button>
      </div>
      <div className="space-y-2">
        {items.map((item, idx) => {
          const isPair = Array.isArray(item);
          const parts = isPair ? item : [item];
          return (
            <div key={idx} className="rounded-md border border-slate-200 bg-slate-50/70 p-2 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono-num font-bold text-slate-600">ردیف {toPersianDigits(idx + 1)}</span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => {
                      const next = [...items];
                      next[idx] = isPair ? parts[0] ?? '' : [parts[0] ?? '', ''];
                      onChange(next, true);
                    }}
                    className="btn btn-ghost btn-sm h-6 px-1.5"
                    title={isPair ? 'تبدیل به یک پرسش' : 'تقسیم به دو زیرپرسش با بلی/خیر جداگانه'}
                  >
                    <Split className="w-3 h-3" />
                    {isPair ? 'یک‌بخشی' : 'دوبخشی'}
                  </button>
                  <button
                    type="button"
                    disabled={idx === 0}
                    onClick={() => move(idx, idx - 1)}
                    className="btn btn-ghost btn-icon h-6 w-6"
                    aria-label="بالا"
                  >
                    <ArrowUp className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={idx === items.length - 1}
                    onClick={() => move(idx, idx + 1)}
                    className="btn btn-ghost btn-icon h-6 w-6"
                    aria-label="پایین"
                  >
                    <ArrowDown className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onChange(items.filter((_, i) => i !== idx), true)}
                    className="btn btn-ghost btn-icon h-6 w-6 hover:text-red-700"
                    aria-label="حذف"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
              {parts.map((text, pIdx) => (
                <textarea
                  key={pIdx}
                  rows={2}
                  value={text}
                  placeholder={isPair ? `زیرپرسش ${toPersianDigits(pIdx + 1)}` : 'متن بند چک‌لیست'}
                  onChange={(e) => {
                    const next = [...items];
                    if (isPair) {
                      const updated = [...parts];
                      updated[pIdx] = e.target.value;
                      next[idx] = updated;
                    } else {
                      next[idx] = e.target.value;
                    }
                    onChange(next, false);
                  }}
                  className="field w-full py-1 leading-5 resize-y bg-white"
                />
              ))}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function StageRowsEditor({
  rows,
  onChange,
}: {
  rows: StageReconciliationRowConfig[];
  onChange: (next: StageReconciliationRowConfig[], ownStep: boolean) => void;
}) {
  const move = (from: number, to: number) => {
    const next = [...rows];
    const [row] = next.splice(from, 1);
    next.splice(to, 0, row);
    onChange(next, true);
  };
  return (
    <div className="space-y-1.5 pt-1">
      <div className="flex items-center justify-between gap-2">
        <span className="font-semibold text-slate-700">ردیف‌های پارامتر ({toPersianDigits(rows.length)})</span>
        <button
          type="button"
          onClick={() => onChange([...rows, { label: '' }], true)}
          className="btn btn-sm btn-secondary h-7 px-2"
        >
          <Plus className="w-3.5 h-3.5" />
          افزودن ردیف
        </button>
      </div>
      <div className="space-y-1.5">
        {rows.map((row, idx) => (
          <div key={idx} className="rounded-md border border-slate-200 bg-slate-50/70 p-2 space-y-1">
            <div className="flex items-center gap-1">
              <input
                type="text"
                value={row.label}
                placeholder="نام پارامتر"
                onChange={(e) => {
                  const next = rows.map((r, i) => (i === idx ? { ...r, label: e.target.value } : r));
                  onChange(next, false);
                }}
                className="field flex-1 h-8 bg-white"
              />
              <button
                type="button"
                disabled={idx === 0}
                onClick={() => move(idx, idx - 1)}
                className="btn btn-ghost btn-icon h-7 w-7"
                aria-label="بالا"
              >
                <ArrowUp className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                disabled={idx === rows.length - 1}
                onClick={() => move(idx, idx + 1)}
                className="btn btn-ghost btn-icon h-7 w-7"
                aria-label="پایین"
              >
                <ArrowDown className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => onChange(rows.filter((_, i) => i !== idx), true)}
                className="btn btn-ghost btn-icon h-7 w-7 hover:text-red-700"
                aria-label="حذف"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
            <input
              type="text"
              value={row.sub ?? ''}
              placeholder="زیرنویس / فرمول (اختیاری)"
              onChange={(e) => {
                const sub = e.target.value || undefined;
                const next = rows.map((r, i) => (i === idx ? (sub ? { ...r, sub } : { label: r.label }) : r));
                onChange(next, false);
              }}
              className="field w-full h-7 bg-white"
            />
          </div>
        ))}
      </div>
    </div>
  );
}

function SignatureListEditor({
  title,
  signatures,
  onChange,
}: {
  title: string;
  signatures: SignatureBoxConfig[];
  onChange: (next: SignatureBoxConfig[], ownStep: boolean) => void;
}) {
  const move = (from: number, to: number) => {
    const next = [...signatures];
    const [row] = next.splice(from, 1);
    next.splice(to, 0, row);
    onChange(next, true);
  };
  return (
    <div className="space-y-1.5 pt-2 border-t border-slate-100">
      <div className="flex items-center justify-between gap-2">
        <span className="font-semibold text-slate-700">
          {title} ({toPersianDigits(signatures.length)})
        </span>
        <button
          type="button"
          onClick={() =>
            onChange(
              [...signatures, { label: '', subLabel: 'تاریخ و امضاء (Date & Signature):' }],
              true
            )
          }
          className="btn btn-sm btn-secondary h-7 px-2"
        >
          <Plus className="w-3.5 h-3.5" />
          افزودن باکس امضا
        </button>
      </div>
      <div className="space-y-1.5">
        {signatures.map((sig, idx) => (
          <div key={idx} className="rounded-md border border-slate-200 bg-slate-50/70 p-2 space-y-1.5">
            <div className="flex items-center justify-between gap-1">
              <span className="font-mono-num font-bold text-slate-600">امضای {toPersianDigits(idx + 1)}</span>
              <div className="flex items-center gap-0.5">
                <button
                  type="button"
                  disabled={idx === 0}
                  onClick={() => move(idx, idx - 1)}
                  className="btn btn-ghost btn-icon h-6 w-6"
                  aria-label="بالا"
                >
                  <ArrowUp className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  disabled={idx === signatures.length - 1}
                  onClick={() => move(idx, idx + 1)}
                  className="btn btn-ghost btn-icon h-6 w-6"
                  aria-label="پایین"
                >
                  <ArrowDown className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => onChange(signatures.filter((_, i) => i !== idx), true)}
                  className="btn btn-ghost btn-icon h-6 w-6 hover:text-red-700"
                  aria-label="حذف"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
            <input
              type="text"
              value={sig.label}
              placeholder="عنوان سمت / امضاکننده"
              onChange={(e) => {
                const next = signatures.map((s, i) => (i === idx ? { ...s, label: e.target.value } : s));
                onChange(next, false);
              }}
              className="field w-full h-8 bg-white"
            />
            <div className="grid grid-cols-2 gap-1.5">
              <input
                type="text"
                dir="ltr"
                value={sig.labelEn ?? ''}
                placeholder="English title (optional)"
                onChange={(e) => {
                  const labelEn = e.target.value || undefined;
                  const next = signatures.map((s, i) => {
                    if (i !== idx) return s;
                    const copy = { ...s };
                    if (labelEn) copy.labelEn = labelEn;
                    else delete copy.labelEn;
                    return copy;
                  });
                  onChange(next, false);
                }}
                className="field h-7 bg-white"
              />
              <input
                type="text"
                value={sig.subLabel ?? ''}
                placeholder="زیرنویس (تاریخ و امضاء)"
                onChange={(e) => {
                  const subLabel = e.target.value || undefined;
                  const next = signatures.map((s, i) => {
                    if (i !== idx) return s;
                    const copy = { ...s };
                    if (subLabel) copy.subLabel = subLabel;
                    else delete copy.subLabel;
                    return copy;
                  });
                  onChange(next, false);
                }}
                className="field h-7 bg-white"
              />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function IpqcRowsEditor({
  product,
  onChange,
  onStep,
}: {
  product: BprProduct;
  onChange: Update;
  onStep: Update;
}) {
  const rows = product.ipqcTests;
  const move = (from: number, to: number) =>
    onStep((prev) => {
      const next = [...prev.ipqcTests];
      const [row] = next.splice(from, 1);
      next.splice(to, 0, row);
      return { ...prev, ipqcTests: next };
    });

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <span className="font-semibold text-slate-700">تعداد ردیف‌ها: {toPersianDigits(rows.length)}</span>
        <button
          type="button"
          onClick={() =>
            onStep((prev) => ({
              ...prev,
              ipqcTests: [
                ...prev.ipqcTests,
                {
                  id: rowId('ipqc'),
                  operationStage: '',
                  testType: '',
                  requestNo: '',
                  results: '',
                  analyzer: '',
                  signature: '',
                },
              ],
            }))
          }
          className="btn btn-sm btn-secondary h-7 px-2"
        >
          <Plus className="w-3.5 h-3.5" />
          افزودن ردیف آزمایش
        </button>
      </div>
      <div className="space-y-1.5">
        {rows.map((row, idx) => (
          <div key={row.id} className="grid grid-cols-[1.5rem_1fr_1fr_auto] items-center gap-1.5">
            <span className="text-center font-mono-num text-slate-500">{toPersianDigits(idx + 1)}</span>
            <input
              type="text"
              value={row.operationStage}
              placeholder="مرحله عملیات"
              onChange={(e) =>
                onChange((prev) => ({
                  ...prev,
                  ipqcTests: prev.ipqcTests.map((r) =>
                    r.id === row.id ? { ...r, operationStage: e.target.value } : r
                  ),
                }))
              }
              className="field h-8"
              aria-label={`مرحله عملیات ردیف ${toPersianDigits(idx + 1)}`}
            />
            <input
              type="text"
              value={row.testType}
              placeholder="نوع آزمایش"
              onChange={(e) =>
                onChange((prev) => ({
                  ...prev,
                  ipqcTests: prev.ipqcTests.map((r) => (r.id === row.id ? { ...r, testType: e.target.value } : r)),
                }))
              }
              className="field h-8"
              aria-label={`نوع آزمایش ردیف ${toPersianDigits(idx + 1)}`}
            />
            <div className="flex items-center gap-0.5">
              <button
                type="button"
                disabled={idx === 0}
                onClick={() => move(idx, idx - 1)}
                className="btn btn-ghost btn-icon h-7 w-7"
                aria-label="بالا"
              >
                <ArrowUp className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                disabled={idx === rows.length - 1}
                onClick={() => move(idx, idx + 1)}
                className="btn btn-ghost btn-icon h-7 w-7"
                aria-label="پایین"
              >
                <ArrowDown className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                disabled={rows.length <= 1}
                onClick={() =>
                  onStep((prev) => ({
                    ...prev,
                    ipqcTests: prev.ipqcTests.filter((r) => r.id !== row.id),
                  }))
                }
                className="btn btn-ghost btn-icon h-7 w-7 hover:text-red-700"
                aria-label="حذف"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

const META_FORM_CODE_KEY: Record<
  'bomMeta' | 'reconciliationMeta' | 'weighingPackagingMeta' | 'mixedLotsMeta',
  FormCodeKey
> = {
  bomMeta: 'BOM',
  reconciliationMeta: 'RECONCILIATION',
  weighingPackagingMeta: 'WEIGHING_PACKAGING',
  mixedLotsMeta: 'MIXED_LOTS',
};

function TableFormMetaSection({
  metaKey,
  product,
  override,
  onPatch,
}: {
  metaKey: 'bomMeta' | 'reconciliationMeta' | 'weighingPackagingMeta' | 'mixedLotsMeta';
  product: BprProduct;
  override: TableFormMetaOverride | undefined;
  onPatch: (next: Partial<TableFormMetaOverride>, ownStep?: boolean) => void;
}) {
  const def = DEFAULT_TABLE_FORM_META[metaKey];
  const codeKey = META_FORM_CODE_KEY[metaKey];
  return (
    <SectionCard title={FIXED_PAGE_LABELS_FA[metaKey]}>
      <label className="grid gap-1">
        <span className="font-semibold text-slate-700">کد فرم (اختیاری)</span>
        <input
          type="text"
          dir="ltr"
          value={override?.formCode ?? ''}
          placeholder={formCodeOf(product, codeKey)}
          onChange={(e) => onPatch({ formCode: e.target.value || undefined })}
          className="field h-9 font-mono-num text-left"
        />
      </label>
      <TextRow
        label="عنوان فارسی فرم"
        value={override?.titleFa ?? def.titleFa}
        onChange={(titleFa) => onPatch({ titleFa })}
      />
      <TextRow
        label="عنوان انگلیسی فرم"
        dir="ltr"
        value={override?.titleEn ?? def.titleEn}
        onChange={(titleEn) => onPatch({ titleEn })}
      />
      {metaKey === 'reconciliationMeta' && (
        <>
          <TextRow
            label="فرمول ۱ (بازده)"
            value={override?.formula1 ?? def.formula1 ?? ''}
            onChange={(formula1) => onPatch({ formula1 })}
          />
          <TextRow
            label="فرمول ۲ (تطبیق بچ)"
            value={override?.formula2 ?? def.formula2 ?? ''}
            onChange={(formula2) => onPatch({ formula2 })}
          />
        </>
      )}
      {metaKey === 'weighingPackagingMeta' && (
        <TextRow
          label="برچسب توضیحات پایین جدول"
          value={override?.remarksLabel ?? def.remarksLabel ?? ''}
          onChange={(remarksLabel) => onPatch({ remarksLabel })}
        />
      )}
      <SignatureListEditor
        title="امضاهای پایین صفحه"
        signatures={override?.signatures ?? cloneSignatures(def.signatures)}
        onChange={(signatures, own) => onPatch({ signatures }, own)}
      />
    </SectionCard>
  );
}
