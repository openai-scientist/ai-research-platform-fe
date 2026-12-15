"use client";

import { useState } from "react";

import { X } from "lucide-react";

import { Button } from "@/components/ui/button";

import { dswTone } from "./studio-tone";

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
    <div
      role="note"
      className={`flex flex-wrap items-center gap-x-4 gap-y-1 border-b px-4 py-1.5 text-xs ${dswTone.data}`}
    >
      <span>
        <b className="font-medium">Set up once.</b> Every run inherits the dataset, the seal and the locks.
      </span>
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
