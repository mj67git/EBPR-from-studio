/**
 * Single source of truth for the default texts, checklists, and sign-offs of all fixed BPR pages,
 * plus sparse-override pruning and lookup helpers.
 *
 * When a page has no override in `product.fixedPages`, the page component renders its exact
 * standard layout without altering existing HTML snapshots.
 */
import {
  LINE_CLEARANCE_ITEMS,
  PRIMARY_WEIGHING_CHECKLIST_ITEMS,
  SECONDARY_WEIGHING_ITEMS,
} from '../data/mockProducts';
import type {
  BprPageType,
  BprProduct,
  CoverPageOverride,
  DeviationOverride,
  EfficiencyOverride,
  FixedHeaderOverride,
  FixedPageKey,
  FixedPagesConfig,
  InProcessAnalysisOverride,
  LabelVerificationOverride,
  LineClearanceOverride,
  PackagingControlOverride,
  PrimaryWeighingItemConfig,
  PrimaryWeighingOverride,
  ProductReleaseOverride,
  RequestAndTocOverride,
  SignatureBoxConfig,
  StageReconciliationOverride,
  StageReconciliationRowConfig,
  TableFormMetaOverride,
} from '../types/bpr';
import { FormCodeKey, formCodeOf } from './formCodes';

export const FIXED_PAGE_LABELS_FA: Record<FixedPageKey, string> = {
  header: 'سربرگ مشترک صفحات',
  cover: 'صفحهٔ جلد (صفحهٔ ۱)',
  requestAndToc: 'فرم درخواست و فهرست مدارک',
  primaryWeighing: 'چک‌لیست توزین اولیه',
  lineClearance: 'پاکسازی خطوط و توزین ثانویه',
  deviation: 'الصاق فرم انحراف و توقف تولید',
  packagingControl: 'کنترل بسته‌بندی (بخش‌های ثابت)',
  inProcessAnalysis: 'آزمایشات حین فرآیند (IPQC)',
  labelVerification: 'فرم تأیید مندرجات لیبل',
  efficiency: 'راندمان و وضعیت نهایی محصول',
  stageReconciliation: 'تطبیق مراحل تولید (پلت)',
  productRelease: 'فرم آزادسازی محصول (صفحهٔ پایانی)',
  bomMeta: 'سربرگ و امضاهای بچ شیت',
  reconciliationMeta: 'سربرگ و امضاهای تطبیق بچ',
  weighingPackagingMeta: 'سربرگ و امضاهای توزین و بسته‌بندی',
  mixedLotsMeta: 'سربرگ و امضاهای لات‌های مخلوطی',
};

export function pageTypeToFixedKey(pageType: BprPageType): FixedPageKey | null {
  switch (pageType) {
    case 'COVER':
      return 'cover';
    case 'REQUEST_AND_TOC':
      return 'requestAndToc';
    case 'PRIMARY_WEIGHING':
      return 'primaryWeighing';
    case 'LINE_CLEARANCE_SECONDARY_WEIGHING':
      return 'lineClearance';
    case 'DEVIATION_ATTACHMENT':
      return 'deviation';
    case 'PACKAGING_CONTROL':
      return 'packagingControl';
    case 'IN_PROCESS_ANALYSIS':
      return 'inProcessAnalysis';
    case 'LABEL_VERIFICATION':
      return 'labelVerification';
    case 'EFFICIENCY_AND_FINAL_STATUS':
      return 'efficiency';
    case 'STAGE_RECONCILIATION':
      return 'stageReconciliation';
    case 'PRODUCT_RELEASE':
      return 'productRelease';
    case 'BOM_SHEET':
      return 'bomMeta';
    case 'BATCH_RECONCILIATION':
      return 'reconciliationMeta';
    case 'WEIGHING_AND_PACKAGING':
      return 'weighingPackagingMeta';
    case 'MIXED_LOTS':
      return 'mixedLotsMeta';
    default:
      return null;
  }
}

