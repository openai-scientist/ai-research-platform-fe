import type { RunEvent } from "./contract";

export type RunPacingSpeed = 1 | 2;

export interface RunPacingState {
  active: boolean;
  paused: boolean;
  queued: number;
  speed: RunPacingSpeed;
}

/**
 * Time to look at an event before the next one shows, at normal speed. Steps and stages get room to
 * breathe, results get time to be read, and bookkeeping shows at once.
 */
function beat(event: RunEvent): number {
  switch (event.type) {
    case "stage.started":
      return 1400;
    case "stage.completed":
      return 1600;
    case "step.started":
      return 750;
    case "step.completed":
      return 950;
    case "agent.message": {
      const { text = "", done } = event.payload as { text?: string; done?: boolean };
      return Math.min(done ? 1900 : 1100, (done ? 450 : 300) + text.length * (done ? 14 : 9));
    }
    // Each is typed out as it arrives: the next waits until most of it is read.
    case "scope.goal":
      return 1150;
    case "problem.subquestion":
      return 1500;
    case "problem.risk":
    case "topic.evaluated":
    case "scope.adjusted":
      return 1100;
    // Typed out one at a time, at 220 characters a second.
    case "review.finding":
      return 1250;
    case "search.protocol":
    case "search.strategy":
    case "search.query":
    case "search.sources":
    case "literature.merged":
    case "literature.collected":
    case "screen.criteria":
    case "screen.planned":
    case "screen.kept":
    case "card.extracted":
    case "estimate.checked":
    case "synthesis.cluster":
    case "synthesis.set_aside":
    case "synthesis.tension":
    case "synthesis.gap":
    case "synthesis.overview":
    case "synthesis.ranked":
    case "debate.turn":
    case "hypothesis.drafted":
    case "hypothesis.checked":
    case "hypothesis.selected":
    case "idea.set_aside":
    case "map.node":
    case "canvas.piece":
      return 950;
    case "screen.eligibility":
    case "screen.flow":
    case "search.progress":
    case "screen.progress":
    case "read.progress":
    case "harness.activity":
    case "harness.check":
    case "harness.proposal":
      return 480;
    case "run.started":
    case "run.plan":
    case "run.status":
    case "run.completed":
    case "gate.opened":
    case "gate.resolved":
    case "rule.checked":
      return 0;
    default:
      return 320;
  }
}

/** Events that come in bulk and show a handful at a time, up to this many. */
const BULK: Partial<Record<RunEvent["type"], { group: string; size: number }>> = {
  "screen.rejected": { group: "rejected", size: 4 },
  "screen.scored": { group: "scored", size: 3 },
  "literature.request": { group: "literature", size: 4 },
  "literature.batch": { group: "literature", size: 4 },
};
const BULK_BEAT = 420;

/** Events the person is waiting for (the end of the run): everything before them hurries mildly. */
const URGENT = new Set<RunEvent["type"]>(["run.completed"]);
/** Minimum settle pause after the preceding step event before opening a researcher gate. */
const GATE_SETTLE_MS = 1800;

/** Soft lag ceiling before gently catching up, in milliseconds. */
const MAX_LAG = 25000;

interface Clock {
  now(): number;
  setTimeout(run: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
  /** True while nobody can see the page; there is nothing to animate then. */
  hidden(): boolean;
}

const browserClock: Clock = {
  now: () => Date.now(),
  setTimeout: (run, ms) => setTimeout(run, ms),
  clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
  hidden: () => typeof document !== "undefined" && document.visibilityState === "hidden",
};

/**
 * Shows a live run's events at a pace a person can follow. The engine finishes parts of a stage in
 * bursts (a batch of scores, several cards at once); the pacer releases them one beat at a time, in
 * order, and gently speeds up only when a deep backlog builds up.
 */
export class RunPacer {
  private queue: { event: RunEvent; at: number }[] = [];
  private timer: unknown = null;
  private disposed = false;
  private paused = false;
  private speedMultiplier: RunPacingSpeed = 1;
  private stateTimer: unknown = null;
  private lastState: RunPacingState = { active: false, paused: false, queued: 0, speed: 1 };

  constructor(
    private readonly show: (events: RunEvent[]) => void,
    private readonly clock: Clock = browserClock,
    private readonly onStateChange?: (state: RunPacingState) => void,
  ) {}

  /** Shows events at once: a run's history, read when the page opens. */
  now(events: RunEvent[]) {
    if (this.disposed) return;
    this.flush();
    if (events.length) this.show(events);
  }

  /** Queues events that just happened. */
  push(events: RunEvent[]) {
    if (this.disposed || !events.length) return;
    const at = this.clock.now();
    for (const event of events) this.queue.push({ event, at });
    if (this.clock.hidden()) {
      this.flush();
      return;
    }
    if (this.paused) {
      this.emitState();
      return;
    }
    if (this.timer === null) {
      this.tick();
    } else {
      this.emitState();
    }
  }

