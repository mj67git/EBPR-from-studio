/**
 * One way of writing numbers in Persian product names: Latin digits, «.» as the decimal point
 * and a space before «%» («امپرازول پلت 8.5 %»). Word shows a Persian decimal typed in reverse
 * («5/8%») correctly in RTL, the browser does not; the English name settles which number is meant.
 */
const toLatin = (s: string) =>
  s.replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0)).replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660));

export function normalizeProductName(nameFa: string, nameEn = ''): string {
  const en = toLatin(nameEn);
  return toLatin(nameFa)
    .replace(/(\d+)\s*[/٫]\s*(\d+)/g, (m, a: string, b: string) =>
      en.includes(`${b}.${a}`) ? `${b}.${a}` : en.includes(`${a}.${b}`) || m.includes('٫') ? `${a}.${b}` : m
    )
    .replace(/(\d)\s*[%٪]/g, '$1 %')
    .replace(/[ \t]+/g, ' ')
    .trim();
}

/** A Persian name as it is compared: one way of writing numbers, spaces, «ی» and «ک», no half-spaces */
export const productNameKey = (nameFa: string) =>
  normalizeProductName(nameFa).replace(/ي/g, 'ی').replace(/ك/g, 'ک').replace(/‌/g, ' ').replace(/ +/g, ' ').trim();

/**
 * Another product with this Persian name on the line (by the latest version of each product), or
 * undefined. Two products of one line never share a name: the batch list groups by it.
 */
export function productNamedOnLine<T extends { productId: string; unitId: string; nameFa: string; version: number }>(
  mbrs: T[],
  candidate: { productId?: string; unitId: string; nameFa: string }
): T | undefined {
  const key = productNameKey(candidate.nameFa);
  const latest = new Map<string, T>();
  for (const m of mbrs) if (m.productId !== candidate.productId && (latest.get(m.productId)?.version ?? -1) < m.version) latest.set(m.productId, m);
  return [...latest.values()].find((m) => m.unitId === candidate.unitId && productNameKey(m.nameFa) === key);
}
