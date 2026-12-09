import { describe, expect, it } from "vitest";

import {
  flattenExplanationForChain,
  formatResultCell,
  inferColumnPercentMode,
  isPercentLikeColumn,
  parseExplanation,
  tokenizeFormattedText,
} from "./explore-format";

describe("explore-format", () => {
  describe("isPercentLikeColumn & inferColumnPercentMode", () => {
    it("identifies percent/rate columns without false positives on rating or duration", () => {
      expect(isPercentLikeColumn("subscription_rate")).toBe(true);
      expect(isPercentLikeColumn("yes_pct")).toBe(true);
      expect(isPercentLikeColumn("Conversion (%)")).toBe(true);
      expect(isPercentLikeColumn("churnRate")).toBe(true);
      expect(isPercentLikeColumn("market_share")).toBe(true);

      expect(isPercentLikeColumn("rating")).toBe(false);
      expect(isPercentLikeColumn("duration")).toBe(false);
      expect(isPercentLikeColumn("balance")).toBe(false);
      expect(isPercentLikeColumn("category")).toBe(false);
    });

    it("detects unit-ratio (0-1) vs raw-percent (0-100) columns", () => {
      expect(inferColumnPercentMode("subscription_rate", [0.1169848, 0.254, 0.089])).toBe("unit-ratio");
      expect(inferColumnPercentMode("subscription_rate", [11.69848, 25.4, 8.9])).toBe("raw-percent");
      expect(inferColumnPercentMode("rate_pct", [0.5, 0.8])).toBe("raw-percent");
      expect(inferColumnPercentMode("balance", [100, 200])).toBe("none");
    });
  });

  describe("formatResultCell", () => {
    it("formats percent-like columns to 1 decimal with % and keeps exact tooltip", () => {
      expect(formatResultCell(11.6984804583, { columnName: "yes_pct", percentMode: "raw-percent" })).toEqual({
        display: "11.7%",
        exact: "11.6984804583",
      });

      expect(formatResultCell(0.116984804583, { columnName: "subscription_rate", percentMode: "unit-ratio" })).toEqual({
        display: "11.7%",
        exact: "0.116984804583",
      });
    });

    it("formats string percent values like '11.6984804583%' to '11.7%' with exact tooltip", () => {
      expect(formatResultCell("11.6984804583%")).toEqual({
        display: "11.7%",
        exact: "11.6984804583%",
      });
    });

    it("formats floats to max 2 decimals with thousands separators and exact tooltip", () => {
      expect(formatResultCell(1234.56789, { columnName: "avg_balance" })).toEqual({
        display: "1,234.57",
        exact: "1234.56789",
      });
      expect(formatResultCell(45.2, { columnName: "avg_age" })).toEqual({
        display: "45.2",
        exact: null,
      });
      expect(formatResultCell(0.00421, { columnName: "p_value" })).toEqual({
        display: "0.0042",
        exact: "0.00421",
      });
    });

    it("adds thousands separators to count integers but keeps year/ID columns plain", () => {
      expect(formatResultCell(45211, { columnName: "rows" })).toEqual({
        display: "45,211",
        exact: "45211",
      });
      expect(formatResultCell(2024, { columnName: "year" })).toEqual({
        display: "2024",
        exact: null,
      });
      expect(formatResultCell(1042, { columnName: "customer_id" })).toEqual({
        display: "1042",
        exact: null,
      });
    });
  });

  describe("tokenizeFormattedText", () => {
    it("formats '11.6984804583%' to bold '11.7%' with exact tooltip", () => {
      const tokens = tokenizeFormattedText("Overall subscription rate is 11.6984804583% across 45211 contacts.");
      const pct = tokens.find((t) => t.text === "11.7%");
      const count = tokens.find((t) => t.text === "45,211");
      expect(pct).toEqual({ text: "11.7%", bold: true, exact: "11.6984804583%" });
      expect(count).toEqual({ text: "45,211", bold: true, exact: "45211" });
    });

    it("preserves markdown **bold** while still rounding long floats inside it", () => {
      const tokens = tokenizeFormattedText("Students lead at **28.6789%** conversion.");
      expect(tokens.some((t) => t.text === "28.7%" && t.bold && t.exact === "28.6789%")).toBe(true);
    });

    it("does not mangle ISO dates, years, or identifiers like col_1", () => {
      const tokens = tokenizeFormattedText("From 2024-01-15 in 2024, col_1 averaged 3.14159.");
      const fullText = tokens.map((t) => t.text).join("");
      expect(fullText).toBe("From 2024-01-15 in 2024, col_1 averaged 3.14.");
      expect(tokens.find((t) => t.text === "3.14")).toEqual({ text: "3.14", bold: true, exact: "3.14159" });
    });
  });

  describe("parseExplanation", () => {
    it("parses markdown lead line + '- ' bullets directly", () => {
      const input = [
        "Overall term-deposit subscription is 11.6984804583% across 45,211 rows.",
        "- Students (28.7%) and retired clients (22.8%) subscribe most often.",
        "- Blue-collar workers have the lowest rate at 7.3%.",
      ].join("\n");

      expect(parseExplanation(input)).toEqual({
        lead: "Overall term-deposit subscription is 11.6984804583% across 45,211 rows.",
        bullets: [
          "Students (28.7%) and retired clients (22.8%) subscribe most often.",
          "Blue-collar workers have the lowest rate at 7.3%.",
        ],
      });
    });

    it("splits older plain-text walls on '; ' and sentence ends while keeping decimals and abbreviations intact", () => {
      const input =
        "Subscription rate averages 11.6984804583% across 45211 rows; students lead at 28.68% vs. 7.27% for blue-collar. Duration averages 258.163 seconds, e.g. longer calls convert far better.";

      expect(parseExplanation(input)).toEqual({
        lead: "Subscription rate averages 11.6984804583% across 45211 rows",
        bullets: [
          "Students lead at 28.68% vs. 7.27% for blue-collar.",
          "Duration averages 258.163 seconds, e.g. longer calls convert far better.",
        ],
      });
    });

    it("returns a single lead with no bullets for a concise one-line explanation", () => {
      expect(parseExplanation("Mean balance is 1,362.27 across all accounts.")).toEqual({
        lead: "Mean balance is 1,362.27 across all accounts.",
        bullets: [],
      });
    });

    it("flattens markdown explanations cleanly for the chain summary", () => {
      const md = "Lead finding.\n- First detail.\n- Second detail.";
      expect(flattenExplanationForChain(md)).toBe("Lead finding. First detail. Second detail.");
    });
  });
});
