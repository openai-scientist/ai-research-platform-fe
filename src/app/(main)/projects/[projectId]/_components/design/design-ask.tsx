"use client";

import { createContext, useContext } from "react";

import { cn } from "cn";
import { MessageCircleQuestion } from "lucide-react";

import type { AskScreen } from "@/lib/api/services/fetch-design";

/* Asking the assistant from the page: a figure, a part of the plan, a critique item or an agent's proposal sends a
   question with what it was asked about, and the assistant's tab opens on the answer. */

export type Focus = NonNullable<AskScreen["focus"]>;
type AskFn = (focus: Focus, text?: string) => void;

export const AskContext = createContext<AskFn | null>(null);

export function useAsk(): AskFn | null {
  return useContext(AskContext);
}

/** The question a focus asks when the researcher gives no words of their own. */
export function questionFor(focus: Focus): string {
  switch (focus.kind) {
    case "figure":
      return `Explain ${focus.label} on my screen: what it shows, how to read it, and what it means for my design.`;
    case "part":
      return `Explain this part of my plan, "${focus.label}": what code put there, why, and what I should check.`;
    case "reading":
      return `Explain this reading of the result, "${focus.label}", with an example on my data.`;
    case "proposal":
      return `Should I use this proposal (${focus.label})? Tell me what it changes and the risk either way.`;
    case "challenge":
      return `What does this challenge mean (${focus.label}), and how should I answer it?`;
    case "dry_run":
      return "The dry run failed. Find the cause and fix it, or tell me what to change in the plan.";
    case "family":
      return "Explain how my hypotheses are read together, and which way of combining them fits my study.";
    default:
      return `Explain "${focus.label}" on my screen.`;
  }
}

export function AskButton({
  focus,
  text,
  label = "Ask",
  className,
}: {
  focus: Focus;
  text?: string;
  label?: string;
  className?: string;
}) {
  const ask = useAsk();
  if (!ask) return null;
  return (
    <button
      type="button"
      onClick={() => ask(focus, text)}
      className={cn(
        "inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-blue-700 text-xs outline-none transition-colors hover:bg-blue-500/10 focus-visible:ring-2 focus-visible:ring-ring dark:text-blue-300",
        className,
      )}
      aria-label={`${label}: ${focus.label}`}
    >
      <MessageCircleQuestion className="size-3.5" aria-hidden />
      {label}
    </button>
  );
}
