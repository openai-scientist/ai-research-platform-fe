import type { ConfigurationSetting } from "@/lib/api/services/workspace-configuration";

import { valuesEqual } from "../../../projects/[projectId]/workspaces/_components/config-drafts-model";

const MODEL_KEYS = new Set(["agent.allowed_models", "critic.allowed_models"]);
const LIMIT_KEYS = new Set([
  "execution.run_minutes_limit",
  "design.alpha",
  "cleaning.auto_assumption",
  "cleaning.confirm_destructive",
]);

export const isModelListKey = (key: string) => MODEL_KEYS.has(key);
export const isLimitKey = (key: string) => LIMIT_KEYS.has(key);
export const isThresholdKey = (key: string) => key.startsWith("data.");

export interface NumberRule {
  integer: boolean;
  /** An empty field is a value of its own (null). */
  nullable: boolean;
  min?: number;
  max?: number;
  exclusiveMin?: number;
  exclusiveMax?: number;
}

type Schema = Record<string, unknown>;

const bound = (value: unknown) => (typeof value === "number" ? value : undefined);

/** What the value schema of a numeric setting allows, or null when it is not a number. */
export function numberRule(schema: Schema): NumberRule | null {
  const branches = Array.isArray(schema.anyOf) ? (schema.anyOf as Schema[]) : [schema];
  const number = branches.find((branch) => branch.type === "number" || branch.type === "integer");
  if (!number) return null;
  return {
    integer: number.type === "integer",
    nullable: branches.some((branch) => branch.type === "null"),
    min: bound(number.minimum),
    max: bound(number.maximum),
    exclusiveMin: bound(number.exclusiveMinimum),
    exclusiveMax: bound(number.exclusiveMaximum),
  };
}

export function describeRange(rule: NumberRule): string {
  const parts: string[] = [];
  if (rule.exclusiveMin !== undefined) parts.push(`greater than ${rule.exclusiveMin}`);
  if (rule.min !== undefined) parts.push(`at least ${rule.min}`);
  if (rule.exclusiveMax !== undefined) parts.push(`less than ${rule.exclusiveMax}`);
  if (rule.max !== undefined) parts.push(`at most ${rule.max}`);
  return parts.join(" and ");
}

export type Parsed = { ok: true; value: number | null } | { ok: false; message: string };

const INTEGER = /^-?\d+$/;
const DECIMAL = /^-?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/;

export function parseNumber(raw: string, rule: NumberRule): Parsed {
  const text = raw.trim();
  if (!text && rule.nullable) return { ok: true, value: null };
  const range = describeRange(rule);
  const message = `Enter a ${rule.integer ? "whole number" : "number"}${range ? ` ${range}` : ""}.`;
  if (!(rule.integer ? INTEGER : DECIMAL).test(text)) return { ok: false, message };
  const value = Number(text);
  const outside =
    !Number.isFinite(value) ||
    (rule.min !== undefined && value < rule.min) ||
    (rule.max !== undefined && value > rule.max) ||
    (rule.exclusiveMin !== undefined && value <= rule.exclusiveMin) ||
    (rule.exclusiveMax !== undefined && value >= rule.exclusiveMax);
  return outside ? { ok: false, message } : { ok: true, value };
}

/** Why the first typed number that cannot be saved is refused, or null when all can. */
export function firstInvalidNumber(
  textDrafts: Record<string, string>,
  settings: ReadonlyMap<string, ConfigurationSetting>,
): string | null {
  for (const [key, raw] of Object.entries(textDrafts)) {
    const setting = settings.get(key);
    const rule = setting && numberRule(setting.value_schema);
    if (!setting || !rule) continue;
    const parsed = parseNumber(raw, rule);
    if (!parsed.ok) return `${setting.title}: ${parsed.message}`;
  }
  return null;
}

