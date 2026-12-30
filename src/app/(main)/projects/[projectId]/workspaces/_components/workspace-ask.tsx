"use client";

import { createContext, useContext } from "react";

import { cn } from "cn";
import { MessageCircleQuestion } from "lucide-react";

export type WorkspaceAskKind =
  | "finding"
  | "constraint"
  | "column"
  | "split"
  | "chart"
  | "recipe"
  | "check"
  | "limitation"
  | "question"
  | "hypothesis"
  | "evidence"
  | "objection"
  | "brief"
  | "phase"
  | "source";

export interface WorkspaceAskFocus {
  kind: WorkspaceAskKind;
  label: string;
  detail?: string;
  prompt?: string;
}

function clip(text: string, max: number): string {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length <= max ? flat : `${flat.slice(0, max - 1)}…`;
}

/** The parts of the screen a question carries, within the lengths the backend takes. */
export function askScreen(focus: WorkspaceAskFocus | null, tab: string | null, waiting: readonly string[]) {
  return {
    tab: tab ? clip(tab, 60) : null,
    focus: focus ? { kind: focus.kind, label: clip(focus.label, 200), text: clip(focus.detail ?? "", 2000) } : null,
    waiting: waiting.slice(0, 8).map((item) => clip(item, 300)),
  };
}

export type WorkspaceAskFn = (focus: WorkspaceAskFocus, text?: string) => void;

export const WorkspaceAskContext = createContext<WorkspaceAskFn | null>(null);

export function useWorkspaceAsk(): WorkspaceAskFn | null {
  return useContext(WorkspaceAskContext);
}

/** Build a clear default question when the researcher clicks an inline Ask button. */
export function questionForWorkspaceFocus(focus: WorkspaceAskFocus): string {
  if (focus.prompt?.trim()) return focus.prompt.trim();
  const detailSuffix = focus.detail?.trim() ? ` (${focus.detail.trim()})` : "";
  switch (focus.kind) {
    case "finding":
      return `Explain this finding "${focus.label}"${detailSuffix}: what caused it in my data, how serious is it, and what is the safest way to handle it?`;
    case "constraint":
      return `Explain this data rule "${focus.label}"${detailSuffix}: why is it enforced and how does it affect downstream modeling?`;
    case "column":
      return `Explain the role and risks of column "${focus.label}"${detailSuffix} in this dataset.`;
    case "split":
      return `Explain the holdout split "${focus.label}"${detailSuffix}: why was this split chosen and what leakage risks does it prevent?`;
    case "chart":
      return `Explain the chart "${focus.label}"${detailSuffix}: what pattern does it show, how should I read it, and what does it imply for my study?`;
    case "recipe":
      return `Explain cleaning step "${focus.label}"${detailSuffix}: what does it change, why was it chosen over alternatives, and could it introduce bias?`;
    case "check":
      return `Explain this verification check "${focus.label}"${detailSuffix}: why did it get this status and what should I review?`;
    case "limitation":
      return `Explain this limitation "${focus.label}"${detailSuffix}: how does it affect what I can safely claim downstream?`;
    case "question":
      return `Evaluate the research question "${focus.label}"${detailSuffix}: how testable is it with my data and what are its main risks?`;
    case "hypothesis":
      return `Explain hypothesis "${focus.label}"${detailSuffix}: is the claim grounded in evidence, is the falsification test sharp enough, and what could confound it?`;
    case "evidence":
      return `Explain the literature evidence "${focus.label}"${detailSuffix}: what does it support or challenge for my research question?`;
    case "objection":
      return `What does this critique objection "${focus.label}"${detailSuffix} mean, and how should I address or revise around it?`;
    case "phase":
      return `Walk me through "${focus.label}"${detailSuffix}: what was decided here, on what evidence, and what should I check before moving on?`;
    case "source":
      return `Explain this source "${focus.label}"${detailSuffix}: what does it actually claim, how strong is it, and how does it bear on my question?`;
    case "brief":
      return `Explain this section of the handoff brief "${focus.label}"${detailSuffix}: what will the next stage test and what should I double-check before approving?`;
    default:
      return `Explain "${focus.label}"${detailSuffix} on my screen.`;
  }
}

export function WorkspaceAskButton({
  focus,
  text,
  label = "Ask",
  className,
  onAsked,
}: {
  focus: WorkspaceAskFocus;
  text?: string;
  label?: string;
  className?: string;
  /** Runs after the question is sent, e.g. to close the dialog the button sits in. */
  onAsked?: () => void;
}) {
  const ask = useWorkspaceAsk();
  if (!ask) return null;
  return (
    <button
      type="button"
      onClick={(event) => {
        event.stopPropagation();
        ask(focus, text);
        onAsked?.();
      }}
      className={cn(
        "inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full px-2 py-0.5 text-blue-700 text-xs outline-none transition-colors hover:bg-blue-500/10 focus-visible:ring-2 focus-visible:ring-ring dark:text-blue-300",
        className,
      )}
      aria-label={`${label}: ${focus.label}`}
    >
      <MessageCircleQuestion className="size-3.5" aria-hidden />
      {label}
    </button>
  );
}
