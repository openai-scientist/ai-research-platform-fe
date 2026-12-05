/** `168` hours as "7 days"; a lifetime that is not whole days stays in hours. */
export function formatLifetime(hours: number) {
  if (hours >= 24 && hours % 24 === 0) return `${hours / 24} ${hours === 24 ? "day" : "days"}`;
  return `${hours} ${hours === 1 ? "hour" : "hours"}`;
}
