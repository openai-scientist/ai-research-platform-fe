import type { PlatformSettings } from "@/lib/api/services/fetch-admin";

/** What the forms edit. Numbers stay as typed text until they are saved. */
export interface FormValues {
  domains: string[];
  /** US dollars per million tokens. */
  price: string;
  /** The most tokens a project may use in a month. */
  ceiling: string;
}

/** What one form edits: sign-up in Settings, the price and the ceiling on Models & Providers. */
export type SettingsScope = "sign-up" | "price" | "ceiling";

/** The highest ceiling the backend takes. */
export const MOST_TOKENS = 1_000_000_000;
const HIGHEST_PRICE = 1000;
const DOMAIN = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/;

export function toForm(settings: PlatformSettings): FormValues {
  return {
    domains: [...settings.allowed_signup_domains],
    price: String(settings.usd_per_million_tokens),
    ceiling: String(settings.project_token_ceiling),
  };
}

/** Whether the field this form edits differs from the saved one. */
export function isDirty(form: FormValues, saved: FormValues, scope: SettingsScope) {
  if (scope !== "sign-up") return form[scope] !== saved[scope];
  return JSON.stringify(form.domains) !== JSON.stringify(saved.domains);
}

/** The price the text holds, or null when it is not one. */
export function parsePrice(text: string): number | null {
  if (!/^\d+(\.\d*)?$|^\.\d+$/.test(text.trim())) return null;
  const value = Number(text);
  return value <= HIGHEST_PRICE ? value : null;
}

/** The ceiling the text holds, or null when a project cannot have it. */
export function parseCeiling(text: string): number | null {
  if (!/^\d+$/.test(text.trim())) return null;
  const value = Number(text);
  return value > 0 && value <= MOST_TOKENS ? value : null;
}

export const CEILING_PROBLEM = "Enter a ceiling from 1 to 1,000,000,000 tokens.";

/** A sign-up domain as the backend will compare it: lower case, no "@". Null when it is not a domain. */
export function normalizeDomain(text: string): string | null {
  const domain = text.trim().toLowerCase().replace(/^@/, "");
  return DOMAIN.test(domain) ? domain : null;
}

/** Why the form can't be saved from this screen, or null when it can. */
export function problemOf(form: FormValues, scope: SettingsScope): string | null {
  if (scope === "price" && parsePrice(form.price) === null) return "Enter a price from $0 to $1,000.";
  if (scope === "ceiling" && parseCeiling(form.ceiling) === null) return CEILING_PROBLEM;
  return null;
}

/**
 * The body of a save from one screen: the settings as the server has them now, with only this screen's field taken
 * from the form, so a screen never sends a stale value for a field it does not show.
 */
export function mergeForSave(latest: PlatformSettings, form: FormValues, scope: SettingsScope): PlatformSettings {
  if (scope === "sign-up") return { ...latest, allowed_signup_domains: form.domains };
  if (scope === "price") return { ...latest, usd_per_million_tokens: Number(form.price) };
  return { ...latest, project_token_ceiling: Number(form.ceiling) };
}
