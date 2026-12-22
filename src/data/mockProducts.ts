import { Division, ProductionUnitInfo, ProductionUnitId, ProductTypeInfo } from '../types/bpr';

export const PRODUCTION_UNITS: ProductionUnitInfo[] = [
  { id: 'PROD_1', nameFa: 'تولید ۱', nameEn: 'Production Unit 1', code: 'PROD-01', division: 'API' },
  { id: 'PROD_2', nameFa: 'تولید ۲', nameEn: 'Production Unit 2', code: 'PROD-02', division: 'API' },
  { id: 'LVHV_1', nameFa: 'LVHV1', nameEn: 'High/Low Volume 1', code: 'LVHV-01', division: 'API' },
  { id: 'LVHV_2', nameFa: 'LVHV2', nameEn: 'High/Low Volume 2', code: 'LVHV-02', division: 'API' },
  { id: 'PILOT', nameFa: 'پایلوت', nameEn: 'Pilot Plant', code: 'PILOT-05', division: 'API' },
  { id: 'PELLET', nameFa: 'پلت', nameEn: 'Pelletization Unit', code: 'PELL-06', division: 'API' },
  { id: 'DISSOLUTION', nameFa: 'انحلال', nameEn: 'Dissolution & Liquid Unit', code: 'DISS-07', division: 'API' },
  // Finished products (syrup); name and code to be confirmed
  { id: 'FINISH_1', nameFa: 'خط شربت ۱', nameEn: 'Syrup Line 1', code: 'FIN-01', division: 'FINISHED' },
];

export const DIVISION_LABELS_FA: Record<Division, string> = { API: 'بخش API', FINISHED: 'بخش شربت (Finish)' };

/** The production lines of the given divisions, in their order */
export const unitsOf = (divisions: readonly Division[]) => PRODUCTION_UNITS.filter((u) => divisions.includes(u.division));

/** The division a line belongs to */
export const divisionOfUnit = (unitId: ProductionUnitId | string | undefined): Division | undefined =>
  PRODUCTION_UNITS.find((u) => u.id === unitId)?.division;

export const PRODUCT_TYPES: ProductTypeInfo[] = [
  { id: 'API', nameFa: 'ماده موثره (API)', nameEn: 'Active Pharmaceutical Ingredient' },
  { id: 'INTERMEDIATE', nameFa: 'حدواسط (Intermediate)', nameEn: 'Chemical Intermediate' },
  { id: 'PELLET', nameFa: 'پلت (Pellet)', nameEn: 'Modified-Release Pellet' },
  { id: 'FINISHED_PRODUCT', nameFa: 'محصول نهایی / شربت', nameEn: 'Finished Dosage / Solution' },
];

export const PRIMARY_WEIGHING_CHECKLIST_ITEMS: Array<{
  no: number;
  text: string;
  hasProductionCheck: boolean;
}> = [
  {
    no: 1,
    // ltr{…}: the tolerance reads «22±3 °C» in the right-to-left line (richText)
    text: 'دمای اتاق توزین در محدوده ltr{22±3 °C} و رطوبت در شروع و حین کار زیر ltr{30-60} درصد باشد.',
    hasProductionCheck: false,
  },
  {
    no: 2,
    text: 'همه مواد اولیه، محصول بینابینی و ملزومات بسته بندی باقی مانده از بچ قبل از اتاق خارج گردید.',
    hasProductionCheck: false,
  },
  {
    no: 3,
    text: 'اتاق توزین و تمام وسایل مورد استفاده تمیز و دارای لیبل "تمیز برای استفاده" مربوط به اتاق توزین باشد.',
    hasProductionCheck: false,
  },
  {
    no: 4,
    text: 'وضعیت پوشش و لباس پرسنل طبق دستورالعمل موجود در اتاق توزین باشد.',
    hasProductionCheck: false,
  },
  {
    no: 5,
    text: 'صحت کار سیستم تهویه هوای اتاق توزین (دمش و مکش) و روشن بودن هود کنترل گردید.',
    hasProductionCheck: false,
  },
  {
    no: 6,
    text: 'کلیه لیبل‌های چسبانده شده روی بشکه‌ها و درام‌های پودر دارای لیبل سبز رنگ APPROVED و مقادیر مواد مطابق با درخواست تایید شده واحد تولید می‌باشد.',
    hasProductionCheck: true,
  },
  {
    no: 7,
    text: 'صحت کار و تاریخ اعتبار کالیبراسیون ترازو کنترل شد.',
    hasProductionCheck: false,
  },
  {
    no: 8,
    text: 'بسته‌های مواد اولیه وارد شده به اتاق توزین قبل از ورود به اتاق، دی پک شده به خوبی تمیز گردیده و سالم باشد.',
    hasProductionCheck: false,
  },
  {
    no: 9,
    text: 'مشخصات برچسب سازنده و برگه سبز آزمایشگاه با مشخصات درج شده در بچ شیت، کنترل شد.',
    hasProductionCheck: true,
  },
  {
    no: 10,
    text: 'توزین هر یک از مواد بر اساس بچ شیت، جداگانه انجام شد.',
    hasProductionCheck: true,
  },
  {
    no: 11,
    text: 'مشخصات فیزیکی مواد اولیه مؤثره و جانبی از قبیل: رنگ، بو، اندازه و شکل ذرات کنترل شد.',
    hasProductionCheck: false,
  },
  {
    no: 12,
    text: 'لیبل توزین مواد اولیه بر روی نایلون‌های حاوی مواد توزین شده نصب شد.',
    hasProductionCheck: true,
  },
  {
    no: 13,
    text: 'تمام مواد توزین شده بچ برای تحویل به تولید داخل سبد مخصوص قرار داده شد.',
    hasProductionCheck: true,
  },
  {
    no: 14,
    text: 'لاگ بوک مربوط به بچ تولیدی تکمیل شد.',
    hasProductionCheck: true,
  },
];

