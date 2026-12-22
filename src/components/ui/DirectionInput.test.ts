import { describe, expect, it } from 'vitest';
import { wrapDirection } from './DirectionInput';

const LRI = '⁦';
const RLI = '⁧';
const PDI = '⁩';

describe('wrapDirection', () => {
  it('sets the direction of the selection, or of the whole text when nothing is selected, with invisible marks', () => {
    // «۶۰°C» in Persian text: left to right, so the field shows ۶۰ first and °C after it
    expect(wrapDirection('دمای ۶۰°C باشد', 5, 9, 'ltr')).toEqual({ text: `دمای ${LRI}۶۰°C${PDI} باشد`, from: 6, to: 10 });
    expect(wrapDirection('سدیم کربنات', 4, 4, 'rtl')).toEqual({ text: `${RLI}سدیم کربنات${PDI}`, from: 1, to: 12 });
  });

  it('takes the direction off again when the same part is chosen once more', () => {
    const once = wrapDirection('وزن ۴۰kg باشد', 4, 8, 'ltr');
    // The part selected as it was left (inside the marks), or with the marks
    expect(wrapDirection(once.text, once.from, once.to, 'ltr')).toEqual({ text: 'وزن ۴۰kg باشد', from: 4, to: 8 });
    expect(wrapDirection(once.text, once.from - 1, once.to + 1, 'ltr').text).toBe('وزن ۴۰kg باشد');
    // The other direction replaces it
    expect(wrapDirection(once.text, once.from, once.to, 'rtl').text).toBe(`وزن ${RLI}۴۰kg${PDI} باشد`);
  });

  it('keeps a brace group whole (a parameter reference, a subscript)', () => {
    const t = 'به مقدار {v(R11)} لیتر';
    expect(wrapDirection(t, t.indexOf('R11'), t.length, 'ltr').text).toBe(`به مقدار ${LRI}{v(R11)} لیتر${PDI}`);
  });
});
