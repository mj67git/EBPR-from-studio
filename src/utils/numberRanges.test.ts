import { describe, expect, it } from 'vitest';
import { isolateNumberRanges } from './numberRanges';

const LRI = '⁦';
const PDI = '⁩';
const iso = (s: string) => `${LRI}${s}${PDI}`;

describe('isolateNumberRanges', () => {
  it('keeps a range or decimal in a Persian sentence in the order it was written', () => {
    expect(isolateNumberRanges('pH را به 9.3-9.5 تنظیم کنید')).toBe(`pH را به ${iso('9.3-9.5')} تنظیم کنید`);
    expect(isolateNumberRanges('مقدار 9/3 – 9/5 باشد')).toBe(`مقدار ${iso('9/3 – 9/5')} باشد`);
    expect(isolateNumberRanges('pH بین ۹٫۳-۹٫۵ باشد')).toBe(`pH بین ${iso('۹٫۳-۹٫۵')} باشد`);
    expect(isolateNumberRanges('چگالی 1.25 باشد')).toBe(`چگالی ${iso('1.25')} باشد`);
    expect(isolateNumberRanges('بین 10-20 دقیقه')).toBe(`بین ${iso('10-20')} دقیقه`);
  });

  it('leaves dates, versions, whole numbers and text without Persian alone', () => {
    expect(isolateNumberRanges('تاریخ ۱۴۰۵/۰۸/۱۴ ثبت شد')).toBe('تاریخ ۱۴۰۵/۰۸/۱۴ ثبت شد');
    expect(isolateNumberRanges('تاریخ ۱۴۰۵-۰۸-۱۴ و 2026-11-09 ثبت شد')).toBe('تاریخ ۱۴۰۵-۰۸-۱۴ و 2026-11-09 ثبت شد');
    expect(isolateNumberRanges('نسخه 1.2.3 است')).toBe('نسخه 1.2.3 است');
    expect(isolateNumberRanges('تعداد 25 عدد')).toBe('تعداد 25 عدد');
    expect(isolateNumberRanges('pH= 9.3-9.5')).toBe('pH= 9.3-9.5');
  });

  it('does not touch what is already isolated, such as a temperature', () => {
    const t = `به دمای ${iso('45–50 °C')} برسد`;
    expect(isolateNumberRanges(t)).toBe(t);
    expect(isolateNumberRanges(`${t} و 9.3-9.5`)).toBe(`${t} و ${iso('9.3-9.5')}`);
  });

  it('keeps a number with its Latin unit together in Persian text, and leaves dates and bare numbers alone', () => {
    expect(isolateNumberRanges('به مقدار 2 litr آب اضافه کنید')).toBe(`به مقدار ${iso('2 litr')} آب اضافه کنید`);
    expect(isolateNumberRanges('pH را به 2litr برسانید')).toBe(`pH را به ${iso('2litr')} برسانید`);
    expect(isolateNumberRanges('بین 3.9-4.1 kg نگه دارید')).toBe(`بین ${iso('3.9-4.1 kg')} نگه دارید`);
    expect(isolateNumberRanges('دبی 5 mL/min و 20 % باشد')).toBe(`دبی ${iso('5 mL/min')} و ${iso('20 %')} باشد`);
    expect(isolateNumberRanges('در تاریخ ۱۴۰۵/۰۸/۰۱ سه بار و 2 نوبت')).toBe('در تاریخ ۱۴۰۵/۰۸/۰۱ سه بار و 2 نوبت');
    expect(isolateNumberRanges('کوپلیمر (Eudragit L30 D-55) در راکتور R11')).toBe('کوپلیمر (Eudragit L30 D-55) در راکتور R11');
  });
});
