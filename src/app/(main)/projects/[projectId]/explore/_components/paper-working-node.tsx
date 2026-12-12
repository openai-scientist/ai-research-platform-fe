"use client";

import { useEffect, useState } from "react";

import { BookOpen } from "lucide-react";

import type { ExploreReportProgressItem } from "@/lib/api/services/fetch-explore";

import { formatWorkingElapsed } from "./explore-timer";
import styles from "./paper-working-node.module.css";

export function paperWorkingPhase(type?: string): { phase: string; label: string } {
  switch (type) {
    case "retrieve":
      return { phase: "retrieve", label: "Finding relevant passages…" };
    case "verify":
      return { phase: "verify", label: "Checking citations…" };
    case "synthesize":
      return { phase: "synthesize", label: "Drafting your answer…" };
    default:
      return { phase: "waiting", label: "Preparing your answer…" };
  }
}

export function PaperWorkingNode({
  startedAtMs,
  progress,
  paperCount,
  stopping = false,
}: {
  startedAtMs: number;
  progress: readonly ExploreReportProgressItem[];
  paperCount?: number;
  stopping?: boolean;
}) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  const { phase, label } = paperWorkingPhase(progress.at(-1)?.type);
  const header =
    Number.isInteger(paperCount) && (paperCount ?? 0) > 0
      ? `Working with ${paperCount} ${paperCount === 1 ? "document" : "documents"}`
      : "Working with documents";
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <div className="flex items-center gap-1.5 text-muted-foreground text-xs">
        <BookOpen className="size-3.5" aria-hidden="true" />
        {header}
      </div>
      <div
        className="w-full max-w-[290px] rounded-lg bg-sky-500/[0.06] p-2.5 ring-1 ring-sky-500/25 dark:bg-sky-400/[0.07] dark:ring-sky-400/25"
        data-paper-phase={stopping ? "stopping" : phase}
      >
        <svg viewBox="0 0 266 53" className="block h-[53px] w-full" aria-hidden="true" fill="none">
          <g className="text-sky-500/30" stroke="currentColor">
            <rect x="2" y="1" width="38" height="50" rx="5" fill="var(--background)" />
            <rect x="48" y="1" width="38" height="50" rx="5" fill="var(--background)" />
            <path
              d="M9 10h15M9 18h23M9 24h19M9 30h23M9 36h15M55 10h15M55 18h23M55 24h19M55 30h23M55 36h15"
              strokeWidth="2.5"
              strokeLinecap="round"
            />
          </g>
          <g fill="currentColor">
            <rect className={styles.scan} x="7" y="14" width="29" height="6" rx="2" />
            <rect className={styles.scan} x="53" y="14" width="29" height="6" rx="2" />
          </g>
          <path d="M96 26h32" className={styles.trail} stroke="currentColor" strokeWidth="2" />
          <path
            d="M140 12h46m8 0h41M140 26h67m9 0h36M140 40h35m9 0h38"
            className="text-foreground/20"
            stroke="currentColor"
            strokeWidth="4.5"
            strokeLinecap="round"
          />
          <path d="M140 26h67" className={styles.mark} stroke="currentColor" strokeWidth="5" strokeLinecap="round" />
          <rect x="223" y="31" width="22" height="13" rx="4" className={styles.citation} fill="currentColor" />
        </svg>
        <div className="mt-1.5 flex items-center justify-between gap-2 text-xs">
          <span role="status" aria-live="polite">
            {stopping ? "Stopping…" : label}
          </span>
          <time className="shrink-0 text-muted-foreground tabular-nums">
            <span className="sr-only">Elapsed time: </span>
            {formatWorkingElapsed(startedAtMs, now)}
          </time>
        </div>
      </div>
    </div>
  );
}
