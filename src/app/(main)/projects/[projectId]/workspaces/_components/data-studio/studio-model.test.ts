import { describe, expect, it } from "vitest";

import { formatJobErrorMessage, isBareExceptionName, jobErrorCode } from "@/lib/api/services/fetch-data-ask";
import type { ProjectWorkspace } from "@/lib/api/services/fetch-workspaces";
import { ApiError } from "@/types/api";

import {
  deriveSealControl,
  deriveStudioPhase,
  FULL_SCREEN_STORAGE_KEY,
  formatColumnTypeMark,
  isNumericType,
  isStudioBroken,
  readFullScreenPreference,
  workspaceLabel,
  writeFullScreenPreference,
} from "./studio-model";

const makeWorkspace = (id: string, kind: string, name = id): ProjectWorkspace => ({
  id,
  project_id: "proj-1",
  kind,
  name,
  last_seq: 0,
  assignee_user_id: null,
  due: null,
});

describe("workspaceLabel", () => {
  it("numbers workspaces 1-based within each kind in list API order", () => {
    const list = [
      makeWorkspace("w1", "data", "Wine exploration"),
      makeWorkspace("w2", "question", "Main hypothesis"),
      makeWorkspace("w3", "data", "Bank marketing"),
      makeWorkspace("w4", "design", "Randomized split"),
      makeWorkspace("w5", "execution", "Primary run"),
      makeWorkspace("w6", "data", "Third dataset"),
    ];

    expect(workspaceLabel(list, list[0])).toBe("DATA-1");
    expect(workspaceLabel(list, list[1])).toBe("QUESTION-1");
    expect(workspaceLabel(list, list[2])).toBe("DATA-2");
    expect(workspaceLabel(list, list[3])).toBe("DESIGN-1");
    expect(workspaceLabel(list, list[4])).toBe("EXECUTION-1");
    expect(workspaceLabel(list, list[5])).toBe("DATA-3");
  });

  it("falls back to index 1 and uppercased prefix for unknown kinds or missing items", () => {
    const custom = makeWorkspace("wx", "custom");
    expect(workspaceLabel([], custom)).toBe("CUSTOM-1");
  });
});

describe("status and seal control derivation", () => {
  it("derives studio phase from checked, checking, and broken file state", () => {
    expect(deriveStudioPhase({ checked: false, checking: false })).toBe("empty");
    expect(deriveStudioPhase({ checked: false, checking: true })).toBe("checking");
    expect(deriveStudioPhase({ checked: true, checking: true })).toBe("checking");
    expect(deriveStudioPhase({ checked: true, checking: false })).toBe("ready");
    expect(deriveStudioPhase({ checked: false, checking: false, broken: true })).toBe("ready");
  });

  it("maps 409 DATASET_FILE_MISSING from progress to broken state", () => {
    const progress409 = new ApiError(
      409,
      "DATASET_FILE_MISSING",
      "The file of this dataset version is no longer in storage; upload it again.",
    );

    expect(isStudioBroken({ progressError: progress409 })).toBe(true);
    expect(isStudioBroken({ progressError: progress409, checking: true })).toBe(false);
    expect(isStudioBroken({ progressError: new ApiError(500, "INTERNAL_ERROR", "boom") })).toBe(false);
    expect(isStudioBroken({ checksErrorCode: "DATASET_FILE_MISSING" })).toBe(true);
  });

  it("derives header seal button states and tooltips", () => {
    expect(
      deriveSealControl({ phase: "empty", broken: false, canWrite: true, sealStatus: "not_sealed" }),
    ).toMatchObject({ label: "Not sealed", clickable: false });
    expect(
      deriveSealControl({ phase: "checking", broken: false, canWrite: true, sealStatus: "not_sealed" }),
    ).toMatchObject({ label: "Not sealed", clickable: false });
    expect(
      deriveSealControl({ phase: "ready", broken: false, canWrite: true, sealStatus: "not_sealed" }),
    ).toMatchObject({ label: "Not sealed", clickable: true, tone: "idle" });
    expect(
      deriveSealControl({ phase: "ready", broken: false, canWrite: false, sealStatus: "not_sealed" }),
    ).toMatchObject({ label: "Not sealed", clickable: false });
    expect(deriveSealControl({ phase: "ready", broken: false, canWrite: true, sealStatus: "sealed" })).toMatchObject({
      label: "Sealed",
      clickable: false,
      tone: "sealed",
    });
  });
});

describe("full-screen preference persistence", () => {
  it("reads and writes full-screen state safely and handles storage errors", () => {
    const store = new Map<string, string>();
    const fakeStorage = {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        store.set(key, value);
      },
    };
    expect(readFullScreenPreference(fakeStorage)).toBe(false);
    writeFullScreenPreference(true, fakeStorage);
    expect(store.get(FULL_SCREEN_STORAGE_KEY)).toBe("1");
    expect(readFullScreenPreference(fakeStorage)).toBe(true);
    writeFullScreenPreference(false, fakeStorage);
    expect(readFullScreenPreference(fakeStorage)).toBe(false);

    const throwingStorage = {
      getItem: () => {
        throw new Error("denied");
      },
      setItem: () => {
        throw new Error("denied");
      },
    };
    expect(readFullScreenPreference(throwingStorage)).toBe(false);
    expect(() => writeFullScreenPreference(true, throwingStorage)).not.toThrow();
  });
});

describe("helper utilities", () => {
  it("maps backend schema types and dtypes to short UI labels", () => {
    expect(formatColumnTypeMark("integer")).toBe("#");
    expect(formatColumnTypeMark("int64")).toBe("#");
    expect(isNumericType("integer")).toBe(true);
    expect(isNumericType("text")).toBe(false);
    expect(formatColumnTypeMark("number")).toBe("1.2");
    expect(formatColumnTypeMark("float64")).toBe("1.2");
    expect(formatColumnTypeMark("text")).toBe("Abc");
    expect(formatColumnTypeMark("string")).toBe("Abc");
    expect(formatColumnTypeMark("boolean")).toBe("T/F");
    expect(formatColumnTypeMark("datetime")).toBe("date");
    expect(formatColumnTypeMark("timestamp")).toBe("date");
    expect(formatColumnTypeMark(null)).toBe("col");
  });

  it("formats failed job errors including bare exception type names", () => {
    expect(isBareExceptionName("RuntimeError")).toBe(true);
    expect(isBareExceptionName("KeyError")).toBe(true);
    expect(isBareExceptionName("Dataset file missing")).toBe(false);
    expect(isBareExceptionName("bad")).toBe(false);

    expect(formatJobErrorMessage({ error: "RuntimeError" }, "Checks")).toBe("Checks failed: RuntimeError");
    expect(formatJobErrorMessage({ error: "Column class has only one value" }, "Checks")).toBe(
      "Column class has only one value",
    );
    expect(
      formatJobErrorMessage({ error: { code: "DATASET_FILE_MISSING", message: "The file is gone." } }, "Checks"),
    ).toBe("The file is gone.");
    expect(jobErrorCode({ error: { code: "DATASET_FILE_MISSING", message: "gone" } })).toBe("DATASET_FILE_MISSING");
    expect(jobErrorCode({ error: "plain" })).toBeNull();
  });
});
