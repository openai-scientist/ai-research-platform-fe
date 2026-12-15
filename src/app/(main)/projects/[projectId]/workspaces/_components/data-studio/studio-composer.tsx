"use client";

import { type ReactNode, useEffect, useId, useRef, useState } from "react";

import { ComposerPrimitive, useAui } from "@assistant-ui/react";
import { cn } from "cn";
import {
  ArrowUp,
  Check,
  ChevronDown,
  Compass,
  CornerDownRight,
  Eye,
  GitBranch,
  MessageCircleQuestion,
  PencilLine,
  Plus,
  Square,
  Upload,
  X,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Spinner } from "@/components/ui/spinner";

import { ChatComposerToolbar } from "../../../_components/chat-primitives";
import { useComposerBridge } from "./composer-bridge";
import { useComposerDocked } from "./composer-decision-dock";
import type { StudioErrorAction, StudioInlineError } from "./data-studio-errors";
import { StudioErrorAlert } from "./studio-error-alert";
import type { ComposerReason } from "./studio-model";

interface ModeOption {
  value: string;
  label: string;
  shortLabel: string;
  description: string;
  icon: typeof MessageCircleQuestion;
  pillTone: string;
  iconTone: string;
}

/**
 * Data agent composer pinned at the bottom of the workspace timeline:
 * starts a turn when idle (`POST /sessions/{sid}/turns`) or queues a message while running
 * (`POST /sessions/{sid}/messages`). Shows at most one blocking reason at a time and renders
 * errors inline via `StudioErrorAlert`.
 */
