export const FAMILY_CARDS = [
  {
    value: "predict",
    label: "Predict",
    roles: "Target + Predictors",
    requiredRoles: ["target", "predictors"] as readonly string[],
    desc: "Forecast an outcome on unseen records",
  },
  {
    value: "effect",
    label: "Effect (Causal)",
    roles: "Exposure → Outcome",
    requiredRoles: ["exposure", "outcome"] as readonly string[],
    desc: "Estimate causal impact of an intervention",
  },
  {
    value: "associate",
    label: "Associate",
    roles: "X ↔ Y",
    requiredRoles: ["x", "y"] as readonly string[],
    desc: "Quantify relationship between variables",
  },
  {
    value: "compare",
    label: "Compare",
    roles: "Group + Measure",
    requiredRoles: ["group", "measure"] as readonly string[],
    desc: "Compare distributions across cohorts",
  },
  {
    value: "describe",
    label: "Describe",
    roles: "Target",
    requiredRoles: ["target"] as readonly string[],
    desc: "Characterize prevalence or baseline rates",
  },
  {
    value: "explore",
    label: "Explore",
    roles: "Features",
    requiredRoles: ["features"] as readonly string[],
    desc: "Discover structure without fixed claims",
  },
] as const;

/** What a question asks for, from its own words; a question that says nothing else describes. */
export function familyOfQuestion(text: string): (typeof FAMILY_CARDS)[number]["value"] {
  const said = text.toLowerCase();
  if (/\b(predict|forecast|classify|anticipate)/.test(said)) return "predict";
  if (/\b(effect of|impact of|caus(e|es|ed|al)|lead to|leads to)\b/.test(said)) return "effect";
  if (/\b(differ|differs|difference|differences|compare|compared|higher|lower|unlike|between groups)\b/.test(said))
    return "compare";
  if (/\b(associat\w*|relat\w*|correlat\w*|vary with|varies with)\b/.test(said)) return "associate";
  return "describe";
}

/** The one column a question names in words ("customer state" for customer_state), if only one. */
export function columnNamedIn(text: string, columns: readonly string[]): string | null {
  const said = ` ${text.toLowerCase().replace(/[^a-z0-9]+/g, " ")} `;
  const named = columns.filter((column) => said.includes(` ${column.toLowerCase().replace(/[^a-z0-9]+/g, " ")} `));
  return named.length === 1 ? named[0] : null;
}
