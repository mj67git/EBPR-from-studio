import { describe, expect, it } from 'vitest';
import { normalizeTemperatures } from './temperature';

const iso = (s: string) => `\u2066${s.replace(' °', '\u202F°')}\u2069`;

describe('normalizeTemperatures', () => {
  it('shows a range with the smaller value first and the unit after it', () => {
    expect(normalizeTemperatures('محصول را در دمای °C50 –45 خشک کرده')).toBe(`محصول را در دمای ${iso('45–50 °C')} خشک کرده`);
    expect(normalizeTemperatures('به آرامی تا دمای °C5 – 0 سرد کرده')).toBe(`به آرامی تا دمای ${iso('0–5 °C')} سرد کرده`);
    expect(normalizeTemperatures('در دمای ºC70-80 خشک نمایید')).toBe(`در دمای ${iso('70–80 °C')} خشک نمایید`);
    expect(normalizeTemperatures('دمای 45-50 °C')).toBe(`دمای ${iso('45–50 °C')}`);
  });

  it('keeps single values, digits and what follows the unit', () => {
    expect(normalizeTemperatures('رفلاکس در 55 ºC')).toBe(`رفلاکس در ${iso('55 °C')}`);
    expect(normalizeTemperatures('تا 20 °C ± 2 سرد')).toBe(`تا ${iso('20 °C')} ± 2 سرد`);
    expect(normalizeTemperatures('در 40 °C 30 دقیقه')).toBe(`در ${iso('40 °C')} 30 دقیقه`);
    expect(normalizeTemperatures('دمای ۵۰-۴۵ °C')).toBe(`دمای ${iso('۴۵–۵۰ °C')}`);
    expect(normalizeTemperatures('T= 37.5 °F')).toBe(`T= ${iso('37.5 °F')}`);
  });

  it('leaves text without temperatures alone', () => {
    expect(normalizeTemperatures('pH= 7 و فشار 2 bar')).toBe('pH= 7 و فشار 2 bar');
    expect(normalizeTemperatures('زاویه 30°')).toBe('زاویه 30°');
  });
});
