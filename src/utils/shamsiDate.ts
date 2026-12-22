import { toPersianDigits } from './pagination';

export function toEnglishDigits(input: string | number | undefined | null): string {
  if (input === undefined || input === null) return '';
  return String(input)
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
}

export interface JalaliDateParts {
  jy: number;
  jm: number;
  jd: number;
}

export interface GregorianDateParts {
  gy: number;
  gm: number;
  gd: number;
}

export const SHAMSI_MONTHS: Array<{ number: number; name: string }> = [
  { number: 1, name: 'فروردین' },
  { number: 2, name: 'اردیبهشت' },
  { number: 3, name: 'خرداد' },
  { number: 4, name: 'تیر' },
  { number: 5, name: 'مرداد' },
  { number: 6, name: 'شهریور' },
  { number: 7, name: 'مهر' },
  { number: 8, name: 'آبان' },
  { number: 9, name: 'آذر' },
  { number: 10, name: 'دی' },
  { number: 11, name: 'بهمن' },
  { number: 12, name: 'اسفند' },
];

export const SHAMSI_WEEKDAYS_SHORT = ['ش', 'ی', 'د', 'س', 'چ', 'پ', 'ج'];
export const SHAMSI_WEEKDAYS_FULL = [
  'شنبه',
  'یکشنبه',
  'دوشنبه',
  'سه‌شنبه',
  'چهارشنبه',
  'پنجشنبه',
  'جمعه',
];

/**
 * Checks whether a given Jalali year is a leap year (کبیسه).
 */
export function isJalaliLeapYear(jy: number): boolean {
  const r = (((((jy - 474) % 2820) + 2820) % 2820) + 474 + 38) * 682;
  return (r % 2816) < 682;
}

/**
 * Returns the number of days in a given Jalali month (1..12).
 */
export function getJalaliMonthLength(jy: number, jm: number): number {
  if (jm >= 1 && jm <= 6) return 31;
  if (jm >= 7 && jm <= 11) return 30;
  return isJalaliLeapYear(jy) ? 30 : 29;
}

/**
 * Converts a Jalali (Solar Hijri) date to Gregorian date parts (gy, gm, gd).
 * Based on the standard astronomical Jalali conversion algorithm.
 */
export function jalaliToGregorian(jy: number, jm: number, jd: number): GregorianDateParts {
  const jyAdj = jy - 979;
  const jmAdj = jm - 1;
  const jdAdj = jd - 1;

  let jDayNo =
    365 * jyAdj +
    Math.floor(jyAdj / 33) * 8 +
    Math.floor(((jyAdj % 33) + 3) / 4);

  for (let i = 0; i < jmAdj; ++i) {
    jDayNo += i < 6 ? 31 : 30;
  }
  jDayNo += jdAdj;

  let gDayNo = jDayNo + 79;

  let gy = 1600 + 400 * Math.floor(gDayNo / 146097);
  gDayNo = gDayNo % 146097;

  let leap = true;
  if (gDayNo >= 36525) {
    gDayNo--;
    gy += 100 * Math.floor(gDayNo / 36524);
    gDayNo = gDayNo % 36524;

    if (gDayNo >= 365) {
      gDayNo++;
    } else {
      leap = false;
    }
  }

  gy += 4 * Math.floor(gDayNo / 1461);
  gDayNo %= 1461;

  if (gDayNo >= 366) {
    leap = false;
    gDayNo--;
    gy += Math.floor(gDayNo / 365);
    gDayNo = gDayNo % 365;
  }

  const gDaysInMonth = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  let gm = 0;
  while (gm < 12 && gDayNo >= gDaysInMonth[gm]) {
    gDayNo -= gDaysInMonth[gm];
    gm++;
  }

  const gd = gDayNo + 1;
  return { gy, gm: gm + 1, gd };
}

/**
 * Converts a Gregorian date to Jalali (Solar Hijri) date parts (jy, jm, jd).
 */
export function gregorianToJalali(gy: number, gm: number, gd: number): JalaliDateParts {
  const gDaysInMonth = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  const gyAdj = gy - 1600;
  const gmAdj = gm - 1;
  const gdAdj = gd - 1;

  let gDayNo =
    365 * gyAdj +
    Math.floor((gyAdj + 3) / 4) -
    Math.floor((gyAdj + 99) / 100) +
    Math.floor((gyAdj + 399) / 400);

  for (let i = 0; i < gmAdj; ++i) {
    gDayNo += gDaysInMonth[i];
  }
  if (
    gmAdj > 1 &&
    ((gy % 4 === 0 && gy % 100 !== 0) || gy % 400 === 0)
  ) {
    gDayNo++;
  }
  gDayNo += gdAdj;

  let jDayNo = gDayNo - 79;
  const jNp = Math.floor(jDayNo / 12053);
  jDayNo %= 12053;

  let jy = 979 + 33 * jNp + 4 * Math.floor(jDayNo / 1461);
  jDayNo %= 1461;

  if (jDayNo >= 366) {
    jy += Math.floor((jDayNo - 1) / 365);
    jDayNo = (jDayNo - 1) % 365;
  }

  let jm = 0;
  for (; jm < 11 && jDayNo >= (jm < 6 ? 31 : 30); ++jm) {
    jDayNo -= jm < 6 ? 31 : 30;
  }
  const jd = jDayNo + 1;

  return { jy, jm: jm + 1, jd };
}

