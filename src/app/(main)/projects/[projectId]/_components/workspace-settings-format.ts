/** Round the server's decimal money to cents using integers, without floating point arithmetic. */
export function formatWorkspaceMoney(value: string | null) {
  if (value === null || !/^\d+(\.\d{1,6})?$/.test(value)) return "—";
  const [whole, fraction = ""] = value.split(".");
  const micros = BigInt(whole) * BigInt(1_000_000) + BigInt(fraction.padEnd(6, "0"));
  const cents = (micros + BigInt(5_000)) / BigInt(10_000);
  return `$${(cents / BigInt(100)).toLocaleString("en-US")}.${String(cents % BigInt(100)).padStart(2, "0")}`;
}

/** Old names that browsers still list, and the zone each one is now. */
const ZONE_ALIASES: Record<string, string> = {
  "America/Buenos_Aires": "America/Argentina/Buenos_Aires",
  "America/Catamarca": "America/Argentina/Catamarca",
  "America/Cordoba": "America/Argentina/Cordoba",
  "America/Godthab": "America/Nuuk",
  "America/Indianapolis": "America/Indiana/Indianapolis",
  "America/Jujuy": "America/Argentina/Jujuy",
  "America/Louisville": "America/Kentucky/Louisville",
  "America/Mendoza": "America/Argentina/Mendoza",
  "Asia/Calcutta": "Asia/Kolkata",
  "Asia/Katmandu": "Asia/Kathmandu",
  "Asia/Rangoon": "Asia/Yangon",
  "Asia/Saigon": "Asia/Ho_Chi_Minh",
  "Atlantic/Faeroe": "Atlantic/Faroe",
  "Europe/Kiev": "Europe/Kyiv",
  "Pacific/Enderbury": "Pacific/Kanton",
  "Pacific/Ponape": "Pacific/Pohnpei",
  "Pacific/Truk": "Pacific/Chuuk",
};

function currentZone(zone: string) {
  return ZONE_ALIASES[zone] ?? zone;
}

function zoneCity(zone: string) {
  const name = currentZone(zone);
  if (name === "Asia/Ho_Chi_Minh") return "Ho Chi Minh City";
  return name.slice(name.lastIndexOf("/") + 1).replaceAll("_", " ");
}

function zoneOffset(zone: string, at: Date) {
  try {
    const parts = new Intl.DateTimeFormat("en-US", { timeZone: zone, timeZoneName: "shortOffset" }).formatToParts(at);
    const offset = parts.find((part) => part.type === "timeZoneName")?.value;
    return offset === "GMT" ? "GMT+0" : offset;
  } catch {
    return undefined; // a zone this browser does not know
  }
}

function withOffset(name: string, zone: string, at: Date) {
  const offset = zoneOffset(zone, at);
  return offset ? `${name} (${offset})` : name;
}

/** A time zone as people read it: "Ho Chi Minh City (GMT+7)". */
export function timeZoneLabel(zone: string, at = new Date()) {
  return withOffset(zoneCity(zone), zone, at);
}

/**
 * One option per zone, sorted by what is read. The values are the names given, and the saved one wins over its
 * other name. Two zones that would read the same also show their region.
 */
export function timeZoneOptions(zones: readonly string[], saved: string, at = new Date()) {
  const byZone = new Map(zones.map((zone) => [currentZone(zone), zone]));
  byZone.set(currentZone(saved), saved);
  const rows = [...byZone].map(([name, value]) => ({ name, value, label: timeZoneLabel(value, at) }));
  const uses = new Map<string, number>();
  for (const row of rows) uses.set(row.label, (uses.get(row.label) ?? 0) + 1);
  return rows
    .map(({ name, value, label }) => ({
      value,
      label:
        (uses.get(label) ?? 0) > 1
          ? withOffset(`${zoneCity(value)}, ${name.slice(0, name.lastIndexOf("/")).replaceAll("_", " ")}`, value, at)
          : label,
    }))
    .sort((a, b) => a.label.localeCompare(b.label, "en"));
}

export function workspaceMonth(timezone: string) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
  }).formatToParts(new Date());
  return `${parts.find((part) => part.type === "year")?.value}-${parts.find((part) => part.type === "month")?.value}`;
}
