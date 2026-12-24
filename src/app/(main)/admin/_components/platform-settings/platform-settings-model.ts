import type { PlatformSettings } from "@/lib/api/services/fetch-admin";

/** What the forms edit. The rate stays as typed text, so a large number is never rounded by a float. */
export interface FormValues {
  domains: string[];
  creditRate: string;
}

/** Which screen edits a field: sign-up in Settings, the credit rate on Models & Providers. */
export type SettingsScope = "sign-up" | "credit-rate";

export const CREDIT_RATE_ID = "platform-credit-rate";

const MAX_DIGITS = 15;
const DOMAIN = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/;

export function toForm(settings: PlatformSettings): FormValues {
  return {
    domains: [...settings.allowed_signup_domains],
    creditRate: String(settings.credits_per_million_tokens),
  };
}

/** Whether the field this screen edits differs from the saved one. */
export function isDirty(form: FormValues, saved: FormValues, scope: SettingsScope) {
  if (scope === "credit-rate") return form.creditRate !== saved.creditRate;
  return JSON.stringify(form.domains) !== JSON.stringify(saved.domains);
}

/** The whole number the text holds, or null when it is not one. */
export function parseWholeNumber(text: string): number | null {
  const value = text.trim();
  if (!/^\d+$/.test(value) || value.replace(/^0+(?=\d)/, "").length > MAX_DIGITS) return null;
  return Number(value);
}

/** A sign-up domain as the backend will compare it: lower case, no "@". Null when it is not a domain. */
export function normalizeDomain(text: string): string | null {
  const domain = text.trim().toLowerCase().replace(/^@/, "");
  return DOMAIN.test(domain) ? domain : null;
}

/** Why the form can't be saved from this screen, or null when it can. */
export function problemOf(form: FormValues, scope: SettingsScope): string | null {
  if (scope === "sign-up" || parseWholeNumber(form.creditRate) !== null) return null;
  return "The credit rate must be a whole number, at least 0.";
}

/**
 * The body of a save from one screen: the settings as the server has them now, with only this screen's field taken
 * from the form, so a screen never sends a stale value for a field it does not show.
 */
export function mergeForSave(latest: PlatformSettings, form: FormValues, scope: SettingsScope): PlatformSettings {
  if (scope === "sign-up") return { ...latest, allowed_signup_domains: form.domains };
  return { ...latest, credits_per_million_tokens: Number(form.creditRate.trim()) };
}