export function fixedKeyToPageType(key: FixedPageKey): BprPageType | null {
  switch (key) {
    case 'cover':
      return 'COVER';
    case 'requestAndToc':
      return 'REQUEST_AND_TOC';
    case 'primaryWeighing':
      return 'PRIMARY_WEIGHING';
    case 'lineClearance':
      return 'LINE_CLEARANCE_SECONDARY_WEIGHING';
    case 'deviation':
      return 'DEVIATION_ATTACHMENT';
    case 'packagingControl':
      return 'PACKAGING_CONTROL';
    case 'inProcessAnalysis':
      return 'IN_PROCESS_ANALYSIS';
    case 'labelVerification':
      return 'LABEL_VERIFICATION';
    case 'efficiency':
      return 'EFFICIENCY_AND_FINAL_STATUS';
    case 'stageReconciliation':
      return 'STAGE_RECONCILIATION';
    case 'productRelease':
      return 'PRODUCT_RELEASE';
    case 'bomMeta':
      return 'BOM_SHEET';
    case 'reconciliationMeta':
      return 'BATCH_RECONCILIATION';
    case 'weighingPackagingMeta':
      return 'WEIGHING_AND_PACKAGING';
    case 'mixedLotsMeta':
      return 'MIXED_LOTS';
    default:
      return null;
  }
}

// --- Standard defaults for every fixed page --------------------------------------------------

export const DEFAULT_HEADER: Required<FixedHeaderOverride> = {
  companyFa: 'شرکت تولید مواد اولیه داروپخش (تماد)',
  companyEn: 'TEMAD Active Pharmaceutical Ingredients Co.',
  requestHeaderFa: 'فرم درخواست بچ رکورد',
  requestHeaderEn: '(BPR Request Form)',
};

export const DEFAULT_COVER: Required<CoverPageOverride> = {
  mainTitleEn: 'BATCH PRODUCTION RECORD (BPR)',
  nameFaLabel: 'نام محصول:',
  nameEnLabel: 'Product Name:',
  batchSizeLabel: 'Batch Size:',
  batchNoLabel: '',
  issueDateLabel: 'Issue Date:',
  permissionTitleFa: 'مجوز شروع ساخت',
  permissionTitleEn: '(Permission For Manufacture Start)',
  dateSignatureFa: 'تاریخ و امضاء',
  dateSignatureEn: '(Date & Signature)',
};

export const DEFAULT_REQUEST_AND_TOC: Required<Omit<RequestAndTocOverride, 'requestFormCode' | 'checklistFormCode'>> = {
  defaultRemarks: '',
  requesterLabel: 'درخواست کننده:',
  approverLabel: 'تایید کننده:',
  checklistTitleFa: 'عنوان: چک لیست مدارک تولید و آزمایشگاه',
  checklistTitleEn: '(Production & Laboratory Documents Checklist)',
  section1TitleFa: 'مدارک تولید',
  section1TitleEn: '(Production Documents)',
  section2TitleFa: 'مدارک آنالیز',
  section2TitleEn: '(Analysis Documents)',
  analysisDocs: [
    'آزمایش های حین فرآیند تولید',
    'نتایج آنالیز های فیزیکی و شیمیایی',
    'نتایج آنالیز میکروبی',
  ],
  signatures: [
    { label: 'رئیس رگولاتوری', labelEn: '(Regulatory Chief):', subLabel: 'تاریخ و امضا (Date & Signature):' },
    { label: 'مدیر کنترل کیفیت', labelEn: '(QC Manager):', subLabel: 'تاریخ و امضا (Date & Signature):' },
  ],
};

export const DEFAULT_PRIMARY_WEIGHING_ITEMS: PrimaryWeighingItemConfig[] = PRIMARY_WEIGHING_CHECKLIST_ITEMS.map(
  ({ text, hasProductionCheck }) => ({ text, hasProductionCheck })
);

