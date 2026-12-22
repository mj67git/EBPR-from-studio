import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { resolveDescription } from '../domain/recipe';
import { directionText, plainText, richText, wholeMarkup } from './richText';

const html = (text: string) => renderToStaticMarkup(<>{richText(text)}</>);

describe('richText', () => {
  it('renders sub- and superscripts', () => {
    expect(html('t_{mix}= 1 hr')).toBe('t<sub class="bpr-script"><bdi>mix</bdi></sub>= 1 hr');
    expect(html('V= 2 m^{3}')).toBe('V= 2 m<sup class="bpr-script"><bdi>3</bdi></sup>');
    expect(html('T< 5 °C')).toBe('T&lt; \u20665\u202F°C\u2069');
    expect(plainText('V_{آب}= lit')).toBe('Vآب= lit');
  });

  it('keeps a range in Persian text in the order it was written', () => {
    expect(html('pH را به 9.3-9.5 تنظیم کنید')).toContain('\u20669.3-9.5\u2069');
    expect(html('مقدار 9/3-9/5 باشد')).toBe('مقدار \u20669/3-9/5\u2069 باشد');
    expect(html('به دمای 45-50 °C و pH 9.3-9.5')).toContain('\u20669.3-9.5\u2069');
  });

  it('sets the direction of the text inside ltr{…} and rtl{…}', () => {
    expect(html('pH ltr{3/9-5/9} تنظیم شود')).toContain('<bdi dir="ltr">3/9-5/9</bdi>');
    expect(html('عدد rtl{abc 12} را بنویسید')).toContain('<bdi dir="rtl">abc 12</bdi>');
    expect(html('t_{mix} و ltr{x}')).toContain('<sub class="bpr-script"><bdi>mix</bdi></sub>');
    expect(plainText('pH ltr{9.3-9.5} و V_{آب}')).toBe('pH 9.3-9.5 و Vآب');
  });

  it('isolates Persian in Latin-led text, and leaves sub/superscripts out of parameter references', () => {
    expect(html('V_{آب}= 2700 lit')).toContain('<bdi>آب</bdi>');
    // The quantity is kept whole too; in a left-to-right line that does not change its place
    expect(html('mکربن= 2 kg')).toBe('m⁨کربن⁩= ⁦2 kg⁩');
    const step = { id: 's', equipmentName: '', operationDescription: 'به مدت {t} و t_{mix} میکس شود', measurements: [] };
    expect(resolveDescription(step)).toBe('به مدت {t} و t_{mix} میکس شود');
  });

  it('shows only the direction markup of a plain field', () => {
    expect(renderToStaticMarkup(<>{directionText('کیلوگرم ltr{kg/m3}')}</>)).toBe('کیلوگرم <bdi dir="ltr">kg/m3</bdi>');
    expect(renderToStaticMarkup(<>{directionText('pH 9.3-9.5 °C')}</>)).toBe('pH 9.3-9.5 °C');
  });

  it('reads markup inside markup, and keeps braces that are no markup (a parameter reference)', () => {
    // A direction around a subscript, or around a reference not resolved
    expect(html('ltr{H_{2}O}')).toBe('<bdi dir="ltr">H<sub class="bpr-script"><bdi>2</bdi></sub>O</bdi>');
    expect(html('rtl{مقدار {m(R11)} کیلوگرم}')).toBe('<bdi dir="rtl">مقدار {m(R11)} کیلوگرم</bdi>');
    expect(plainText('ltr{H_{2}O} و ^{3}')).toBe('H2O و 3');
    expect(renderToStaticMarkup(<>{directionText('ltr{kg_{2}}')}</>)).toBe('<bdi dir="ltr">kg_{2}</bdi>');
    // An unclosed brace stays as typed
    expect(html('ltr{9.3-9.5')).toBe('ltr{9.3-9.5');
  });

  it('widens a selection that cuts a brace group, so wrapping it keeps the markup whole', () => {
    const t = 'به مقدار {v(R11)} لیتر و H_{2}O';
    // A selection from inside the reference to the middle of the next word
    expect(wholeMarkup(t, t.indexOf('R11'), t.indexOf('لیتر') + 2)).toEqual([t.indexOf('{v'), t.indexOf('لیتر') + 2]);
    // A selection inside a subscript takes the whole subscript, its mark included
    expect(wholeMarkup(t, t.indexOf('2'), t.indexOf('2') + 1)).toEqual([t.indexOf('_{'), t.indexOf('}O') + 1]);
    // One that cuts nothing stays as it is
    expect(wholeMarkup(t, 0, 2)).toEqual([0, 2]);
  });
});

describe('typed checkboxes', () => {
  it('draws □ and ☐ as boxes, so they print without a font for them', () => {
    const box = '<span class="bpr-box" role="img" aria-label="چک‌باکس"></span>';
    expect(html('TLC: Pass□  Reject☐')).toBe(`TLC: Pass${box}  Reject${box}`);
    expect(html('ltr{Pass□} t_{1}')).toContain(`Pass${box}`);
    expect(html('t= hr')).not.toContain('bpr-box');
  });
});

describe('numbers in a line that starts in Latin', () => {
  it('keeps a Persian-digit decimal whole and in order («pH را به ۳/۹ برسانید»)', () => {
    const out = html('pH را به ۳/۹ برسانید');
    expect(out).toContain('\u2066۳/۹\u2069');
    expect(out).not.toContain('۳\u2069/');
  });
});
