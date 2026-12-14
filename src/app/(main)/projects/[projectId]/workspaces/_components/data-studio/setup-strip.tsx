"use client";

import { useState } from "react";

import { ChevronRight, X } from "lucide-react";

import { Button } from "@/components/ui/button";

const STEPS = ["Choose", "Intake", "Seal", "Runs"] as const;
const key = (userId: string) => `dsw-setup-strip-dismissed:${userId}`;

function dismissedBefore(userId: string) {
  try {
    return localStorage.getItem(key(userId)) === "1";
  } catch {
    return false;
  }
}

/** A thin reminder that setup happens once. Dismissal is remembered per user in this browser. */
export function SetupStrip({ userId }: { userId: string }) {
  const [hidden, setHidden] = useState(() => (typeof window === "undefined" ? false : dismissedBefore(userId)));
  if (hidden) return null;
  return (
    <div role="note" className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b bg-muted/40 px-4 py-1.5 text-xs">
      <span>
        <b className="font-medium">Set up once.</b> Every run inherits the dataset, the seal and the locks.
      </span>
      <ol aria-label="Setup then runs" className="flex items-center gap-1 text-muted-foreground">
        {STEPS.map((step, index) => (
          <li key={step} className="flex items-center gap-1">
            {index > 0 && <ChevronRight aria-hidden className="size-3" />}
            <span className={index === STEPS.length - 1 ? "" : "text-foreground"}>{step}</span>
          </li>
        ))}
      </ol>
      <Button
        variant="ghost"
        size="icon-xs"
        className="ml-auto"
        aria-label="Dismiss"
        onClick={() => {
          try {
            localStorage.setItem(key(userId), "1");
          } catch {
            /* Storage is optional. */
          }
          setHidden(true);
        }}
      >
        <X />
      </Button>
    </div>
  );
}