export const DEFAULT_PRIMARY_WEIGHING: Required<Omit<PrimaryWeighingOverride, 'formCode'>> = {
  titleFa: 'عنوان: چک لیست توزین اولیه',
  titleEn: '(Primary Weighing Checklist)',
  items: DEFAULT_PRIMARY_WEIGHING_ITEMS,
  remarksLabel: 'توضیحات (Remarks):',
  signatures: [
    { label: 'نام نماینده انبار (Warehouse Representative Name):', subLabel: 'تاریخ و امضاء (Date & Signature):' },
    { label: 'نام نماینده تولید (Production Representative Name):', subLabel: 'تاریخ و امضاء (Date & Signature):' },
    { label: 'نام نماینده IPQC (IPQC Representative Name):', subLabel: 'تاریخ و امضاء (Date & Signature):' },
  ],
};

export const DEFAULT_LINE_CLEARANCE: Required<Omit<LineClearanceOverride, 'formCode'>> = {
  titleFa: 'عنوان: چک لیست پاکسازی خطوط و انجام توزین ثانویه',
  titleEn: '(Secondary Weighing Lines Cleaning and Secondary Weighing Performing Checklist)',
  defaultSectionName: '',
  clearanceTitle: 'چک لیست پاکسازی خطوط (Line Clearance Checklist)',
  clearanceItems: [...LINE_CLEARANCE_ITEMS],
  clearanceSignatures: [
    { label: 'نام و امضاء سرپرست بخش (Name & Signature of the Head):' },
    { label: 'نام و امضاء نماینده IPQC (Name & Signature of the IPQC Representative):' },
  ],
  secondaryTitle: 'چک لیست توزین ثانویه (Secondary Weighing Checklist)',
  secondaryItems: SECONDARY_WEIGHING_ITEMS.map((item) => (Array.isArray(item) ? [...item] : item)),
  secondarySignatures: [
    { label: 'نام و امضاء سرپرست بخش (Name & Signature of the Head):' },
    { label: 'نام و امضاء نماینده IPQC (Name & Signature of the IPQC Representative):' },
  ],
};

export const DEFAULT_DEVIATION: Required<Omit<DeviationOverride, 'formCode'>> = {
  titleFa: 'عنوان: الصاق فرم انحراف و فرم توقف تولید',
  titleEn: '(Production Deviation Form & Production Stop Form Attachment)',
  instructionFa: 'در صورت وجود انحراف و یا توقف در فرآیند تولید، فرم های مربوطه را به این صفحه پیوست کنید.',
  instructionEn: '(In case of deviation or stop in the production process, attach the related forms to this page)',
  signatures: [
    { label: 'امضاء مدیر تولید (Signature of the Production Manager):', subLabel: 'تاریخ (Date):' },
    { label: 'امضاء مدیر کنترل کیفیت (Signature of the QC Manager):', subLabel: 'تاریخ (Date):' },
    { label: 'امضاء مدیر برنامه ریزی و انبار ها (Planning & Warehouses Manager Signature):', subLabel: 'تاریخ (Date):' },
    { label: 'امضاء مدیر تضمین کیفیت (Signature of the QA Manager):', subLabel: 'تاریخ (Date):' },
    { label: 'امضاء مسئول فنی (Qualified Person Signature):', subLabel: 'تاریخ (Date):' },
  ],
};

export const DEFAULT_PRE_PACKAGING_CHECKS: string[] = [
  '۱) نظافت و تمیزی وسایل بسته بندی هنگام ورود به بخش',
  '۲) نظافت و تمیزی بخش بسته بندی و محل نگهداری ظروف',
  '۳) بررسی آماده سازی ظروف بسته بندی',
  '۴) شرایط محیطی بخش بسته بندی (نظافت، دما، رطوبت و ...)',
  '۵) کنترل کالیبراسیون ترازو',
  '۶) بررسی مجوز تاییدیه کیفیت آزمایشگاه (میکروبی و شیمیایی)',
];

export const DEFAULT_POST_PACKAGING_CHECKS: string[] = [
  '۱) نظافت و تمیزی جدار خارجی ظروف بسته بندی و کنترل وزن آنها',
  '۲) الصاق مناسب لیبل و هلوگرام و پلمپ درب ظروف بسته بندی',
  '۳) اجرای صحیح روش استاندارد کاری بسته بندی',
];

