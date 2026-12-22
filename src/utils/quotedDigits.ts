import { toPersianDigits } from './pagination';

/**
 * A message's own numbers in Persian digits, while the text it quotes from a file «…» stays as
 * written there (so it can be found in the file as it is)
 */
export const persianDigitsOutsideQuotes = (text: string) =>
  text
    .split(/(«[^»]*»)/)
    .map((part) => (part.startsWith('«') ? part : toPersianDigits(part)))
    .join('');
