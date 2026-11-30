/** Colour of a usage bar: green while there is room, amber when it is filling, red when it is nearly gone. */
export function usageBarClass(percent: number) {
  if (percent >= 90) return "bg-red-500";
  if (percent >= 70) return "bg-amber-500";
  return "bg-emerald-500";
}