export const DEFAULT_PACKAGING_CONTROL: Required<Omit<PackagingControlOverride, 'formCode'>> = {
  titleFa: 'عنوان: کنترل بسته بندی',
  titleEn: '(Packaging Control)',
  preTitle: 'کنترل پیش از بسته بندی :',
  preChecks: [...DEFAULT_PRE_PACKAGING_CHECKS],
  permitText:
    'با کنترل موارد فوق، تعداد ............................ عدد لیبل تایید محصول {nameFa} بهمراه ............................ هلوگرام تحویل نماینده تولید گردید و مجوز بسته بندی سری ساخت به شماره {batchNo} صادر گردید.',
  preSignerTitle: 'مسئول بسته بندی',
  preSignerSub: 'تاریخ / امضاء',
  postTitle: 'کنترل پس از بسته بندی :',
  postChecks: [...DEFAULT_POST_PACKAGING_CHECKS],
  labelSummaryLine:
    '۴) لیبل مورد استفاده : .................. عدد   لیبل ضایع شده : .................. عدد   لیبل عودت داده شده : .................. عدد',
  postSignerTitle: 'اپراتور بسته بندی',
  postSignerSub: 'تاریخ / امضاء',
  signatures: [
    { label: 'رئیس/ کارشناس تولید (Production Chief/ Expert):', subLabel: 'تاریخ/ امضاء (Date & Signature)' },
    { label: 'رئیس IPQC (IPQC Chief):', subLabel: 'تاریخ/ امضاء (Date & Signature)' },
    { label: 'مدیر تولید (Production Manager):', subLabel: 'تاریخ/ امضاء (Date & Signature)' },
  ],
};

export const DEFAULT_IN_PROCESS_ANALYSIS: Required<Omit<InProcessAnalysisOverride, 'formCode'>> = {
  titleFa: 'عنوان: آزمایشات حین فرآیند',
  titleEn: '(In Process Analysis)',
  testResultLabel: 'نتیجه آزمایش (Test Result):',
  remarksLabel: 'ملاحظات (Remarks):',
  stampTitleFa: 'مهر آزمایشگاه',
  stampTitleEn: '(Laboratory Stamp)',
  signatures: [
    { label: 'مدیر کنترل کیفیت (QC Manager):', subLabel: 'تاریخ/ امضاء (Date & Signature):' },
    { label: 'مسئول فنی (Qualified Person):', subLabel: 'تاریخ/ امضاء (Date & Signature):' },
  ],
};

export const DEFAULT_LABEL_VERIFICATION: Required<Omit<LabelVerificationOverride, 'formCode'>> = {
  titleFa: 'عنوان: فرم تایید مندرجات لیبل',
  titleEn: '(Label Verification Form)',
  areaTitleFa: 'محل الصاق نمونه لیبل',
  areaTitleEn: '(Sticking Area for Label Sample)',
  signatures: [
    { label: 'نام و امضاء رییس بخش:', labelEn: '(Name & Signature of the Department Chief)', subLabel: 'تاریخ (Date):' },
    { label: 'نام و امضاء رییس IPQC:', labelEn: '(Name & Signature of the IPQC Chief)', subLabel: 'تاریخ (Date):' },
  ],
};

export const DEFAULT_EFFICIENCY: Required<Omit<EfficiencyOverride, 'formCode'>> = {
  titleFa: 'عنوان: راندمان و وضعیت نهایی محصول',
  titleEn: '(Process Efficiency & Condition of the Product)',
  amountUnit: 'کیلوگرم',
  calculationsTitleFa: 'محل انجام محاسبات',
  calculationsTitleEn: '(Calculations)',
  finalStatusTitleFa: 'وضعیت نهایی محصول',
  finalStatusTitleEn: '(Product Final Conditions)',
  dispositionIntro:
    'بچ محصول {nameFa} به شماره {batchNo} در تاریخ .................................... با اعلام نظر آزمایشگاه کنترل کیفیت:',
  approvedText: 'تایید نهایی شد و در تاریخ ........................................ تحویل انبار محصول گردید.',
  deliveryWeightLabel: 'وزن تحویلی به انبار:',
  deliveryCountLabel: 'تعداد بسته بندی:',
  deliveryCountUnit: 'بشکه',
  deliveryTypeLabel: 'نوع بسته بندی:',
  deliveryTypeUnit: 'کیلوگرمی',
  blendedText: 'تایید شد و جهت رسیدن به بچ سایز مورد نظر در فرآیند ادغامی مورد استفاده قرار می گیرد.',
  rejectedText: 'مورد تایید واقع نشد (Reject) و ری پروسس می گردد.',
  holdText: 'مورد تایید واقع نشد (Hold) ، نیاز به بررسی بیشتر دارد.',
  remarksLabel: 'توضیحات:',
  signatures: [
    { label: 'رئیس تولید (Production Chief):', subLabel: 'تاریخ/ امضاء (Date & Signature)' },
    { label: 'مدیر تولید (Production Manager):', subLabel: 'تاریخ/ امضاء (Date & Signature)' },
  ],
};

