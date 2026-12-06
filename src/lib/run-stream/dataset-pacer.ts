import type { PipelineEnvelope } from "./pipeline-adapter";

export type DatasetPacingSpeed = 1 | 2;

export interface DatasetPacingState {
  active: boolean;
  paused: boolean;
  queued: number;
  speed: DatasetPacingSpeed;
}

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

const IMMEDIATE_STAGE_STATUSES = new Set(["ACCEPTED", "FAILED", "STOPPED", "SUPERSEDED", "GAP"]);
const URGENT_TYPES = new Set(["run.failed"]);
/** Minimum pause after the last step event before opening a gate or stage completion card. */
const GATE_SETTLE_MS = 2800;
/** Minimum pause before switching from one Dataset step/screen to the next so early steps never flash past. */
const STEP_SWITCH_SETTLE_MS = 3200;

function isGateOrCompletion(event: PipelineEnvelope | undefined): boolean {
  if (!event) return false;
  if (event.type === "run.gate_opened") return true;
  if (event.type === "stage.status_changed") {
    const status = typeof event.payload.status === "string" ? event.payload.status.toUpperCase() : "";
    return status === "COMPLETED";
  }
  return false;
}

const INTAKE_SCREENS = new Set([
  "sources",
  "profile",
  "split",
  "blanks",
  "card",
  "labels",
  "screening",
  "apply",
  "intake",
]);
const ROLES_SCREENS = new Set(["repairs", "cleaning", "roles"]);

function normalizeScreen(raw: string | null): string | null {
  if (!raw) return null;
  if (INTAKE_SCREENS.has(raw)) return "intake";
  if (ROLES_SCREENS.has(raw)) return "roles";
  return raw;
}

function eventScreen(event: PipelineEnvelope | undefined): string | null {
  if (!event) return null;
  if (event.type === "dataset.live.view" && typeof event.payload.screen === "string") {
    return normalizeScreen(event.payload.screen);
  }
  if (event.type === "dataset.scan" && typeof event.payload.task === "string") {
    return normalizeScreen(event.payload.task);
  }
  if (
    (event.type === "dataset.progress" || event.type === "dataset.action") &&
    typeof event.payload.screen === "string"
  ) {
    return normalizeScreen(event.payload.screen);
  }
  if (event.type === "run.step_changed" && typeof event.step_key === "string") {
    return normalizeScreen(event.step_key);
  }
  return null;
}

/**
 * Time to let a Dataset event settle on screen before releasing the next one, at 1x speed.
 * Prelude intake patches (sources, profile, split, blanks, card, labels) stream quickly into
 * the unified Dataset intake view, while later agent stages unfold at a calm pace.
 */
function datasetBeat(event: PipelineEnvelope): number {
  switch (event.type) {
    case "run.step_changed":
      return 1200;
    case "dataset.live.view": {
      const raw = typeof event.payload.screen === "string" ? event.payload.screen : "";
      if (INTAKE_SCREENS.has(raw)) return 480;
      if (raw === "repairs") return 3200;
      return 2600;
    }
    case "dataset.progress":
      if (event.payload.state === "running") return 900;
      if (event.payload.state === "done") return 750;
      return 500;
    case "dataset.action":
      return 1100;
    case "dataset.agent.call":
    case "dataset.agent.turn":
    case "dataset.agent.tool":
    case "dataset.agent.tool.failed":
      return 750;
    case "dataset.scan":
      return 1100;
    case "dataset.public_search":
    case "dataset.public_import":
      return 1600;
    case "artifact.delivered":
      return 1800;
    case "dataset.review":
    case "review.completed":
      return 1600;
    case "dataset.item":
      return 480;
    case "dataset.span":
    case "dataset.agent.done":
    case "dataset.assumption":
    case "decision.recorded":
      return 460;
    case "stage.status_changed": {
      const status = typeof event.payload.status === "string" ? event.payload.status.toUpperCase() : "";
      if (status === "COMPLETED") return 900;
      return 0;
    }
    case "run.gate_opened":
    case "run.gate_closed":
    case "run.published":
    case "run.failed":
      return 0;
    default:
      return 380;
  }
}

function isImmediateTail(event: PipelineEnvelope): boolean {
  if (
    event.type === "run.gate_opened" ||
    event.type === "run.gate_closed" ||
    event.type === "run.published" ||
    event.type === "run.failed"
  ) {
    return true;
  }
  if (event.type === "stage.status_changed") {
    const status = typeof event.payload.status === "string" ? event.payload.status.toUpperCase() : "";
    return status === "COMPLETED" || IMMEDIATE_STAGE_STATUSES.has(status);
  }
  return false;
}

/**
 * Releases live Dataset stream events at a readable pace so step loading bars, agent actions,
 * and artifact arrivals unfold one by one even when the backend emits them in rapid bursts.
 */
