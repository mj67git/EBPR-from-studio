/**
 * Parts of one whole for a donut: the largest ones by name, largest first, and the rest added up
 * as «سایر», so a ring never has more parts than its colours can keep apart. Empty parts are left
 * out; a single part over the limit is shown by its own name rather than as «سایر» of one.
 */
export interface Part {
  key: string;
  label: string;
  value: number;
}

export function foldParts<P extends Part>(parts: P[], max: number): Array<P | (Part & { otherKeys: string[] })> {
  const sorted = parts.filter((p) => p.value > 0).sort((a, b) => b.value - a.value);
  if (sorted.length <= max + 1) return sorted;
  const rest = sorted.slice(max);
  return [...sorted.slice(0, max), { key: 'OTHER', label: 'سایر', value: rest.reduce((n, p) => n + p.value, 0), otherKeys: rest.map((p) => p.key) }];
}