export const DEFAULT_STAGE_RECONCILIATION_ROWS: StageReconciliationRowConfig[] = [
  { label: 'تاریخ / ساعت شروع (Date & Time of Starting)' },
  { label: 'تاریخ / ساعت پایان (Date & Time of Ending)' },
  { label: 'مقدار تئوری (M) (Theoritical Value of M)', sub: '(بر اساس بچ شیت)' },
  { label: 'مقدار خروجی (V) (Delivered Amount of V)' },
  { label: 'بازده نهایی (Final Effciency)', sub: '(V/M)×100' },
  { label: 'نام و امضا کارشناس تولید (Production Expert Name & Signature)' },
];

export const DEFAULT_STAGE_RECONCILIATION: Required<Omit<StageReconciliationOverride, 'formCode'>> = {
  titleFa: 'عنوان: فرم Batch Reconciliation مراحل مختلف تولید',
  titleEn: '',
  paramHeader: 'پارامتر های کنترلی',
  stageHeaders: ['الک و بسته بندی (Sieving & Packaging)', '', '', '', '', ''],
  rows: DEFAULT_STAGE_RECONCILIATION_ROWS,
  remarksLabel: 'توضیحات (Remarks):',
  signatures: [
    { label: 'نام رئیس تولید', labelEn: '(Production Chief Name):', subLabel: 'تاریخ و امضا (Date & Signature):' },
    { label: 'نام مدیر تولید', labelEn: '(Production Manager Name):', subLabel: 'تاریخ و امضا (Date & Signature):' },
  ],
};

export const DEFAULT_PRODUCT_RELEASE: Required<Omit<ProductReleaseOverride, 'formCode'>> = {
  titleFa: 'عنوان: فرم آزادسازی محصول',
  titleEn: '(Product Release Form)',
  subHeading: 'بررسی و کنترل بچ رکورد:',
  documents: ['Production Documents', 'Analysis Documents', 'Packing/ Reconciliation Sheet', 'Release Stamp'],
  deliveryParagraph:
    'بچ رکورد تکمیل شده مربوط به شماره سری ساخت {batchNo} در تاریخ ............................................... به واحد رگولاتوری تحویل و پس از کنترل و بررسی محتویات [ناقص] [کامل] ارزیابی گردید.',
  defectClearanceParagraph:
    'نواقص بچ رکورد به شماره سری ساخت {batchNo} در تاریخ ........................................... رفع و بایگانی گردید.',
  signatures: [
    { label: 'کارشناس / رئیس رگولاتوری (Regulatory Chief/Expert):', subLabel: 'تاریخ/ امضاء (Date & Signature):' },
    { label: 'مسئول فنی/ مدیر تضمین کیفیت (Qualified Person/QA Manager):', subLabel: 'تاریخ/ امضاء (Date & Signature):' },
  ],
};

export const DEFAULT_TABLE_FORM_META: Record<
  'bomMeta' | 'reconciliationMeta' | 'weighingPackagingMeta' | 'mixedLotsMeta',
  Required<Omit<TableFormMetaOverride, 'formCode' | 'formula1' | 'formula2' | 'remarksLabel'>> & {
    remarksLabel?: string;
    formula1?: string;
    formula2?: string;
  }