export function StudioComposer({
  allowBranch = true,
  setupChat = false,
  context,
  canWrite,
  mode,
  setMode,
  running,
  canQueueWhileRunning = false,
  canAnswer = false,
  hasOpenDecision = false,
  reason,
  error,
  onErrorAction,
  onUploadDataset,
  onSubmit,
  onStop,
  draftRequest,
  extraControls,
}: {
  allowBranch?: boolean;
  setupChat?: boolean;
  context: string;
  canWrite: boolean;
  mode: string;
  setMode: (value: string) => void;
  running: boolean;
  /** True while a turn runs: messages are queued via POST /messages. */
  canQueueWhileRunning?: boolean;
  /** True when a decision is open so the composer invites a free-text answer. */
  canAnswer?: boolean;
  hasOpenDecision?: boolean;
  reason: ComposerReason | null;
  error: StudioInlineError | null;
  onErrorAction: (action: StudioErrorAction) => void;
  onUploadDataset?: () => void;
  onSubmit: (text: string, attachedContext: string | null) => void;
  onStop: () => void;
  draftRequest?: { text: string; id: number };
  /** Compact inline pills rendered in the composer toolbar (e.g. involvement mode, seal status). */
  extraControls?: ReactNode;
}) {
  const [attach, setAttach] = useState(true);
  const docked = useComposerDocked();
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const aui = useAui();
  const bridge = useComposerBridge();
  const blockedByError = error?.code === "AGENT_UNAVAILABLE";
  const blocked = mode === "guide" ? Boolean(reason) || blockedByError || canAnswer : mode !== "ask" && !canWrite;
  const inputDisabled = blocked || (setupChat && (!canWrite || blockedByError)) || (running && !canQueueWhileRunning);
  bridge.current = {
    submit: (text) => onSubmit(text, attach && mode !== "answer" ? context : null),
    stop: onStop,
    canQueue: canQueueWhileRunning,
    disabled: inputDisabled,
  };
  useEffect(() => {
    if (!draftRequest) return;
    if (!aui.composer().getState().text.trim()) aui.composer().setText(draftRequest.text);
    const frame = requestAnimationFrame(() => inputRef.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [draftRequest, aui]);

  let placeholder = "Tell the agent what to do, or ask why…";
  if (mode === "answer") placeholder = "Or type your own answer…";
  else if (mode === "ask") placeholder = "Ask about this run…";
  else if (mode === "branch") placeholder = "What should the new run do differently?";
  else if (mode === "change") placeholder = "Describe your alternative…";
  else if (reason) placeholder = reason.text;
  else if (blockedByError) placeholder = "No agent model configured.";
  else if (hasOpenDecision) placeholder = "Or type your own answer, or ask why…";
  else if (running && canQueueWhileRunning) placeholder = "Send a note while the agent works…";

  if (setupChat && (mode === "ask" || mode === "guide") && !reason && !running && !hasOpenDecision) {
    placeholder = canWrite ? "Ask Steward about your data…" : "View only";
  }

  const modeOptions: ModeOption[] = [
    ...(canWrite && canAnswer
      ? [
          {
            value: "answer",
            label: "Answer question",
            shortLabel: "Answer",
            description: "Reply directly to the open question",
            icon: CornerDownRight,
            pillTone:
              "bg-amber-500/12 text-amber-900 hover:bg-amber-500/18 dark:bg-amber-400/15 dark:text-amber-200 dark:hover:bg-amber-400/22",
            iconTone: "text-amber-600 dark:text-amber-400",
          },
        ]
      : []),
    {
      value: "ask",
      label: setupChat ? "Ask" : "Ask · read only",
      shortLabel: "Ask",
      description: "Ask a question without changing the run",
      icon: MessageCircleQuestion,
      pillTone: "bg-muted/70 text-foreground/85 hover:bg-muted",
      iconTone: "text-muted-foreground",
    },
    ...(canWrite && !canAnswer
      ? [
          {
            value: "guide",
            label: setupChat ? "Guide" : "Guide · next step",
            shortLabel: "Guide",
            description: "Direct what the agent does next",
            icon: Compass,
            pillTone:
              "bg-sky-500/12 text-sky-900 hover:bg-sky-500/18 dark:bg-sky-400/15 dark:text-sky-200 dark:hover:bg-sky-400/22",
            iconTone: "text-sky-600 dark:text-sky-400",
          },
        ]
      : []),
    ...(allowBranch && canWrite && !setupChat
      ? [
          {
            value: "branch",
            label: "Branch a new run",
            shortLabel: "Branch",
            description: "Fork from a phase with new instructions",
            icon: GitBranch,
            pillTone:
              "bg-violet-500/12 text-violet-900 hover:bg-violet-500/18 dark:bg-violet-400/15 dark:text-violet-200 dark:hover:bg-violet-400/22",
            iconTone: "text-violet-600 dark:text-violet-400",
          },
        ]
      : []),
    ...(canWrite && hasOpenDecision
      ? [
          {
            value: "change",
            label: "Change proposal",
            shortLabel: "Change",
            description: "Ask to clarify or suggest an alternative",
            icon: PencilLine,
            pillTone:
              "bg-orange-500/12 text-orange-900 hover:bg-orange-500/18 dark:bg-orange-400/15 dark:text-orange-200 dark:hover:bg-orange-400/22",
            iconTone: "text-orange-600 dark:text-orange-400",
          },
        ]
      : []),
  ];

  const activeMode = modeOptions.find((option) => option.value === mode) ?? modeOptions[0];
  const ActiveModeIcon = activeMode.icon;

  const uniqueId = useId();
  const inputId = setupChat ? uniqueId : "steward-message";

  return (
    <div
      className={cn(
        "flex flex-col gap-2",
        docked
          ? "px-3.5 pt-2.5 pb-2.5"
          : cn(
              "bg-background px-3 pt-1.5 pb-3",
              setupChat && "bg-transparent px-4 pb-4",
              process.env.NODE_ENV !== "production" && "max-md:pb-16",
            ),
      )}
    >
      {!setupChat && error && <StudioErrorAlert error={error} onAction={onErrorAction} />}

      <ComposerPrimitive.Root
        className={cn(
          "flex flex-col overflow-hidden transition-[border-color,box-shadow,background-color]",
          docked
            ? "gap-2 bg-transparent"
            : cn(
                "gap-2.5 rounded-2xl border border-border bg-card px-3.5 pt-3 pb-2.5 shadow-xs focus-within:border-foreground/35 focus-within:ring-2 focus-within:ring-ring/20 dark:border-border/80 dark:focus-within:border-foreground/25 dark:focus-within:ring-0",
                setupChat && "gap-2 rounded-xl px-3 py-3 shadow-sm",
                blocked && "bg-muted/30",
              ),
        )}
      >
        {!docked && attach && (
          <div className="flex flex-wrap items-center gap-1">
            <Badge variant="outline" className="h-auto max-w-full gap-1 pr-0">
              <span className="truncate" title={context}>
                @ {context}
              </span>
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label={setupChat ? "Remove setup context" : "Remove current view"}
                type="button"
                onClick={() => setAttach(false)}
              >
                <X />
              </Button>
            </Badge>
          </div>
        )}
        <label htmlFor={inputId} className="block">
          <span className="sr-only">Message</span>
          <ComposerPrimitive.Input
            id={inputId}
            aria-label="Message"
            ref={inputRef}
            rows={setupChat || docked ? 1 : 2}
            maxLength={4000}
            disabled={inputDisabled}
            placeholder={placeholder}
            className={cn(
              "block max-h-30 w-full resize-none bg-transparent text-foreground text-sm leading-6 outline-none placeholder:text-muted-foreground disabled:cursor-not-allowed disabled:opacity-70",
              docked ? "min-h-8" : "min-h-11",
            )}
          />
        </label>

        <ChatComposerToolbar className="flex-wrap gap-y-1.5">
          <div className="flex min-w-0 flex-wrap items-center gap-1">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label="Add context or actions"
                  className="size-7 shrink-0 rounded-full text-muted-foreground hover:bg-muted hover:text-foreground"
                >
                  <Plus className="size-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" side="top" className="w-60 rounded-xl p-1">
                <DropdownMenuGroup>
                  <DropdownMenuItem
                    onSelect={() => setAttach((prev) => !prev)}
                    className="gap-2 rounded-lg py-1.5 text-xs"
                  >
                    <Eye className="size-3.5 text-muted-foreground" aria-hidden="true" />
                    <span className="min-w-0 flex-1 truncate">
                      {setupChat ? "Include setup context" : "Include current view"}
                    </span>
                    {attach && <Check className="size-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />}
                  </DropdownMenuItem>
                  {onUploadDataset && (
                    <>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem onSelect={onUploadDataset} className="gap-2 rounded-lg py-1.5 text-xs">
                        <Upload className="size-3.5 text-muted-foreground" aria-hidden="true" />
                        <span>Upload dataset</span>
                      </DropdownMenuItem>
                    </>
                  )}
                </DropdownMenuGroup>
              </DropdownMenuContent>
            </DropdownMenu>

            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  aria-label={`Message mode: ${activeMode.label}`}
                  className={cn(
                    "inline-flex h-7 shrink-0 cursor-pointer items-center gap-1.5 rounded-full px-2.5 font-medium text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
                    activeMode.pillTone,
                  )}
                >
                  <ActiveModeIcon className={cn("size-3.5 shrink-0", activeMode.iconTone)} aria-hidden="true" />
                  <span className="truncate">{extraControls ? activeMode.shortLabel : activeMode.label}</span>
                  <ChevronDown className="size-3 shrink-0 opacity-65" aria-hidden="true" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" side="top" className="w-64 rounded-xl p-1">
                <DropdownMenuGroup>
                  {modeOptions.map((option) => {
                    const OptionIcon = option.icon;
                    const isSelected = option.value === activeMode.value;
                    return (
                      <DropdownMenuItem
                        key={option.value}
                        onSelect={() => setMode(option.value)}
                        className="items-start gap-2.5 rounded-lg px-2 py-2 text-xs"
                      >
                        <OptionIcon className={cn("mt-0.5 size-3.5 shrink-0", option.iconTone)} aria-hidden="true" />
                        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                          <span className="font-medium text-foreground leading-tight">{option.label}</span>
                          <span className="text-[11px] text-muted-foreground leading-snug">{option.description}</span>
                        </span>
                        {isSelected && (
                          <Check className="mt-0.5 size-3.5 shrink-0 text-foreground" aria-hidden="true" />
                        )}
                      </DropdownMenuItem>
                    );
                  })}
                </DropdownMenuGroup>
              </DropdownMenuContent>
            </DropdownMenu>

            {extraControls}
          </div>

          <div className="ml-auto flex shrink-0 items-center gap-1">
            {running && mode !== "ask" && (
              <ComposerPrimitive.Cancel
                type="button"
                aria-label="Stop"
                onClickCapture={(event) => {
                  event.preventDefault();
                  aui.thread().cancelRun();
                }}
                className="inline-flex h-6 items-center gap-1 rounded-md px-2 text-muted-foreground text-xs hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <Square data-icon="inline-start" className="size-3 fill-current" />
                Stop
              </ComposerPrimitive.Cancel>
            )}
            <ComposerPrimitive.Send asChild>
              <Button
                type="submit"
                size="icon-sm"
                aria-label={running && !canQueueWhileRunning ? "Running" : "Send"}
                disabled={inputDisabled}
                className="size-7 shrink-0 rounded-full bg-foreground text-background hover:bg-foreground/90"
              >
                {running && !canQueueWhileRunning ? <Spinner className="size-3.5" /> : <ArrowUp className="size-4" />}
              </Button>
            </ComposerPrimitive.Send>
          </div>
        </ChatComposerToolbar>
        {running && canQueueWhileRunning && <p className="text-muted-foreground text-xs">Message will be queued</p>}
      </ComposerPrimitive.Root>
    </div>
  );
}
