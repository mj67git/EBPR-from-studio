/**
 * Decimals, ranges and quantities inside Persian text («pH را به 9.3-9.5 تنظیم کنید», «2 litr»).
 * In a right-to-left line the browser may place the two numbers of a range, the parts of a
 * decimal, or a number and its Latin unit in reverse order. Each one is shown as a left-to-right
 * isolate, so it reads as it was typed: «2 litr» stays «2 litr», unit and number together.
 * Whole numbers, dates («۱۴۰۵/۰۸/۱۴») and versions («1.2.3») are not touched, nor is text without
 * Persian letters, nor anything already isolated (a temperature).
 */
const DIGIT = '[0-9۰-۹]';
/** A decimal with a point, a Persian decimal mark or a slash; a third part makes it a date or version */
const DECIMAL = `${DIGIT}+[.٫/]${DIGIT}+(?![.٫/]${DIGIT})`;
const WHOLE = `${DIGIT}+(?![.٫/]${DIGIT})`;
const NUMBER = `(?:${DECIMAL}|${WHOLE})`;
const DASH = '\\s*[-–—−]\\s*';
/** A unit written in Latin after a number («2 litr», «3.9-4.1 kg», «20 %», «5 mL/min»), kept with it */
const UNIT = '\\s?(?:%|[A-Za-zµμ][A-Za-zµμ/²³]*(?![A-Za-z]))';
const RANGE = `${NUMBER}${DASH}${NUMBER}(?!\\s*[-–—−]\\s*${DIGIT})`;
// Not part of a longer chain of numbers with dashes (a date written 1405-08-14)
// nor of a code written with letters (R11, Eudragit L30 D-55)
const NOT_IN_CHAIN = `(?<![A-Za-z0-9۰-۹.٫/]|${DIGIT}\\s*[-–—−]\\s*)`;
/** A range or a decimal with its unit if any, or a whole number with a Latin unit */
const MATCH = new RegExp(`${NOT_IN_CHAIN}(?:(?:${RANGE}|${DECIMAL})(?![0-9۰-۹])(?:${UNIT})?|${WHOLE}${UNIT})`, 'g');
const ISOLATED = /(⁦[^⁩]*⁩)/;

export function isolateNumberRanges(text: string): string {
  if (!/[؀-ۿ]/.test(text)) return text;
  return text
    .split(ISOLATED)
    .map((part, i) => (i % 2 === 1 ? part : part.replace(MATCH, (m) => `⁦${m}⁩`)))
    .join('');
}