export class DatasetPacer {
  private queue: PipelineEnvelope[] = [];
  private timer: unknown = null;
  private disposed = false;
  private paused = false;
  private speed: DatasetPacingSpeed = 1;
  private stateTimer: unknown = null;
  private lastState: DatasetPacingState = { active: false, paused: false, queued: 0, speed: 1 };

  constructor(
    private readonly show: (events: PipelineEnvelope[], live: boolean) => void,
    private readonly onStateChange?: (state: DatasetPacingState) => void,
    private readonly clock: Clock = browserClock,
  ) {}

  /** Shows stored history immediately without pacing. */
  now(events: PipelineEnvelope[]) {
    if (this.disposed) return;
    this.flush();
    if (events.length) this.show(events, false);
  }

  /** Queues live events to unfold at a readable pace. */
  push(events: PipelineEnvelope[]) {
    if (this.disposed || !events.length) return;
    for (const event of events) this.queue.push(event);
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
      this.clearTimer();
      this.emitState(true);
      return;
    }
    if (this.queue.length > 0) {
      this.tick();
    } else {
      this.emitState(true);
    }
  }

  setSpeed(speed: DatasetPacingSpeed) {
    if (this.disposed || this.speed === speed) return;
    this.speed = speed;
    this.emitState(true);
  }

  /** Releases every queued event immediately and exits pacing mode. */
  flush() {
    this.clearTimer();
    this.paused = false;
    const events = this.queue;
    this.queue = [];
    if (events.length) this.show(events, true);
    this.emitState(true);
  }

  dispose() {
    this.clearTimer();
    this.clearStateTimer();
    this.queue = [];
    this.paused = false;
    this.disposed = true;
  }

  private clearTimer() {
    if (this.timer !== null) {
      this.clock.clearTimeout(this.timer);
      this.timer = null;
    }
  }

  private clearStateTimer() {
    if (this.stateTimer !== null) {
      this.clock.clearTimeout(this.stateTimer);
      this.stateTimer = null;
    }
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
    this.show(batch, true);
    const last = batch[batch.length - 1];
    const wait = datasetBeat(last);

    // If the queue is empty and this was a terminal or gate event, finish pacing immediately.
    if (!this.queue.length && (wait === 0 || isImmediateTail(last))) {
      this.emitState(true);
      return;
    }

    const next = this.queue[0];
    const nextIsGate = isGateOrCompletion(next);
    const nextScreen = eventScreen(next);
    const lastScreen = eventScreen(last);
    const switchingStep = Boolean(nextScreen && nextScreen !== lastScreen);
    const effectiveWait = nextIsGate
      ? Math.max(wait, GATE_SETTLE_MS)
      : switchingStep
        ? Math.max(wait, STEP_SWITCH_SETTLE_MS)
        : wait;
    const speed = nextIsGate || switchingStep ? this.speed : this.effectiveSpeed();
    const delay = effectiveWait === 0 ? 0 : Math.max(120, Math.round(effectiveWait / speed));
    this.timer = this.clock.setTimeout(this.tick, delay);
    this.emitState();
  };

  private take(): PipelineEnvelope[] {
    const first = this.queue.shift();
    if (!first) return [];
    const batch = [first];
    // Collapse bursty per-check items into pairs only when a deep backlog builds up.
    if (first.type === "dataset.item" && this.queue.length > 15) {
      const next = this.queue[0];
      if (next && next.type === "dataset.item" && next.step_key === first.step_key) {
        batch.push(next);
        this.queue.shift();
      }
    }
    return batch;
  }

  private effectiveSpeed(): number {
    const urgent = this.queue.some((event) => URGENT_TYPES.has(event.type)) ? 1.5 : 1;
    const backlog = this.queue.length > 220 ? Math.min(1.35, this.queue.length / 180) : 1;
    return this.speed * Math.max(urgent, backlog);
  }

  private emitState(immediate = false) {
    if (this.disposed) return;
    const next: DatasetPacingState = {
      active: this.queue.length > 0 || this.timer !== null || this.paused,
      paused: this.paused,
      queued: this.queue.length,
      speed: this.speed,
    };
    const sameCore =
      next.active === this.lastState.active &&
      next.paused === this.lastState.paused &&
      next.speed === this.lastState.speed;
    if (sameCore && next.queued === this.lastState.queued) {
      return;
    }
    // Coalesce bursty `queued`-only increments so SSE bursts never trigger synchronous render loops.
    if (!immediate && sameCore && next.queued > 0) {
      if (this.stateTimer === null) {
        this.stateTimer = this.clock.setTimeout(() => {
          this.stateTimer = null;
          this.emitState(true);
        }, 120);
      }
      return;
    }
    this.clearStateTimer();
    this.lastState = next;
    this.onStateChange?.(next);
  }
}
