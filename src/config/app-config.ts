import packageJson from "../../package.json";

const currentYear = new Date().getFullYear();
const appName = "BeyondAI Scientist";

export const APP_CONFIG = {
  name: appName,
  shortName: appName,
  tagline: "From a research idea to a validated, evidence-based scientific report.",
  // The brand guidelines ask for this wherever the name appears in a footer or an About page.
  independence: "Independent research platform.",
  // Where people write about their account, their data or these terms.
  contactEmail: "support@beyond8.io.vn",
  version: packageJson.version,
  copyright: `© ${currentYear}, ${appName}.`,
  meta: {
    title: appName,
    description: "From a research idea to a validated, evidence-based scientific report.",
  },
};
