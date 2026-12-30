import axios from "axios";
import { toast } from "sonner";

import { holdPage, releasePage } from "./leave-guard";

export interface UploadEntry {
  readonly id: string;
  readonly file: File;
  readonly status: "queued" | "uploading" | "processing" | "done" | "failed" | "cancelled";
  /** Percentage sent, or `null` before the first report. */
  readonly progress: number | null;
  readonly errorMessage?: string;
  /** What the file became, once it is in the project. */
  readonly resultName?: string;
}

export interface UploadState {
  readonly entries: readonly UploadEntry[];
  /** The server asked to wait before the next file. */
  readonly paused: boolean;
}

export interface UploadHandlers<R> {
  readonly send: (file: File, onProgress: (progress: number) => void, signal: AbortSignal) => Promise<R>;
  /** After each file, on whichever page the reader is by then. */
  readonly onSent: (result: R) => void;
  /** When no file waits any more, with everything sent since the last time. */
  readonly onFinished: (results: readonly R[]) => void;
  readonly nameOf?: (result: R) => string;
  readonly fallbackMessage: string;
  /** The files behind this one would fail too. */
  readonly stopsRest?: (error: unknown) => boolean;
  /** How long to take no new file, in milliseconds. */
  readonly pauseFor?: (error: unknown) => number | null;
}

/** How long a finished row stays in the list. */
const DONE_ROW_MS = 2500;

/**
 * Files sent one at a time. It lives outside the page that started it, so the files keep going when the reader opens
 * another page, and are still listed when they come back.
 */
export class UploadQueue<R> {
  private state: UploadState = { entries: [], paused: false };
  private readonly listeners = new Set<() => void>();
  private readonly arrivals = new Set<(result: R) => void>();
  private active: { id: string; controller: AbortController } | null = null;
  private running = false;
  private sent: R[] = [];
  private pauseTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly handlers: UploadHandlers<R>) {}

  readonly getState = () => this.state;

  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  /** Hears of each file sent, for as long as a page is open. */
  readonly onArrival = (listener: (result: R) => void) => {
    this.arrivals.add(listener);
    return () => {
      this.arrivals.delete(listener);
    };
  };

  readonly add = (files: readonly File[]) => {
    if (!files.length) return;
    const added = files.map(
      (file): UploadEntry => ({ id: crypto.randomUUID(), file, status: "queued", progress: null }),
    );
    this.set({ entries: [...this.state.entries, ...added] });
    void this.run();
  };

  readonly cancel = (id: string) => {
    if (this.active?.id === id) this.active.controller.abort();
    else this.remove(id);
  };

  readonly retry = (id: string) => {
    this.patch(id, { status: "queued", progress: null, errorMessage: undefined });
    void this.run();
  };

  readonly remove = (id: string) => {
    this.set({ entries: this.state.entries.filter((entry) => entry.id !== id) });
  };

  /** Stops everything, for example when the reader signs out. */
  readonly clear = () => {
    if (this.pauseTimer) clearTimeout(this.pauseTimer);
    this.pauseTimer = null;
    this.sent = [];
    this.set({ entries: [], paused: false });
    this.active?.controller.abort();
  };

  private set(change: Partial<UploadState>) {
    this.state = { ...this.state, ...change };
    for (const listener of this.listeners) listener();
  }

  private patch(id: string, change: Partial<UploadEntry>) {
    this.set({ entries: this.state.entries.map((entry) => (entry.id === id ? { ...entry, ...change } : entry)) });
  }

  private async run() {
    if (this.running) return;
    this.running = true;
    const release = holdPage();
    try {
      for (let next = this.next(); next; next = this.next()) await this.send(next);
    } finally {
      this.running = false;
      release();
    }
    if (this.sent.length) {
      const { sent } = this;
      this.sent = [];
      this.handlers.onFinished(sent);
    }
  }

  private next() {
    return this.state.paused ? undefined : this.state.entries.find((entry) => entry.status === "queued");
  }

  private async send({ id, file }: UploadEntry) {
    const controller = new AbortController();
    this.active = { id, controller };
    this.patch(id, { status: "uploading", progress: null, errorMessage: undefined });
    try {
      const result = await this.handlers.send(
        file,
        (progress) => {
          if (controller.signal.aborted) return;
          this.patch(id, progress >= 100 ? { status: "processing", progress: 100 } : { status: "uploading", progress });
        },
        controller.signal,
      );
      this.sent.push(result);
      this.patch(id, { status: "done", progress: 100, resultName: this.handlers.nameOf?.(result) });
      setTimeout(() => this.remove(id), DONE_ROW_MS);
      this.handlers.onSent(result);
      for (const listener of this.arrivals) listener(result);
    } catch (error) {
      if (controller.signal.aborted || axios.isCancel(error)) this.patch(id, { status: "cancelled", progress: null });
      else this.fail(id, file, error);
    } finally {
      this.active = null;
    }
  }

  private fail(id: string, file: File, error: unknown) {
    const message = error instanceof Error && error.message ? error.message : this.handlers.fallbackMessage;
    this.patch(id, { status: "failed", errorMessage: message });
    // the row only says that it failed: the reason needs time to be read
    toast.error(message, { description: file.name, duration: 12000 });
    if (this.handlers.stopsRest?.(error)) {
      this.set({
        entries: this.state.entries.map((entry) =>
          entry.status === "queued" ? { ...entry, status: "cancelled", progress: null } : entry,
        ),
      });
    }
    const wait = this.handlers.pauseFor?.(error);
    if (!wait) return;
    this.set({ paused: true });
    this.pauseTimer = setTimeout(() => {
      this.pauseTimer = null;
      this.set({ paused: false });
      void this.run();
    }, wait);
  }
}

const queues = new Map<string, UploadQueue<never>>();

/** The queue of that name, made the first time it is asked for. */
export function uploadQueue<R>(name: string, handlers: () => UploadHandlers<R>): UploadQueue<R> {
  // the server only draws the page: it keeps no queue between requests
  if (typeof window === "undefined") return new UploadQueue<R>(handlers());
  const known = queues.get(name);
  if (known) return known as unknown as UploadQueue<R>;
  const made = new UploadQueue<R>(handlers());
  queues.set(name, made as unknown as UploadQueue<never>);
  return made;
}

/** Drops every queue and what it still had to send. The next account must not see or send these files. */
export function clearUploads() {
  for (const queue of queues.values()) queue.clear();
  queues.clear();
  releasePage();
}
