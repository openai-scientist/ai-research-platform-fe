import { toast } from "sonner";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { holdPage, releasePage } from "./leave-guard";
import { type UploadHandlers, UploadQueue } from "./upload-queue";

vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

const file = (name: string) => new File(["a"], name);
const listeners = { add: vi.fn(), remove: vi.fn() };

/** A queue whose sends are answered by hand. */
function setUp(change: Partial<UploadHandlers<string>> = {}) {
  const calls: { name: string; signal: AbortSignal; done: () => void; fail: (error: Error) => void }[] = [];
  const onSent = vi.fn();
  const onFinished = vi.fn();
  const queue = new UploadQueue<string>({
    send: (sent, _progress, signal) =>
      new Promise((resolve, reject) => {
        calls.push({ name: sent.name, signal, done: () => resolve(sent.name), fail: reject });
        signal.addEventListener("abort", () => reject(new Error("aborted")));
      }),
    onSent,
    onFinished,
    nameOf: (name) => name.toUpperCase(),
    fallbackMessage: "Could not upload.",
    ...change,
  });
  const statuses = () => queue.getState().entries.map((entry) => entry.status);
  return { calls, onSent, onFinished, queue, statuses };
}

const settle = () => vi.advanceTimersByTimeAsync(0);

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("window", { addEventListener: listeners.add, removeEventListener: listeners.remove });
});

afterEach(() => {
  releasePage();
  vi.useRealTimers();
  listeners.add.mockReset();
  listeners.remove.mockReset();
  vi.mocked(toast.error).mockReset();
});

describe("UploadQueue", () => {
  it("sends one file at a time and goes on with nobody watching", async () => {
    const { calls, onFinished, onSent, queue, statuses } = setUp();
    const leave = queue.subscribe(vi.fn());
    queue.add([file("a.csv"), file("b.csv")]);
    expect(statuses()).toEqual(["uploading", "queued"]);
    leave();
    calls[0].done();
    await settle();
    expect(calls.map((call) => call.name)).toEqual(["a.csv", "b.csv"]);
    expect(onFinished).not.toHaveBeenCalled();
    calls[1].done();
    await settle();
    expect(onSent).toHaveBeenCalledTimes(2);
    expect(onFinished).toHaveBeenCalledExactlyOnceWith(["a.csv", "b.csv"]);
    expect(queue.getState().entries[1].resultName).toBe("B.CSV");
    await vi.advanceTimersByTimeAsync(3000);
    expect(queue.getState().entries).toEqual([]);
  });

  it("takes files added while it works, one at a time", async () => {
    const { calls, onFinished, queue } = setUp();
    queue.add([file("a.csv")]);
    queue.add([file("b.csv")]);
    expect(calls).toHaveLength(1);
    calls[0].done();
    await settle();
    expect(calls).toHaveLength(2);
    calls[1].done();
    await settle();
    expect(onFinished).toHaveBeenCalledOnce();
  });

  it("holds the tab open until the last file is sent", async () => {
    const { calls, queue } = setUp();
    queue.add([file("a.csv")]);
    expect(listeners.add).toHaveBeenCalledExactlyOnceWith("beforeunload", expect.any(Function));
    expect(listeners.remove).not.toHaveBeenCalled();
    calls[0].done();
    await settle();
    expect(listeners.remove).toHaveBeenCalledOnce();
  });

  it("cancels the file on its way and the one that waits, and sends one again", async () => {
    const { calls, onFinished, queue, statuses } = setUp();
    queue.add([file("a.csv"), file("b.csv")]);
    const [first, second] = queue.getState().entries;
    queue.cancel(second.id);
    queue.cancel(first.id);
    await settle();
    expect(calls[0].signal.aborted).toBe(true);
    expect(statuses()).toEqual(["cancelled"]);
    expect(toast.error).not.toHaveBeenCalled();
    queue.retry(first.id);
    calls[1].done();
    await settle();
    expect(onFinished).toHaveBeenCalledExactlyOnceWith(["a.csv"]);
  });

  it("says why a file failed and goes on with the next", async () => {
    const { calls, queue, statuses } = setUp();
    queue.add([file("a.csv"), file("b.csv")]);
    calls[0].fail(new Error("The file is not a table."));
    await settle();
    expect(toast.error).toHaveBeenCalledExactlyOnceWith("The file is not a table.", {
      description: "a.csv",
      duration: 12000,
    });
    expect(statuses()).toEqual(["failed", "uploading"]);
  });

  it("stops the rest and waits when the server asks to", async () => {
    const { calls, queue, statuses } = setUp({ stopsRest: () => true, pauseFor: () => 5000 });
    queue.add([file("a.csv"), file("b.csv")]);
    calls[0].fail(new Error("Too many requests."));
    await settle();
    expect(statuses()).toEqual(["failed", "cancelled"]);
    expect(queue.getState().paused).toBe(true);
    queue.retry(queue.getState().entries[1].id);
    expect(calls).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(5000);
    expect(calls.map((call) => call.name)).toEqual(["a.csv", "b.csv"]);
  });

  it("drops everything when the reader signs out", async () => {
    const { calls, onFinished, queue } = setUp();
    queue.add([file("a.csv"), file("b.csv")]);
    queue.clear();
    await settle();
    expect(calls).toHaveLength(1);
    expect(queue.getState().entries).toEqual([]);
    expect(onFinished).not.toHaveBeenCalled();
  });
});

describe("holdPage", () => {
  it("keeps one warning for several uploads and lets go of it once", () => {
    const first = holdPage();
    const second = holdPage();
    first();
    first();
    expect(listeners.remove).not.toHaveBeenCalled();
    second();
    expect(listeners.add).toHaveBeenCalledOnce();
    expect(listeners.remove).toHaveBeenCalledOnce();
  });
});