export const LINE_CLEARANCE_ITEMS: string[] = [
  'همه مواد اولیه، محصول بینابینی و ملزومات بسته بندی باقی مانده از بچ قبل از اتاق خارج گردید.',
  'همه مستندات مربوط به بچ قبل اعم از BPR، بچ شیت و غیره از اتاق خارج گردید.',
  'از عدم وجود محصول و ملزومات بسته بندی بچ قبل در سطل زباله و کلیه لوازم در اتاق اطمینان حاصل شد.',
  'مستندات بچ جدید اعم از BPR، بچ شیت و لیبل شناسایی وضعیت اتاق و لیبل دستگاه آماده جهت استفاده با تکمیل اطلاعات در جای خود قرار داده شد.',
  'به واحد IPQC جهت تایید خط و بررسی شرایط اطلاع داده شد.',
];

/** Items of the secondary weighing checklist; an item of two questions has a status row for each */
export const SECONDARY_WEIGHING_ITEMS: Array<string | string[]> = [
  'سبد مخصوص هر بچ که حاوی مواد اولیه جهت ساخت بچ مورد نظر می باشد را از انبار تحویل گرفته و کنترل شد که کلیه مواد اولیه کاملاً سالم، بدون پارگی، تمیز و حاوی لیبل توزین مواد اولیه باشد.',
  'بسته بندی اولیه تمام مواد یک بچ، در قسمت ورودی به تولید، دی پک شده و با بسته بندی دوم (نایلون) به همراه بچ شیت و BPR محصول به اتاق توزین ثانویه منتقل شد.',
  'به واحد IPQC جهت انجام فرایند توزین ثانویه مواد اطلاع داده شد.',
  'باسکول را روشن نموده و Verification آن انجام شد.',
  'بسته‌های مواد اولیه بر اساس ترتیب آن ها در بچ شیت وارد اتاق توزین ثانویه گردید.',
  'بسته‌های مواد اولیه براساس ترتیب آن ها در بچ شیت بر روی باسکول قرار داده شده و وزن بسته ماده اولیه با لیبل توزین مواد (شامل نام ماده اولیه و وزن ثبت شده) تطبیق داده شد.',
  [
    'آیا وزن بسته با وزن مندرج در لیبل توزین مواد اولیه و وزن ثبت شده در بچ شیت محصول مربوطه مطابقت دارد ؟',
    'در صورت عدم انطباق آیا سرپرست بخش درجریان قرار گرفته و ضمن هماهنگی با واحد انبار مواد اولیه، نسبت به اصلاح وزن بسته اقدام شده است ؟',
  ],
  'در پایان، تمامی مواد توزین شده جهت شروع فرایند تولید تحویل گردید.',
];
