import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { DirectionInput } from './DirectionInput';

describe('DirectionInput layout', () => {
  it('lays out the field in the direction of its text, with no buttons of its own (the editor toolbar has them)', () => {
    const html = renderToStaticMarkup(<DirectionInput dir="ltr" value="v=2000 lit" onChange={() => undefined} ariaLabel="متن تنظیم نهایی" />);
    expect(html).toMatch(/^<span dir="ltr" class="relative/);
    expect(html).toMatch(/<input dir="ltr"/);
    expect(html).not.toMatch(/<button/);
    // The text runs to the field's end: no room is kept for buttons
    expect(html).not.toMatch(/pe-14/);
    // Without a direction the field follows the page, wrapper and input alike
    expect(renderToStaticMarkup(<DirectionInput value="نام" onChange={() => undefined} ariaLabel="نام" />)).toMatch(/^<span class="relative/);
  });
});