  setPaused(paused: boolean) {
    if (this.disposed || this.paused === paused) return;
    this.paused = paused;
    if (paused) {
      if (this.timer !== null) {
        this.clock.clearTimeout(this.timer);
        this.timer = null;
      }
      this.emitState(true);
      return;
    }
    if (this.queue.length > 0) {
      this.tick();
    } else {
      this.emitState(true);
    }
  }

  setSpeed(speed: RunPacingSpeed) {
    if (this.disposed || this.speedMultiplier === speed) return;
    this.speedMultiplier = speed;
    this.emitState(true);
  }

  /** Shows everything still queued. */
  flush() {
    if (this.timer !== null) this.clock.clearTimeout(this.timer);
    this.timer = null;
    this.paused = false;
    const events = this.queue.map((q) => q.event);
    this.queue = [];
    if (events.length) this.show(events);
    this.emitState(true);
  }

  dispose() {
    if (this.timer !== null) this.clock.clearTimeout(this.timer);
    this.timer = null;
    if (this.stateTimer !== null) this.clock.clearTimeout(this.stateTimer);
    this.stateTimer = null;
    this.queue = [];
    this.paused = false;
    this.disposed = true;
  }

  private tick = () => {
    this.timer = null;
    if (this.disposed || this.paused) {
      this.emitState();
      return;
    }
    if (!this.queue.length) {
      this.emitState();
      return;
    }
    if (this.clock.hidden()) {
      this.flush();
      return;
    }
    const batch = this.take();
    this.show(batch);
    if (!this.queue.length) {
      this.emitState(true);
      return;
    }
    const last = batch[batch.length - 1];
    const wait = BULK[last.type] && batch.length > 1 ? BULK_BEAT : beat(last);
    const nextIsGate = this.queue[0]?.event.type === "gate.opened";
    const effectiveWait = nextIsGate ? Math.max(wait, GATE_SETTLE_MS) : wait;
    const rate = nextIsGate ? this.speedMultiplier : this.speed();
    const delay = effectiveWait === 0 ? 0 : Math.max(120, Math.round(effectiveWait / rate));
    this.timer = this.clock.setTimeout(this.tick, delay);
    this.emitState();
  };

  /** The next event, or the next handful of one bulk kind. */
  private take(): RunEvent[] {
    const first = this.queue.shift();
    if (!first) return [];
    const batch = [first.event];
    const bulk = BULK[first.event.type];
    if (!bulk) return batch;
    while (batch.length < bulk.size) {
      const next = this.queue[0]?.event;
      if (!next || BULK[next.type]?.group !== bulk.group || next.stage_key !== first.event.stage_key) break;
      batch.push(next);
      this.queue.shift();
    }
    return batch;
  }

  /**
   * How much faster than normal to go: gentle catch-up when a deep backlog builds up or a review stop is waiting.
   * Only this stage's queue counts as backlog: the next stage's events wait their turn.
   */
  private speed() {
    const next = this.queue.findIndex((q) => q.event.type === "stage.started");
    const stageQueued = next === -1 ? this.queue.length : next;
    const backlog = stageQueued > 30 ? Math.min(1.8, stageQueued / 30) : 1;
    const lag = this.clock.now() - (this.queue[0]?.at ?? this.clock.now());
    const behind = lag > MAX_LAG / 2 ? Math.min(1.6, lag / (MAX_LAG / 2)) : 1;
    const urgent = this.queue.some((q) => URGENT.has(q.event.type)) ? 1.8 : 1;
    return this.speedMultiplier * Math.max(backlog, behind, urgent);
  }

  private emitState(immediate = false) {
    if (this.disposed) return;
    const next: RunPacingState = {
      active: this.queue.length > 0 || this.timer !== null || this.paused,
      paused: this.paused,
      queued: this.queue.length,
      speed: this.speedMultiplier,
    };
    const sameCore =
      next.active === this.lastState.active &&
      next.paused === this.lastState.paused &&
      next.speed === this.lastState.speed;
    if (sameCore && next.queued === this.lastState.queued) {
      return;
    }
    if (!immediate && sameCore && next.queued > 0) {
      if (this.stateTimer === null) {
        this.stateTimer = this.clock.setTimeout(() => {
          this.stateTimer = null;
          this.emitState(true);
        }, 120);
      }
      return;
    }
    if (this.stateTimer !== null) {
      this.clock.clearTimeout(this.stateTimer);
      this.stateTimer = null;
    }
    this.lastState = next;
    this.onStateChange?.(next);
  }
}
