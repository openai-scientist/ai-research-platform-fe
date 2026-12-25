/** Below this many rows kept aside, a result often stays unclear when it is confirmed. */
export const FEW_ROWS_ASIDE = 30;

/**
 * What the setup of a data run means for confirming a result later, said before the run starts.
 * Null when enough rows are kept aside, or when nothing can be told yet.
 */
export function confirmationNotice({
  aim,
  outcome,
  rows,
  percent,
}: {
  /** As the run is started with it; only "predict_or_test" keeps rows aside. */
  aim: string;
  outcome: string;
  rows: number | null;
  /** The share kept aside; null while the agent is left to suggest it. */
  percent: number | null;
}): string | null {
  if (aim !== "predict_or_test")
    return "No rows are kept aside in this run. What it finds is an idea to test, and this data cannot confirm it later.";
  if (!outcome.trim())
    return "Without a target, no rows are kept aside yet. Choose one before the agent explores the data, or its results cannot be confirmed on this data.";
  if (rows === null) return null;
  const aside = Math.round((rows * (percent ?? 20)) / 100);
  if (aside >= FEW_ROWS_ASIDE) return null;
  return `Only about ${aside} ${aside === 1 ? "row" : "rows"} would be kept aside to confirm a result. With so few, the answer often stays unclear. More data gives a clearer one.`;
}
