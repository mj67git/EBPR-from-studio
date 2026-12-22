import { describe, expect, it } from 'vitest';
import { persianDigitsOutsideQuotes } from './quotedDigits';

describe('Persian digits in a message that quotes the Word file', () => {
  it('writes the message’s own numbers in Persian and leaves what it quotes as written', () => {
    expect(persianDigitsOutsideQuotes('ردیف 3 (سیم پلمپ): عدد «05/0» در Word برعکس ذخیره شده بود و 0.05 خوانده شد.')).toBe(
      'ردیف ۳ (سیم پلمپ): عدد «05/0» در Word برعکس ذخیره شده بود و ۰.۰۵ خوانده شد.'
    );
    expect(persianDigitsOutsideQuotes('مرحله 1: برای «v(R20)= lit» تنظیم نهایی نیست')).toBe('مرحله ۱: برای «v(R20)= lit» تنظیم نهایی نیست');
  });
});
