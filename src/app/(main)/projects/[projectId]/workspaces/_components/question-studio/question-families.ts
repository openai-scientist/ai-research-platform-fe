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