/** The longest model name the schema of a list of names takes. */
export function maxNameLength(schema: Schema): number | undefined {
  return bound((schema.items as Schema | undefined)?.maxLength);
}

export type AddedName = { ok: true; names: string[] } | { ok: false; message: string };

export function addModelName(names: readonly string[], raw: string, maxLength?: number): AddedName {
  const name = raw.trim();
  if (!name) return { ok: true, names: [...names] };
  if (maxLength !== undefined && name.length > maxLength) {
    return { ok: false, message: `A model name can be up to ${maxLength} characters.` };
  }
  if (names.includes(name)) return { ok: false, message: `${name} is already in the list.` };
  return { ok: true, names: [...names, name] };
}

/** The saved value is not the one that would be in force with nothing set here. */
export const isChangedFromDefault = (setting: ConfigurationSetting) => !valuesEqual(setting.value, setting.inherited);

/** The help every setting of the list carries, or null when they differ: then each shows its own. */
export function sharedHelp(settings: readonly ConfigurationSetting[]): string | null {
  const first = settings[0]?.help;
  return first && settings.every((setting) => setting.help === first) ? first : null;
}

export function filterThresholds(
  settings: readonly ConfigurationSetting[],
  {
    query,
    changedOnly,
    edited,
    ignoreHelp,
  }: { query: string; changedOnly: boolean; edited: ReadonlySet<string>; ignoreHelp: boolean },
): ConfigurationSetting[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return settings.filter((setting) => {
    // An edited row stays in sight, so a change is never hidden by the filter it was made under.
    if (changedOnly && !isChangedFromDefault(setting) && !edited.has(setting.key)) return false;
    const text = `${setting.title} ${setting.key} ${ignoreHelp ? "" : setting.help}`.toLowerCase();
    return words.every((word) => text.includes(word));
  });
}

export interface ThresholdGroup {
  /** The first word of the keys in it, or "Other" for the words only one key starts with. */
  name: string;
  items: ConfigurationSetting[];
}

const prefixOf = (key: string) => key.replace(/^data\./, "").split("_")[0];

/** Groups by the first word of the key. `all` decides the groups, so filtering never regroups a row. */
export function groupThresholds(
  shown: readonly ConfigurationSetting[],
  all: readonly ConfigurationSetting[],
): ThresholdGroup[] {
  const sizes = new Map<string, number>();
  for (const setting of all) sizes.set(prefixOf(setting.key), (sizes.get(prefixOf(setting.key)) ?? 0) + 1);
  const groups = new Map<string, ConfigurationSetting[]>();
  const other: ConfigurationSetting[] = [];
  for (const setting of shown) {
    const prefix = prefixOf(setting.key);
    if ((sizes.get(prefix) ?? 0) < 2) {
      other.push(setting);
      continue;
    }
    const name = prefix.charAt(0).toUpperCase() + prefix.slice(1);
    const items = groups.get(name);
    if (items) items.push(setting);
    else groups.set(name, [setting]);
  }
  const out = [...groups].map(([name, items]) => ({ name, items })).sort((a, b) => a.name.localeCompare(b.name));
  if (other.length > 0) out.push({ name: "Other", items: other });
  return out;
}

/** The cleaning switches: what each costs when it is on the looser side. */
export const CLEANING_CONSEQUENCES: Record<string, { loosenedWhen: boolean; text: string }> = {
  "cleaning.auto_assumption": {
    loosenedWhen: true,
    text: "Turning this on lets the agent change values in auto mode without evidence and without your approval.",
  },
  "cleaning.confirm_destructive": {
    loosenedWhen: false,
    text: "Turning this off lets the agent drop or merge rows in auto mode without your approval.",
  },
};

export function formatPlatformValue(value: unknown): string {
  if (value === null || value === undefined) return "Default";
  if (typeof value === "boolean") return value ? "On" : "Off";
  if (Array.isArray(value)) return value.length ? value.join(", ") : "None";
  return String(value);
}
