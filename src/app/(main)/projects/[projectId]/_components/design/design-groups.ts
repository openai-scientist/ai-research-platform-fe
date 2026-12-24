import type { Decisions, RowFilter } from "@/lib/api/services/fetch-design";

type Groups = NonNullable<Decisions["groups"]>;

/** A side no column was chosen for yet: nothing is picked on the researcher's behalf. */
const UNCHOSEN: RowFilter = { column: "", op: "==", value: "" };

/** The columns a side offers: the usable ones, and the one it holds now even if the plan would refuse it. */
export function sideColumns(usable: readonly string[], current: string): string[] {
  return current && !usable.includes(current) ? [current, ...usable] : [...usable];
}

/** The groups after a change to one side's first filter or its name. */
export function patchSide(
  groups: Groups | null | undefined,
  key: "a" | "b",
  patch: Partial<RowFilter>,
  label?: string,
): Groups {
  const base: Groups = groups ?? { a: [UNCHOSEN], b: [UNCHOSEN], a_label: "Group A", b_label: "Group B" };
  const [first = UNCHOSEN, ...rest] = base[key];
  return {
    ...base,
    [key]: [{ ...first, ...patch }, ...rest],
    [`${key}_label`]: label ?? base[`${key}_label`],
  };
}

/** Whether the groups were started and a side still lacks its column, so they cannot be saved. */
export function groupsMissingColumn(groups: Groups | null | undefined): boolean {
  return Boolean(groups && [...groups.a, ...groups.b].some((filter) => !filter.column));
}
