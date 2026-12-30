const NAMES_ONE = /\b(code ?book|data dictionary|documentation|source document|read ?me)\b/i;
const WANTS_ONE =
  /\b(come|came|have|has|is there|provide|attach|upload|share)\b[^?.]*\b(description|document|paper|report)\b/i;

/** Whether a question of the agent is about a description of the data the person could hand over. */
export function asksForDocument(question: string): boolean {
  return NAMES_ONE.test(question) || WANTS_ONE.test(question);
}
