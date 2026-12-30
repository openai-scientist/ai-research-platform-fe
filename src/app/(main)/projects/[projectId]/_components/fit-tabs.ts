/**
 * Which tabs of a row are drawn when not all of them fit, by index and in their own order: the first
 * ones, always with the active one. The others wait behind a "+n" button `more` wide.
 */
export function fitTabs(widths: readonly number[], available: number, more: number, active: number): number[] {
  const all = widths.map((_, index) => index);
  if (widths.reduce((sum, width) => sum + width, 0) <= available) return all;
  let room = available - more - (widths[active] ?? 0);
  const shown = new Set(active in widths ? [active] : []);
  for (const index of all) {
    if (index === active) continue;
    room -= widths[index];
    if (room < 0) break;
    shown.add(index);
  }
  return all.filter((index) => shown.has(index));
}