> = {
  bomMeta: {
    titleFa: 'عنوان: فرم بچ شیت',
    titleEn: '(Batch Sheet Form)',
    signatures: [
      { label: 'نام نماینده انبار:', labelEn: '(Warehouse Representative Name)', subLabel: 'تاریخ و امضاء (Date & Signature):' },
      { label: 'نام نماینده تولید:', labelEn: '(Production Representative Name)', subLabel: 'تاریخ و امضاء (Date & Signature):' },
      { label: 'نام نماینده IPQC:', labelEn: '(IPQC Representative Name)', subLabel: 'تاریخ و امضاء (Date & Signature):' },
    ],
  },
  reconciliationMeta: {
    titleFa: 'عنوان : فرم تطبیق بچ',
    titleEn: '(Batch reconciliation)',
    formula1: '۱. بازده (٪) = (مقدار واقعی / مقدار استاندارد) × ۱۰۰',
    formula2: '۲. تطبیق بچ = [ (دریافتی A + مازاد E) − (مصرف شده B + قابل برگشت D + ضایعات C) ]',
    signatures: [
      { label: 'مدیر تولید (Production Manager):', subLabel: 'تاریخ/ امضاء (Date & Signature):' },
      { label: 'امضاء مدیر برنامه ریزی و انبار ها (Planning & Warehouses Manager Signature):', subLabel: 'تاریخ (Date):' },
      { label: 'مسئول فنی (Qualified Person):', subLabel: 'تاریخ/ امضاء (Date & Signature):' },
    ],
  },
  weighingPackagingMeta: {
    titleFa: 'عنوان: توزین و بسته بندی',
    titleEn: '(Weighing & Packaging)',
    remarksLabel: 'توضیحات (در صورت عدم بسته بندی محصول):',
    signatures: [
      { label: 'نماینده تولید (Production representative):', subLabel: 'تاریخ/ امضاء (Date & Signature):' },
      { label: 'کارشناس IPQC (IPQC Expert):', subLabel: 'تاریخ/ امضاء (Date & Signature):' },
    ],
  },
  mixedLotsMeta: {
    titleFa: 'عنوان: مواد بسته بندی مصرفی',
    titleEn: '(Packaging Materials)',
    signatures: [
      { label: 'نام و نام خانوادگی تایید کننده', labelEn: '(First Name & Last Name of the Approver):', subLabel: 'تاریخ و امضاء (Date & Signature)' },
    ],
  },
};

// --- Form code resolution including per-MBR fixed-page overrides -----------------------------

const FIXED_FORM_CODE_MAP: Partial<Record<FormCodeKey, (fp: FixedPagesConfig) => string | undefined>> = {
  REQUEST: (fp) => fp.requestAndToc?.requestFormCode,
  CHECKLIST: (fp) => fp.requestAndToc?.checklistFormCode,
  BOM: (fp) => fp.bomMeta?.formCode,
  PRIMARY_WEIGHING: (fp) => fp.primaryWeighing?.formCode,
  LINE_CLEARANCE: (fp) => fp.lineClearance?.formCode,
  DEVIATION: (fp) => fp.deviation?.formCode,
  PACKAGING_CONTROL: (fp) => fp.packagingControl?.formCode,
  IPQC: (fp) => fp.inProcessAnalysis?.formCode,
  LABEL: (fp) => fp.labelVerification?.formCode,
  EFFICIENCY: (fp) => fp.efficiency?.formCode,
  STAGE_RECONCILIATION: (fp) => fp.stageReconciliation?.formCode,
  RECONCILIATION: (fp) => fp.reconciliationMeta?.formCode,
  WEIGHING_PACKAGING: (fp) => fp.weighingPackagingMeta?.formCode,
  MIXED_LOTS: (fp) => fp.mixedLotsMeta?.formCode,
  RELEASE: (fp) => fp.productRelease?.formCode,
};

