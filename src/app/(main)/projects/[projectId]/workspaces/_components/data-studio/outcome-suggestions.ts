const IDENTIFIER = /(^|_)(id|uuid|email|phone|name|date|timestamp)(_|$)/i;
const OUTCOME =
  /(^|_)(score|outcome|result|completed|rating|target|class|label|churn|status|quality|approved|default|demand|y)(_|$)/i;

/**
 * Up to four columns that may be the outcome to predict: the ones named like an outcome, then the last column, then
 * the first ones. A column that only tells rows apart (an ID, a name, a date) is never offered while others exist.
 */
export function suggestOutcomeColumns(names: readonly string[]): string[] {
  const measured = names.filter((name) => !IDENTIFIER.test(name));
  const pool = measured.length > 0 ? measured : names;
  return [...new Set([...pool.filter((name) => OUTCOME.test(name)), ...pool.slice(-1), ...pool])].slice(0, 4);
}
