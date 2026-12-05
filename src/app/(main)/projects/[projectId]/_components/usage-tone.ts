/** Colour of a usage bar: primary while there is room, amber near the limit, destructive when almost gone. */
export function usageBarClass(percent: number) {
  if (percent >= 90) return "bg-destructive";
  if (percent >= 80) return "bg-amber-500";
  return "bg-primary";
}