/**
 * Parses a Persian or English formatted Shamsi string like "۱۴۰۵/۰۳/۰۹" into { jy, jm, jd }.
 */
export function parseShamsiString(value?: string): JalaliDateParts | null {
  if (!value || !value.trim()) return null;
  const normalized = toEnglishDigits(value.trim());
  const parts = normalized.split(/[\/\-\.]/);
  if (parts.length !== 3) return null;

  const jy = parseInt(parts[0], 10);
  const jm = parseInt(parts[1], 10);
  const jd = parseInt(parts[2], 10);

  if (
    isNaN(jy) ||
    isNaN(jm) ||
    isNaN(jd) ||
    jy < 1300 ||
    jy > 1500 ||
    jm < 1 ||
    jm > 12 ||
    jd < 1 ||
    jd > 31
  ) {
    return null;
  }

  const maxDay = getJalaliMonthLength(jy, jm);
  return {
    jy,
    jm,
    jd: Math.min(jd, maxDay),
  };
}

/**
 * Formats { jy, jm, jd } into standard Persian string "۱۴۰۵/۰۳/۰۹".
 */
export function formatShamsiDate(jy: number, jm: number, jd: number): string {
  const yStr = String(jy).padStart(4, '0');
  const mStr = String(jm).padStart(2, '0');
  const dStr = String(jd).padStart(2, '0');
  return toPersianDigits(`${yStr}/${mStr}/${dStr}`);
}

/**
 * Formats { gy, gm, gd } into standard Cover Page English string "DD/MM/YYYY" (e.g., "30/05/2026").
 */
export function formatGregorianDate(gy: number, gm: number, gd: number): string {
  const dStr = String(gd).padStart(2, '0');
  const mStr = String(gm).padStart(2, '0');
  const yStr = String(gy);
  return `${dStr}/${mStr}/${yStr}`;
}

/**
 * Converts a Shamsi date string ("۱۴۰۵/۰۳/۰۹") directly into its Gregorian string ("30/05/2026").
 */
export function shamsiStringToGregorianString(shamsiStr?: string): string {
  const parsed = parseShamsiString(shamsiStr);
  if (!parsed) return '';
  const { gy, gm, gd } = jalaliToGregorian(parsed.jy, parsed.jm, parsed.jd);
  return formatGregorianDate(gy, gm, gd);
}

/**
 * Returns the Persian weekday index (0 = Saturday / شنبه ... 6 = Friday / جمعه)
 * for a given Jalali date.
 */
export function getJalaliWeekdayIndex(jy: number, jm: number, jd: number): number {
  const { gy, gm, gd } = jalaliToGregorian(jy, jm, jd);
  const jsDate = new Date(gy, gm - 1, gd);
  // JS getDay(): 0 = Sunday, 6 = Saturday
  // Convert so 0 = Saturday (شنبه), 1 = Sunday (یکشنبه), ..., 6 = Friday (جمعه)
  return (jsDate.getDay() + 1) % 7;
}

/**
 * Formats a human-readable Persian date description, e.g. "شنبه ۹ خرداد ۱۴۰۵".
 */
export function formatShamsiHumanReadable(jy: number, jm: number, jd: number): string {
  const weekday = SHAMSI_WEEKDAYS_FULL[getJalaliWeekdayIndex(jy, jm, jd)] || '';
  const monthName = SHAMSI_MONTHS.find((m) => m.number === jm)?.name || '';
  return `${weekday} ${toPersianDigits(jd)} ${monthName} ${toPersianDigits(jy)}`;
}

/**
 * Returns the current default Shamsi date parts.
 */
export function getTodayJalaliParts(): JalaliDateParts {
  const now = new Date();
  const converted = gregorianToJalali(
    now.getFullYear(),
    now.getMonth() + 1,
    now.getDate()
  );
  if (converted.jy >= 1400 && converted.jy <= 1420) {
    return converted;
  }
  return { jy: 1405, jm: 3, jd: 25 };
}
