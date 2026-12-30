/** The badge a kind of work shows, in the order the words are looked for. */
const BADGES: readonly { badge: string; words: RegExp; dataOnly?: boolean }[] = [
  { badge: "Checking", words: /\b(conclude|check|audit|critic|contradict)\b/i },
  { badge: "Reviewing", words: /\b(review|skeptic)\b/i },
  { badge: "Searching", words: /\b(search|catalog|candidate)\b/i },
  { badge: "Reading", words: /\b(read|skill|document|guide|load)\b/i },
  { badge: "Intake", words: /\b(seal|intake|ingest)\b/i, dataOnly: true },
  { badge: "Mapping", words: /\b(meaning|role|dictionary|context|unit)\b/i },
  { badge: "Profiling", words: /\b(survey|profile)\b/i, dataOnly: true },
  { badge: "Diagnosing", words: /\b(diagnos|finding|coverage|outlier|range)\b/i },
  { badge: "Cleaning", words: /\b(treat|clean|recipe|preview)\b/i, dataOnly: true },
  { badge: "Exploring", words: /\b(explor|eda|chart|feature|pattern|multiverse)\b/i },
  { badge: "Validating", words: /\b(verif|validat|compar)\b/i },
  { badge: "Handoff", words: /\b(handoff|timing|publish)\b/i },
];

/**
 * What the agent is doing in one word, guessed from the step's name and the line shown under it.
 * A step named after the handoff is the handoff, whatever else its line mentions. A Hypothesis run
 * never cleans, profiles or takes in data, so it never gets those badges.
 */
export function activityBadge(label: string, line: string, questionWorkflow: boolean): string | null {
  if (/\b(handoff|publish|publication)\b/i.test(label)) return "Handoff";
  const probe = `${label} ${line}`;
  return BADGES.find((item) => !(questionWorkflow && item.dataOnly) && item.words.test(probe))?.badge ?? null;
}
