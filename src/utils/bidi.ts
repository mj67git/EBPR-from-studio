/**
 * Mixed-direction labels from the Word forms, such as "Vآب= 2700 lit" (symbol V, Persian
 * subscript «آب», then a value and unit), print in a left-to-right cell. Without isolation the
 * bidi algorithm attaches the number to the Persian word and shows "V2700 =آب lit". Wrapping each
 * Persian run in first-strong isolates (U+2068 … U+2069) keeps the written order.
 * Text that starts in Persian (e.g. «کاغذ فیلتر= ۱۰۰ عدد») is right-to-left as a whole and is left alone.
 */
// Letters only: digits (۰-۹) are not part of a run, so a number in it («۳/۹», «۲۰-۲۵») stays whole and in order
const PERSIAN_LETTER = '[\\u0600-\\u065F\\u066A-\\u06EF\\u06FA-\\u06FF]';
const PERSIAN_RUN = new RegExp(`${PERSIAN_LETTER}(?:[\\u0600-\\u06FF\\u200C ]*${PERSIAN_LETTER})?`, 'g');

/** Wraps every Persian run in first-strong isolates */
export const wrapPersianRuns = (text: string) => text.replace(PERSIAN_RUN, (run) => `⁨${run}⁩`);

/** Whether text is Latin-led with Persian in it, i.e. needs its Persian runs isolated */
export const needsIsolation = (text: string) => /^\s*[A-Za-z]/.test(text) && /[؀-ۿ]/.test(text);

export function isolatePersianRuns(text: string): string {
  return needsIsolation(text) ? wrapPersianRuns(text) : text;
}
