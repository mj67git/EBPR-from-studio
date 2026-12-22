import React from 'react';
import { needsIsolation, wrapPersianRuns } from './bidi';
import { isolateNumberRanges } from './numberRanges';
import { normalizeTemperatures } from './temperature';

type Mark = '_' | '^' | 'ltr' | 'rtl';
/** Text with its markup read: plain runs, and marked runs that may hold markup themselves */
type Piece = string | { mark: Mark; inner: Piece[] };

const MARK = /(_|\^|ltr|rtl)\{/g;

/** Index just past the `}` that closes the `{` before `open`, or -1 when it is never closed */
function closing(text: string, open: number): number {
  let depth = 1;
  for (let i = open; i < text.length; i++) {
    if (text[i] === '{') depth++;
    else if (text[i] === '}' && --depth === 0) return i + 1;
  }
  return -1;
}

/**
 * `_{…}` subscript and `^{…}` superscript, as written by the Word importer or typed by hand, and
 * `ltr{…}` / `rtl{…}`, text shown left to right or right to left whatever surrounds it. Markup may
 * hold markup (`ltr{H_{2}O}`) and other braces (a parameter reference `{m(R11)}`); an unclosed
 * one stays as typed.
 */
function parse(text: string): Piece[] {
  const out: Piece[] = [];
  let last = 0;
  const re = new RegExp(MARK.source, 'g');
  for (let m = re.exec(text); m; m = re.exec(text)) {
    const open = m.index + m[0].length;
    const end = closing(text, open);
    if (end < 0) continue;
    if (m.index > last) out.push(text.slice(last, m.index));
    out.push({ mark: m[1] as Mark, inner: parse(text.slice(open, end - 1)) });
    last = end;
    re.lastIndex = end;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

const flat = (pieces: Piece[]): string => pieces.map((p) => (typeof p === 'string' ? p : flat(p.inner))).join('');
const raw = (pieces: Piece[]): string => pieces.map((p) => (typeof p === 'string' ? p : `${p.mark}{${raw(p.inner)}}`)).join('');

/** Text without the sub/superscript and direction markup (for searching and direction checks) */
export const plainText = (text: string) => flat(parse(text));

/**
 * The selection `[start, end)` widened so it does not cut a brace group (markup with its mark,
 * or a parameter reference): wrapping it then keeps every group whole
 */
export function wholeMarkup(text: string, start: number, end: number): [number, number] {
  let [from, to] = [start, end];
  for (let changed = true; changed; ) {
    changed = false;
    for (let i = 0; i < text.length; i++) {
      if (text[i] !== '{') continue;
      const close = closing(text, i + 1);
      if (close < 0) continue;
      const mark = /(_|\^|ltr|rtl)$/.exec(text.slice(Math.max(0, i - 3), i));
      const groupStart = mark ? i - mark[1].length : i;
      // A group the selection reaches into without holding all of it
      const overlaps = from < close && to > groupStart;
      const holds = from <= groupStart && to >= close;
      if (overlaps && !holds) {
        from = Math.min(from, groupStart);
        to = Math.max(to, close);
        changed = true;
      }
    }
  }
  return [from, to];
}

/**
 * Renders measurement and description text: `t_{mix}` as t<sub>mix</sub>, `m^{3}` as
 * m<sup>3</sup>. In Latin-led text, Persian runs are isolated so they keep their place, every
 * temperature is shown as «45–50 °C», and a decimal or a range in Persian text keeps its order.
 */
const BOX = /([□☐])/;

/**
 * A checkbox typed in the text («Pass□») drawn as a bordered box: the fonts of the form have no
 * glyph for it, so a printer or PDF without a fallback font would leave it out
 */
function withBoxes(node: React.ReactNode, key: string): React.ReactNode {
  if (typeof node !== 'string' || !BOX.test(node)) return node;
  return node.split(BOX).map((part, i) =>
    i % 2 ? <span key={`${key}b${i}`} className="bpr-box" role="img" aria-label="چک‌باکس" /> : part
  );
}

export function richText(text: string, opts: { ltr?: boolean } = {}): React.ReactNode {
  // In a left-to-right cell every Persian run is isolated, or a number after it joins it
  const isolate = (opts.ltr && /[؀-ۿ]/.test(text)) || needsIsolation(plainText(text));
  const fix = (s: string) => withBoxes(isolateNumberRanges(normalizeTemperatures(isolate ? wrapPersianRuns(s) : s)), 'f');
  if (!text.includes('{')) return fix(text);
  // Text inside markup is shown as written: the mark has set its place already
  const render = (pieces: Piece[], key: string): React.ReactNode[] =>
    pieces.map((p, i) => {
      if (typeof p === 'string') return <React.Fragment key={`${key}${i}`}>{key ? withBoxes(p, key) : fix(p)}</React.Fragment>;
      if (p.mark === 'ltr' || p.mark === 'rtl')
        return (
          <bdi key={`${key}${i}`} dir={p.mark}>
            {render(p.inner, `${key}${i}.`)}
          </bdi>
        );
      const Tag = p.mark === '_' ? 'sub' : 'sup';
      return (
        <Tag key={`${key}${i}`} className="bpr-script">
          <bdi>{render(p.inner, `${key}${i}.`)}</bdi>
        </Tag>
      );
    });
  return render(parse(text), '');
}

/** Only the `ltr{…}` / `rtl{…}` markup of a plain field (a unit, a material name); the rest is shown as typed */
export function directionText(text: string): React.ReactNode {
  if (!/(ltr|rtl)\{/.test(text)) return text;
  const render = (pieces: Piece[], key: string): React.ReactNode[] =>
    pieces.map((p, i) =>
      typeof p === 'string' ? (
        p
      ) : p.mark === 'ltr' || p.mark === 'rtl' ? (
        <bdi key={`${key}${i}`} dir={p.mark}>
          {render(p.inner, `${key}${i}.`)}
        </bdi>
      ) : (
        raw([p])
      )
    );
  return render(parse(text), '');
}
