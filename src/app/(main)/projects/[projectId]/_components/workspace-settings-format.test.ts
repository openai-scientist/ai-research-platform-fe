import { describe, expect, it } from "vitest";

import { timeZoneLabel, timeZoneOptions } from "./workspace-settings-format";

const at = new Date("2026-01-15T00:00:00Z");

describe("timeZoneLabel", () => {
  it("reads old names as the current ones", () => {
    expect(timeZoneLabel("Asia/Saigon", at)).toBe("Ho Chi Minh City (GMT+7)");
    expect(timeZoneLabel("Asia/Ho_Chi_Minh", at)).toBe("Ho Chi Minh City (GMT+7)");
    expect(timeZoneLabel("Asia/Calcutta", at)).toBe("Kolkata (GMT+5:30)");
    expect(timeZoneLabel("Asia/Katmandu", at)).toBe("Kathmandu (GMT+5:45)");
    expect(timeZoneLabel("Asia/Rangoon", at)).toBe("Yangon (GMT+6:30)");
    expect(timeZoneLabel("Europe/Kiev", at)).toBe("Kyiv (GMT+2)");
  });

  it("reads other zones by their last part and offset", () => {
    expect(timeZoneLabel("America/New_York", at)).toBe("New York (GMT-5)");
    expect(timeZoneLabel("UTC", at)).toBe("UTC (GMT+0)");
  });
});

describe("timeZoneOptions", () => {
  it("shows a city once and keeps the saved value", () => {
    expect(timeZoneOptions(["Asia/Saigon"], "Asia/Ho_Chi_Minh", at)).toEqual([
      { value: "Asia/Ho_Chi_Minh", label: "Ho Chi Minh City (GMT+7)" },
    ]);
  });

  it("keeps a listed value when another zone is saved", () => {
    expect(timeZoneOptions(["Asia/Saigon"], "UTC", at).map((o) => o.value)).toEqual(["Asia/Saigon", "UTC"]);
  });

  it("adds the region when two would read the same", () => {
    const labels = timeZoneOptions(["Asia/Istanbul", "Europe/Istanbul"], "Europe/Istanbul", at);
    expect(labels.map((o) => o.label.replace(/ \(.*/, ""))).toEqual(["Istanbul, Asia", "Istanbul, Europe"]);
  });
});
