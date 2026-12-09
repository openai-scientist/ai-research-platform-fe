import { afterEach, describe, expect, it, vi } from "vitest";

import {
  buildStudioSearchParams,
  parseStudioMode,
  parseWorkflowPhase,
  readWorkspaceModePreference,
  resolveStudioMode,
  writeWorkspaceModePreference,
} from "./workflow-url";

describe("workflow URL & mode persistence helpers", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("parses valid studio modes and rejects unknown values", () => {
    expect(parseStudioMode("workflow")).toBe("workflow");
    expect(parseStudioMode("EXPLORE")).toBe("explore");
    expect(parseStudioMode(" workflow ")).toBe("workflow");
    expect(parseStudioMode("other")).toBeNull();
    expect(parseStudioMode(null)).toBeNull();
  });

  it("parses workflow phases by number (1..8) and by phase key", () => {
    expect(parseWorkflowPhase("1")).toBe(1);
    expect(parseWorkflowPhase("8")).toBe(8);
    expect(parseWorkflowPhase("understand")).toBe(2);
    expect(parseWorkflowPhase("HANDOFF")).toBe(8);
    expect(parseWorkflowPhase("0")).toBeNull();
    expect(parseWorkflowPhase("9")).toBeNull();
    expect(parseWorkflowPhase("choose")).toBeNull();
    expect(parseWorkflowPhase("")).toBeNull();
  });

  it("resolves mode with precedence: URL > localStorage > workflow default", () => {
    expect(resolveStudioMode({ urlMode: "explore", storedMode: "workflow" })).toBe("explore");
    expect(resolveStudioMode({ urlMode: null, storedMode: "explore" })).toBe("explore");
    expect(resolveStudioMode({ urlMode: null, storedMode: null })).toBe("workflow");
  });

  it("builds query strings preserving unrelated params and dropping phase in explore mode", () => {
    expect(buildStudioSearchParams("tab=foo", { mode: "workflow", phase: 2 })).toBe("tab=foo&mode=workflow&phase=2");
    expect(buildStudioSearchParams("tab=foo&mode=workflow&phase=4", { mode: "explore" })).toBe("tab=foo&mode=explore");
    expect(buildStudioSearchParams("", { mode: "workflow", phase: 1 })).toBe("mode=workflow&phase=1");
  });

  it("reads and writes per-workspace mode preference and tolerates storage errors", () => {
    const store = new Map<string, string>();
    vi.stubGlobal("window", {
      localStorage: {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, value: string) => store.set(key, value),
      },
    });

    expect(readWorkspaceModePreference("ws-1")).toBeNull();
    writeWorkspaceModePreference("ws-1", "explore");
    expect(readWorkspaceModePreference("ws-1")).toBe("explore");
    expect(readWorkspaceModePreference("ws-2")).toBeNull();

    // Throwing localStorage must never throw out of the helpers
    vi.stubGlobal("window", {
      localStorage: {
        getItem: () => {
          throw new Error("SecurityError");
        },
        setItem: () => {
          throw new Error("QuotaExceededError");
        },
      },
    });
    expect(readWorkspaceModePreference("ws-1")).toBeNull();
    expect(() => writeWorkspaceModePreference("ws-1", "workflow")).not.toThrow();
  });
});
