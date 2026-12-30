/** Neighbours that say the same are one row, counted; the newest stays. */
export function mergeRepeats<T>(items: readonly T[], keyOf: (item: T) => string): { item: T; times: number }[] {
  const rows: { item: T; key: string; times: number }[] = [];
  for (const item of items) {
    const key = keyOf(item);
    const last = rows.at(-1);
    if (last?.key === key) last.times++;
    else rows.push({ item, key, times: 1 });
  }
  return rows;
}
