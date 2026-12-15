import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ cleanup: undefined as undefined | (() => void), invalidate: vi.fn() }));
vi.mock("react", () => ({
  useRef: (current: unknown) => ({ current }),
  useEffect: (effect: () => undefined | (() => void)) => {
    state.cleanup = effect();
  },
}));
vi.mock("@tanstack/react-query", () => ({ useQueryClient: () => ({ invalidateQueries: state.invalidate }) }));

import { isNamePending, usePendingNameRefresh } from "./use-pending-name-refresh";

describe("pending name refresh", () => {
  it("keeps watching claimed work until the server returns a final result", () => {
    expect(isNamePending({ status: "pending" })).toBe(true);
    expect(isNamePending({ status: "running" })).toBe(true);
    expect(isNamePending({ status: "suggested" })).toBe(false);
    expect(isNamePending({ status: "unavailable" })).toBe(false);
    expect(isNamePending(null)).toBe(false);
  });
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal("document", { visibilityState: "visible" });
    state.invalidate.mockReset().mockResolvedValue(undefined);
  });
  afterEach(() => {
    state.cleanup?.();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });
  it("refreshes pending names at most twelve times and stops on cleanup", async () => {
    usePendingNameRefresh("p", ["v"], ["projects", "p", "datasets"]);
    await vi.advanceTimersByTimeAsync(100_000);
    expect(state.invalidate).toHaveBeenCalledTimes(12);
    expect(state.invalidate).toHaveBeenCalledWith({ queryKey: ["projects", "p", "datasets"] });
    state.cleanup?.();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(state.invalidate).toHaveBeenCalledTimes(12);
  });
  it("does not refresh when there are no pending names", async () => {
    usePendingNameRefresh("p", [], ["papers"]);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(state.invalidate).not.toHaveBeenCalled();
  });
});
