/** Explore's data and analysis accents. Keep action required distinct from completed work. */
export const dswTone = {
  data: "border-teal-500/25 bg-teal-500/10 text-teal-800 dark:bg-teal-500/15 dark:text-teal-200",
  analysis: "border-sky-500/25 bg-sky-500/10 text-sky-800 dark:bg-sky-500/15 dark:text-sky-200",
  attention: "border-amber-500/25 bg-amber-500/10 text-amber-800 dark:bg-amber-500/15 dark:text-amber-200",
  complete: "border-emerald-500/25 bg-emerald-500/10 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-200",
  rejected: "border-rose-500/25 bg-rose-500/10 text-rose-800 dark:bg-rose-500/15 dark:text-rose-200",
  dataIcon: "text-teal-700 dark:text-teal-300",
  analysisIcon: "text-sky-700 dark:text-sky-300",
  attentionIcon: "text-amber-700 dark:text-amber-300",
  completeIcon: "text-emerald-700 dark:text-emerald-300",
  selected:
    "bg-sky-500/10 text-sky-800 hover:bg-sky-500/15 hover:text-sky-900 dark:text-sky-200 dark:hover:text-sky-100",
  dataHover: "hover:border-teal-500/40 hover:bg-teal-500/5 dark:hover:bg-teal-500/10",
  analysisHover: "hover:border-sky-500/40 hover:bg-sky-500/5 dark:hover:bg-sky-500/10",
} as const;

export function columnRoleTone(role: string | null | undefined) {
  if (!role || role === "other" || role === "unassigned") {
    return "border-dashed border-border bg-muted/45 text-muted-foreground";
  }
  if (role === "outcome") return dswTone.analysis;
  if (role === "unit" || role === "identifier") {
    return "border-indigo-500/25 bg-indigo-500/10 text-indigo-800 dark:bg-indigo-500/15 dark:text-indigo-200";
  }
  if (role === "time") {
    return "border-cyan-500/25 bg-cyan-500/10 text-cyan-800 dark:bg-cyan-500/15 dark:text-cyan-200";
  }
  return dswTone.data;
}
