/**
 * Temperatures in one fixed form. Word stores a temperature in a Persian sentence as a mix of
 * left-to-right and right-to-left runs, so the stored text may be «°C50 –45» or «45-50 ºC» (with
 * the masculine ordinal «º» for the degree sign), and the browser places the unit on the wrong
 * side. Every temperature is shown as a left-to-right isolate «45–50 °C»: smaller value first,
 * then the unit with a real degree sign.
 */
const NUM = '[0-9۰-۹]+(?:[.,٫][0-9۰-۹]+)?';
const DASH = '\\s*[-–—−~]\\s*';
const DEGREE = '[°º˚]';
const UNIT = `${DEGREE}\\s*([CF])(?![A-Za-z])`;

/** Unit first («°C50 –45») or number first («45-50 ºC»); the earlier match in the text wins */
const TEMPERATURE = new RegExp(
  `${UNIT}\\s*(${NUM})(?:${DASH}(${NUM}))?|(${NUM})(?:${DASH}(${NUM}))?\\s*${UNIT}`,
  'g'
);

const value = (n: string) =>
  Number(n.replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d))).replace(/[,٫]/, '.'));

export function normalizeTemperatures(text: string): string {
  if (!/[°º˚]/.test(text)) return text;
  return text.replace(TEMPERATURE, (_m, unitA: string, a1: string, a2: string, b1: string, b2: string, unitB: string) => {
    const unit = unitA ?? unitB;
    const [x, y] = unitA ? [a1, a2] : [b1, b2];
    const range = y === undefined ? x : value(x) <= value(y) ? `${x}–${y}` : `${y}–${x}`;
    // Narrow no-break space: the unit never wraps away or stretches in a justified line
    return `\u2066${range}\u202F°${unit}\u2069`;
  });
}