/** Form code for a page, honoring a per-MBR fixed-page override before falling back to document/system defaults. */
export function effectiveFormCodeOf(doc: Pick<BprProduct, 'formCodes' | 'fixedPages'>, key: FormCodeKey): string {
  const custom = doc.fixedPages ? FIXED_FORM_CODE_MAP[key]?.(doc.fixedPages)?.trim() : undefined;
  return custom || formCodeOf(doc, key);
}

// --- Pruning & customization checks ----------------------------------------------------------

function deepEqual(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

function pruneSection<T extends object>(section: T | undefined, defaults: Record<string, unknown>): T | undefined {
  if (!section) return undefined;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(section)) {
    if (v === undefined) continue;
    if (k in defaults && deepEqual(v, defaults[k])) continue;
    if (typeof v === 'string' && !(k in defaults) && !v.trim()) continue;
    out[k] = v;
  }
  return Object.keys(out).length > 0 ? (out as T) : undefined;
}

const SECTION_DEFAULTS: Record<FixedPageKey, Record<string, unknown>> = {
  header: DEFAULT_HEADER,
  cover: DEFAULT_COVER,
  requestAndToc: DEFAULT_REQUEST_AND_TOC,
  primaryWeighing: DEFAULT_PRIMARY_WEIGHING,
  lineClearance: DEFAULT_LINE_CLEARANCE,
  deviation: DEFAULT_DEVIATION,
  packagingControl: DEFAULT_PACKAGING_CONTROL,
  inProcessAnalysis: DEFAULT_IN_PROCESS_ANALYSIS,
  labelVerification: DEFAULT_LABEL_VERIFICATION,
  efficiency: DEFAULT_EFFICIENCY,
  stageReconciliation: DEFAULT_STAGE_RECONCILIATION,
  productRelease: DEFAULT_PRODUCT_RELEASE,
  bomMeta: DEFAULT_TABLE_FORM_META.bomMeta,
  reconciliationMeta: DEFAULT_TABLE_FORM_META.reconciliationMeta,
  weighingPackagingMeta: DEFAULT_TABLE_FORM_META.weighingPackagingMeta,
  mixedLotsMeta: DEFAULT_TABLE_FORM_META.mixedLotsMeta,
};

/** Removes fields equal to defaults and empty sections; returns undefined if everything is standard. */
export function pruneFixedPages(fp: FixedPagesConfig | undefined): FixedPagesConfig | undefined {
  if (!fp) return undefined;
  const out: FixedPagesConfig = {};
  for (const key of Object.keys(SECTION_DEFAULTS) as FixedPageKey[]) {
    const cleaned = pruneSection(fp[key], SECTION_DEFAULTS[key]);
    if (cleaned) (out as Record<string, unknown>)[key] = cleaned;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

export function countFixedPageChanges(fp: FixedPagesConfig | undefined, key: FixedPageKey): number {
  const cleaned = pruneSection(fp?.[key], SECTION_DEFAULTS[key]);
  return cleaned ? Object.keys(cleaned).length : 0;
}

export function isFixedPageCustomized(fp: FixedPagesConfig | undefined, key: FixedPageKey): boolean {
  return countFixedPageChanges(fp, key) > 0;
}

/** Updates one fixed-page section and prunes any field that matches its standard default. */
export function withFixedPagePatch<K extends FixedPageKey>(
  fp: FixedPagesConfig | undefined,
  key: K,
  patch: Partial<NonNullable<FixedPagesConfig[K]>>
): FixedPagesConfig | undefined {
  const current = fp?.[key] ?? {};
  return pruneFixedPages({
    ...(fp ?? {}),
    [key]: { ...current, ...patch },
  });
}

/** Resets one fixed-page section back to the standard template. */
export function resetFixedPage(fp: FixedPagesConfig | undefined, key: FixedPageKey): FixedPagesConfig | undefined {
  if (!fp) return undefined;
  const { [key]: _drop, ...rest } = fp;
  return pruneFixedPages(rest);
}

/** Normalizes SignatureBoxConfig defaults for cloning into editor state */
export function cloneSignatures(sigs: SignatureBoxConfig[]): SignatureBoxConfig[] {
  return sigs.map((s) => ({ ...s }));
}
