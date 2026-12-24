"use client";

import { type RefObject, useLayoutEffect, useState } from "react";

import { cn } from "cn";
import { motion, useReducedMotion } from "motion/react";

import type { StudyRecordItem } from "@/lib/api/services/fetch-design";

import { ACTORS, type Actor, STEPS } from "./design-meta";

/** Where an agent's pointer goes: the first of its targets the screen shows (a `data-cursor` value). */
export type CursorAim = { actor: Actor; targets: string[] };

/** The shared steps list and panel tabs carry no `data-cursor`, so those two anchors are found by their labels. */
function selectorOf(target: string): string {
  const own = `[data-cursor="${CSS.escape(target)}"]`;
  if (target === "ask-tab") return `${own}, [role="tab"][id$="-trigger-chat"]`;
  const step = STEPS.find((s) => `step:${s.key}` === target);
  if (!step) return own;
  return `nav[aria-label="Steps of the design"] button[aria-label^="${CSS.escape(step.label)}, "]`;
}

/**
 * An actor's pointer, like a collaborator's cursor in a shared doc, as the run shows its agents: it glides to the
 * element of `container` that holds the work being done now, and hides when none is on screen.
 */
function Pointer({
  aim,
  container,
  version,
}: {
  aim: CursorAim;
  container: RefObject<HTMLElement | null>;
  version: unknown;
}) {
  const still = useReducedMotion();
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const key = aim.targets.join("|");
  useLayoutEffect(() => {
    void version;
    const host = container.current;
    if (!host) return;
    const find = () =>
      key
        .split("|")
        .map((t) => host.querySelector<HTMLElement>(selectorOf(t)))
        .find((el) => el && el.getClientRects().length > 0) ?? null;
    const measure = () => {
      const el = find();
      if (!el) return setPos(null);
      const a = el.getBoundingClientRect();
      const b = host.getBoundingClientRect();
      setPos({ x: a.left - b.left + Math.min(a.width * 0.6, 120), y: a.top - b.top + Math.min(a.height * 0.55, 24) });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(host);
    const timer = window.setInterval(measure, 700); // the page scrolls and the boxes move under it
    return () => {
      observer.disconnect();
      window.clearInterval(timer);
    };
  }, [container, key, version]);

  if (!pos) return null;
  const actor = ACTORS[aim.actor];
  return (
    <motion.div
      aria-hidden
      className="pointer-events-none absolute top-0 left-0 z-40 flex items-start"
      initial={still ? false : { x: pos.x + 40, y: pos.y + 30, opacity: 0 }}
      animate={{ x: pos.x, y: pos.y, opacity: 1 }}
      transition={{ type: "spring", stiffness: 140, damping: 20, mass: 0.8 }}
    >
      <svg viewBox="0 0 18 18" className={cn("size-[18px] drop-shadow-sm", actor.text)} aria-hidden>
        <path
          d="M2.5 1.8 15.5 8.2 9.4 9.6 6.9 16z"
          className="fill-current stroke-background"
          strokeWidth={1.4}
          strokeLinejoin="round"
        />
      </svg>
      <span
        className={cn(
          "mt-3 -ml-1 whitespace-nowrap rounded-[2px_8px_8px_8px] px-1.5 py-1 font-semibold text-[11px] text-white leading-none shadow-sm",
          actor.solid,
        )}
      >
        {actor.name}
      </span>
    </motion.div>
  );
}

export function AgentCursors({
  aims,
  container,
  version,
}: {
  aims: CursorAim[];
  container: RefObject<HTMLElement | null>;
  version: unknown;
}) {
  return (
    <>
      {aims.map((aim) => (
        <Pointer key={aim.actor} aim={aim} container={container} version={version} />
      ))}
    </>
  );
}

/** Where each working actor is, from what the study record says it does now. */
export function aimsOf(
  records: StudyRecordItem[],
  working: { dryRun: boolean; assistant: boolean; critic: boolean },
): CursorAim[] {
  const aims: CursorAim[] = [];
  if (working.dryRun) {
    const step = [...records].reverse().find((r) => r.kind === "design.dry_run_step");
    const key = String(step?.payload.step ?? "data");
    const actor: Actor = key === "sandbox" || key === "harness" ? "sandbox" : "platform";
    aims.push({ actor, targets: [`flow:${key}`, "dry-run", "step:check"] });
  }
  if (working.assistant) {
    const tool = [...records].reverse().find((r) => r.kind === "tool.started");
    const field = String((tool?.payload.arguments as Record<string, unknown> | undefined)?.field ?? "");
    aims.push({
      actor: "assistant",
      targets: [field ? `field:${field}` : "", "assistant-thread", "flow:assistant", "ask-tab"].filter(Boolean),
    });
  }
  if (working.critic) aims.push({ actor: "critic", targets: ["flow:critic", "critique", "step:review"] });
  return aims;
}
