"use client";

import { useCallback, useEffect, useState } from "react";

import { ArrowRight, CheckCircle2 } from "lucide-react";

import { Button } from "@/components/ui/button";

import { GateFrame } from "./gate-frame";

export interface CheckpointSummaryItem {
  label: string;
  value: string;
}

type PersistedCheckpointState = {
  skip: boolean;
  confirmed: Record<string, boolean>;
};

const STORAGE_PREFIX = "run-studio:checkpoints:v1:";

function readPersistedState(storageKey: string): PersistedCheckpointState {
  if (typeof window === "undefined") return { skip: false, confirmed: {} };
  try {
    const raw = window.sessionStorage.getItem(storageKey);
    if (!raw) return { skip: false, confirmed: {} };
    const parsed = JSON.parse(raw) as Partial<PersistedCheckpointState>;
    return {
      skip: parsed.skip === true,
      confirmed:
        parsed.confirmed && typeof parsed.confirmed === "object" && !Array.isArray(parsed.confirmed)
          ? (parsed.confirmed as Record<string, boolean>)
          : {},
    };
  } catch {
    return { skip: false, confirmed: {} };
  }
}

function writePersistedState(storageKey: string, state: PersistedCheckpointState) {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(storageKey, JSON.stringify(state));
  } catch {
    // Ignore storage quota or privacy-mode errors.
  }
}

export function usePersistedCheckpoints(scopeKey: string) {
  const storageKey = `${STORAGE_PREFIX}${scopeKey}`;
  const [hydrated, setHydrated] = useState(false);
  const [state, setState] = useState<PersistedCheckpointState>({ skip: false, confirmed: {} });

  useEffect(() => {
    setState(readPersistedState(storageKey));
    setHydrated(true);
  }, [storageKey]);

  const confirmView = useCallback(
    (viewKey: string) => {
      setState((prev) => {
        const next: PersistedCheckpointState = {
          skip: prev.skip,
          confirmed: { ...prev.confirmed, [viewKey]: true },
        };
        writePersistedState(storageKey, next);
        return next;
      });
    },
    [storageKey],
  );

  const skipAll = useCallback(() => {
    setState((prev) => {
      const next: PersistedCheckpointState = { skip: true, confirmed: prev.confirmed };
      writePersistedState(storageKey, next);
      return next;
    });
  }, [storageKey]);

  return {
    hydrated,
    skipReviewPauses: state.skip,
    confirmedViews: state.confirmed,
    confirmView,
    skipAll,
  };
}

export function CheckpointPrompt({
  title,
  description,
  continueLabel,
  summaryItems,
  badge = "Review summary",
  detail = "Human-in-the-loop checkpoint",
  onContinue,
  onSkip,
  skipLabel = "Skip review pauses",
}: {
  title: string;
  description: string;
  continueLabel: string;
  summaryItems?: readonly CheckpointSummaryItem[];
  badge?: string;
  detail?: string;
  onContinue: () => void;
  onSkip?: () => void;
  skipLabel?: string;
}) {
  const [minimized, setMinimized] = useState(false);

  // Re-open the gate sheet automatically whenever a new checkpoint arrives.
  useEffect(() => {
    void title;
    setMinimized(false);
  }, [title]);

  return (
    <GateFrame
      title={title}
      detail={detail}
      badge={badge}
      minimizedLabel="Review gate:"
      reopenLabel="Review"
      minimized={minimized}
      onMinimize={setMinimized}
    >
      {(header) => (
        <>
          <div className="flex flex-col gap-1.5 border-b px-5 py-4">{header}</div>
          <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-5 py-4">
            <p className="text-muted-foreground text-sm leading-relaxed">{description}</p>
            {summaryItems && summaryItems.length > 0 && (
              <dl className="grid divide-y divide-border/70 border-border/70 border-y py-1 text-xs sm:grid-cols-3 sm:divide-x sm:divide-y-0 sm:py-3">
                {summaryItems.map((item) => (
                  <div
                    key={item.label}
                    className="flex flex-col gap-1 py-2 sm:px-3.5 sm:py-0 sm:first:pl-0 sm:last:pr-0"
                  >
                    <dt className="text-[11px] text-muted-foreground">{item.label}</dt>
                    <dd className="font-medium text-foreground text-sm">{item.value}</dd>
                  </div>
                ))}
              </dl>
            )}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 border-t bg-muted/25 px-5 py-3">
            {onSkip ? (
              <Button type="button" size="sm" variant="ghost" onClick={onSkip}>
                {skipLabel}
              </Button>
            ) : (
              <span />
            )}
            <Button type="button" size="sm" onClick={onContinue}>
              <CheckCircle2 data-icon="inline-start" className="size-4" />
              {continueLabel}
              <ArrowRight data-icon="inline-end" className="size-4" />
            </Button>
          </div>
        </>
      )}
    </GateFrame>
  );
}
