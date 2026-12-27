"use client";

import { type ReactNode, useLayoutEffect, useRef } from "react";

import { ChevronDown, ChevronUp } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { Dialog as DialogPrimitive } from "radix-ui";

import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogTitle } from "@/components/ui/dialog";

function PulsingDot() {
  return (
    <span className="relative flex size-2 shrink-0" aria-hidden="true">
      <span className="absolute inline-flex size-full animate-ping rounded-full bg-amber-500 opacity-75 motion-reduce:hidden" />
      <span className="relative inline-flex size-2 rounded-full bg-amber-500" />
    </span>
  );
}

/**
 * A decision that waits for the person: an amber sheet at the foot of the middle column with a backdrop over the
 * page behind it only, and a pill once it is hidden. Render it inside a portal into `host`, a child of the
 * column that is positioned; the rails and the header stay usable.
 */
export function DecisionGateFrame({
  host,
  present,
  open,
  onOpenChange,
  waitingFor,
  waitingLabel = "Waiting for you:",
  action = "Review decision",
  count,
  focusId,
  children,
}: {
  host: HTMLElement | null;
  /** A decision waits. */
  present: boolean;
  /** It is shown; hidden, it stays as the pill. */
  open: boolean;
  onOpenChange(open: boolean): void;
  /** What the pill says is waited for. */
  waitingFor: ReactNode;
  /** What stands before it on the pill. */
  waitingLabel?: string;
  /** The pill's button. */
  action?: string;
  /** Where this one stands when several wait, e.g. "1 of 3". */
  count?: string;
  /** The element focused when the sheet opens. */
  focusId: string;
  children: ReactNode;
}) {
  const still = useReducedMotion();
  const reopen = useRef<HTMLButtonElement>(null);
  const shown = present && open;
  // Only the canvas behind the gate is unavailable. The header and both rails stay interactive.
  useLayoutEffect(() => {
    const column = host?.parentElement;
    if (!shown || !column) return;
    const inertNodes = new Set<HTMLElement>();
    const sync = () => {
      for (const node of Array.from(column.children)) {
        if (node instanceof HTMLElement && node !== host && !node.inert) {
          node.inert = true;
          inertNodes.add(node);
        }
      }
    };
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(column, { childList: true });
    return () => {
      observer.disconnect();
      for (const node of inertNodes) node.inert = false;
    };
  }, [shown, host]);
  return (
    <Dialog modal={false} open={shown} onOpenChange={onOpenChange}>
      <AnimatePresence>
        {present && !open && (
          <motion.div
            key="gate-minimized"
            initial={still ? { opacity: 0 } : { opacity: 0, scale: 0.78 }}
            animate={still ? { opacity: 1 } : { opacity: 1, scale: 1 }}
            exit={still ? { opacity: 0 } : { opacity: 0, scale: 0.78 }}
            transition={{ type: "spring", stiffness: 380, damping: 28 }}
            className="absolute inset-x-4 bottom-4 z-40 mx-auto flex w-fit max-w-[calc(100%-2rem)] origin-bottom items-center gap-3 whitespace-nowrap rounded-full border border-amber-500/50 bg-card py-1.5 pr-1.5 pl-4 text-sm shadow-lg ring-1 ring-amber-500/30 dark:border-amber-400/45 dark:ring-amber-400/25"
          >
            <PulsingDot />
            <span className="truncate">
              <b className="font-semibold">{waitingLabel}</b> {waitingFor}
            </span>
            <Button ref={reopen} size="sm" className="rounded-full" onClick={() => onOpenChange(true)}>
              <ChevronUp data-icon="inline-start" />
              {action}
            </Button>
          </motion.div>
        )}
        {shown && (
          <motion.div
            key="gate-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            className="absolute inset-0 z-40"
          >
            <DialogClose
              data-workspace-backdrop=""
              aria-label="Hide decision"
              tabIndex={-1}
              className="size-full cursor-default bg-black/50"
            />
          </motion.div>
        )}
        {shown && (
          <DialogPrimitive.Content
            key="gate-sheet"
            forceMount
            asChild
            data-workspace-gate=""
            onInteractOutside={(event) => event.preventDefault()}
            aria-describedby={undefined}
            onOpenAutoFocus={(event) => {
              event.preventDefault();
              document.getElementById(focusId)?.focus({ preventScroll: true });
            }}
            onCloseAutoFocus={(event) => {
              if (document.activeElement?.closest("[data-agent-debate]")) {
                event.preventDefault();
                return;
              }
              if (reopen.current) {
                event.preventDefault();
                reopen.current.focus({ preventScroll: true });
              }
            }}
          >
            <motion.div
              initial={still ? { opacity: 0 } : { opacity: 0, scale: 0.6 }}
              animate={still ? { opacity: 1 } : { opacity: 1, scale: 1 }}
              exit={still ? { opacity: 0 } : { opacity: 0, scale: 0.6 }}
              transition={{ type: "spring", stiffness: 340, damping: 28, mass: 0.8 }}
              className="absolute inset-x-2 bottom-2 z-50 mx-auto flex max-h-[calc(100%-1rem)] w-[calc(100%-1rem)] max-w-4xl origin-bottom flex-col overflow-hidden rounded-2xl border-2 border-amber-500/60 bg-card pb-[env(safe-area-inset-bottom)] text-card-foreground shadow-2xl ring-1 ring-amber-500/20 outline-none sm:inset-x-4 sm:bottom-4 sm:max-h-[calc(100%-2rem)] sm:w-[calc(100%-2rem)] dark:border-amber-400/50 dark:ring-amber-400/20"
            >
              <div className="flex shrink-0 items-center justify-between border-b bg-card px-4 py-2">
                <DialogTitle className="flex items-center gap-2 font-semibold text-foreground text-sm">
                  <PulsingDot />
                  Your decision
                  {count && <span className="font-normal text-muted-foreground tabular-nums">{count}</span>}
                </DialogTitle>
                <DialogClose asChild>
                  <Button size="sm" variant="ghost" className="text-muted-foreground hover:text-foreground">
                    <ChevronDown data-icon="inline-start" /> Hide to review
                  </Button>
                </DialogClose>
              </div>
              {children}
            </motion.div>
          </DialogPrimitive.Content>
        )}
      </AnimatePresence>
    </Dialog>
  );
}
