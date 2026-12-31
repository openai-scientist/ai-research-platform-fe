/** The answer left out columns because no person has said whether they hold personal data. */
export const waitsForPersonalData = (message: string | null | undefined): boolean =>
  /personal-columns setting|nobody has said yet whether it does/.test(message ?? "");

/** The same notice as a sentence for a reader, with the columns it names. */
export function personalDataNotice(message: string | null | undefined): string {
  const names = /personal-columns setting\): (.+?)\.?$/.exec(message ?? "")?.[1];
  const which = names ? `These columns were left out: ${names}. ` : "";
  return `${which}Say first which columns hold personal data, so that the assistant may read the others.`;
}

/** A failed step without the names the code gives its errors. */
export function plainStepError(message: string | null | undefined): string {
  const text = (message ?? "").trim();
  if (/\bModel request (?:failed|deadline exceeded)\b/i.test(text))
    return "The AI service did not answer. Wait a few minutes, then try again.";
  return text.replace(/^(?:[A-Z][A-Za-z]*(?:Error|Exception)): +/, "");
}
