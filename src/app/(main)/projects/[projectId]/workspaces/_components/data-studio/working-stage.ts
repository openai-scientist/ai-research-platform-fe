/** What the running node says Data Formulator is doing, by the seconds spent so far. */
const STAGES: readonly (readonly [number, string])[] = [
  [0, "Reading the columns…"],
  [3, "Writing Python code…"],
  [8, "Running it on the table…"],
  [14, "Drawing the chart…"],
  [22, "Still working…"],
];

export function workingStage(seconds: number): string {
  let label = STAGES[0][1];
  for (const [from, text] of STAGES) {
    if (seconds >= from) label = text;
  }
  return label;
}
