import { describe, expect, it } from "vitest";

import type { ConfigurationSetting } from "@/lib/api/services/workspace-configuration";

import {
  buildConfigChanges,
  UNSET_SENTINEL,
} from "../../../projects/[projectId]/workspaces/_components/config-drafts-model";
import {
  addModelName,
  filterThresholds,
  firstInvalidNumber,
  formatPlatformValue,
  groupThresholds,
  isLimitKey,
  isModelListKey,
  isThresholdKey,
  numberRule,
  parseNumber,
  sharedHelp,
} from "./platform-config-model";

function setting(key: string, over: Partial<ConfigurationSetting> = {}): ConfigurationSetting {
  return {
    key,
    title: key.replace("data.", "").replaceAll("_", " "),
    help: "A threshold.",
    intent: null,
    applies: "run",
    value_schema: { type: "integer" },
    choices: null,
    value: 1,
    origin: "default",
    set_here: false,
    inherited: 1,
    ...over,
  };
}

const ALPHA = { anyOf: [{ type: "number", exclusiveMinimum: 0, maximum: 0.2 }, { type: "null" }] };

describe("number validation from value_schema", () => {
  const alpha = numberRule(ALPHA);
  const minutes = numberRule({ type: "integer", minimum: 10, maximum: 1440 });

  it("reads bounds and null", () => {
    expect(alpha).toMatchObject({ integer: false, nullable: true, exclusiveMin: 0, max: 0.2 });
    expect(minutes).toMatchObject({ integer: true, nullable: false, min: 10, max: 1440 });
    expect(numberRule({ type: "boolean" })).toBeNull();
  });

  it("takes a level greater than 0 and at most 0.2, or empty", () => {
    if (!alpha) throw new Error("no rule");
    expect(parseNumber("", alpha)).toEqual({ ok: true, value: null });
    expect(parseNumber("0.2", alpha)).toEqual({ ok: true, value: 0.2 });
    expect(parseNumber("1e-3", alpha)).toEqual({ ok: true, value: 0.001 });
    for (const raw of ["0", "0.21", "-0.1", "abc", "0,05"]) expect(parseNumber(raw, alpha).ok).toBe(false);
  });

  it("takes whole numbers inside the range and no empty field", () => {
    if (!minutes) throw new Error("no rule");
    expect(parseNumber(" 240 ", minutes)).toEqual({ ok: true, value: 240 });
    for (const raw of ["", "9", "1441", "10.5", "1e2"]) expect(parseNumber(raw, minutes).ok).toBe(false);
  });

  it("names the first typed value that cannot be saved", () => {
    const settings = new Map([["data.min_cell", setting("data.min_cell")]]);
    expect(firstInvalidNumber({ "data.min_cell": "7" }, settings)).toBeNull();
    expect(firstInvalidNumber({ "data.min_cell": "7.5" }, settings)).toBe("min cell: Enter a whole number.");
  });
});

describe("model names", () => {
  it("adds trimmed, distinct names within the length", () => {
    expect(addModelName(["a"], "  b ")).toEqual({ ok: true, names: ["a", "b"] });
    expect(addModelName(["a"], "   ")).toEqual({ ok: true, names: ["a"] });
    expect(addModelName(["a"], "a").ok).toBe(false);
    expect(addModelName([], "abc", 2).ok).toBe(false);
  });
});

describe("thresholds", () => {
  const all = [
    setting("data.drift_alpha"),
    setting("data.drift_fraction", { value: 3, set_here: true }),
    setting("data.min_cell"),
    setting("data.small_n"),
  ];
  const filter = (over: Partial<Parameters<typeof filterThresholds>[1]>) =>
    filterThresholds(all, { query: "", changedOnly: false, edited: new Set(), ignoreHelp: true, ...over }).map(
      (item) => item.key,
    );

  it("searches title and key, every word", () => {
    expect(filter({ query: "Drift alpha" })).toEqual(["data.drift_alpha"]);
    expect(filter({ query: "threshold" })).toEqual([]);
    expect(filter({ query: "threshold", ignoreHelp: false })).toHaveLength(4);
  });

  it("keeps changed and edited rows under the changed filter", () => {
    expect(filter({ changedOnly: true })).toEqual(["data.drift_fraction"]);
    expect(filter({ changedOnly: true, edited: new Set(["data.min_cell"]) })).toEqual([
      "data.drift_fraction",
      "data.min_cell",
    ]);
  });

  it("groups by the first word, singles together, without regrouping a filtered list", () => {
    expect(groupThresholds(all, all).map((group) => [group.name, group.items.length])).toEqual([
      ["Drift", 2],
      ["Other", 2],
    ]);
    expect(groupThresholds([all[0]], all).map((group) => group.name)).toEqual(["Drift"]);
  });

  it("shows a help once only when every setting carries it", () => {
    expect(sharedHelp(all)).toBe("A threshold.");
    expect(sharedHelp([...all, setting("data.x", { help: "Else." })])).toBeNull();
  });
});

describe("scope handling", () => {
  it("splits the Platform settings by key", () => {
    expect(isModelListKey("agent.allowed_models")).toBe(true);
    expect(isLimitKey("design.alpha")).toBe(true);
    expect(isThresholdKey("data.min_cell")).toBe(true);
    for (const key of ["agent.model", "agent.mode"]) {
      expect(isModelListKey(key) || isLimitKey(key) || isThresholdKey(key)).toBe(false);
    }
  });

  it("sends choices as set and resets as unset", () => {
    expect(
      buildConfigChanges(["design.alpha", "data.min_cell", "cleaning.confirm_destructive"], {
        "design.alpha": null,
        "data.min_cell": UNSET_SENTINEL,
        "cleaning.confirm_destructive": false,
        "not.dirty": 1,
      }),
    ).toEqual({
      set: { "design.alpha": null, "cleaning.confirm_destructive": false },
      unset: ["data.min_cell"],
    });
  });

  it("formats switches and lists for the history", () => {
    expect(formatPlatformValue(false)).toBe("Off");
    expect(formatPlatformValue([])).toBe("None");
    expect(formatPlatformValue(null)).toBe("Default");
  });
});
