"use client";

import type { ComponentType, ReactNode } from "react";

import { AuiIf, ComposerPrimitive, MessagePrimitive, ThreadPrimitive, useAui, useAuiState } from "@assistant-ui/react";
import { cn } from "cn";
import { ArrowDown, ArrowUp, Square } from "lucide-react";

import { MessageActions } from "@/components/affectui/message-actions";
import { ThinkingLoader } from "@/components/affectui/thinking-loader";
import { MarkdownText } from "@/components/assistant-ui/markdown-text";
import { Button } from "@/components/ui/button";

export interface ThreadProps {
  /** Text shown in the empty thread, above the starter questions. */
  welcomeTitle: string;
  welcomeDescription: string;
  /** Questions offered as one-click starters while the thread is empty. */
  suggestions: readonly string[];
  placeholder: string;
  /** Labels the thinking pill walks through while an answer is on its way. */
  pendingPhases: readonly string[];
  /** Rendered under an assistant message's text; reads the message's own state. */
  AssistantExtras?: ComponentType;
  /** When set, the composer and the starters are off and this says why. */
  disabledReason?: string | null;
}

/** Everything an assistant message can say as plain text, for the copy action. */
function useMessageText(): string {
  return useAuiState((state) =>
    state.message.content
      .flatMap((part) => (part.type === "text" ? [part.text] : []))
      .join("\n")
      .trim(),
  );
}

function UserMessage() {
  return (
    <MessagePrimitive.Root
      data-role="user"
      className="fade-in slide-in-from-bottom-1 flex animate-in justify-end duration-150 motion-reduce:animate-none"
    >
      <div className="max-w-[85%] wrap-break-word rounded-2xl rounded-br-md bg-primary px-4 py-2 text-primary-foreground text-sm">
        <MessagePrimitive.Parts />
      </div>
    </MessagePrimitive.Root>
  );
}

function AssistantMessage({ phases, Extras }: { phases: readonly string[]; Extras?: ComponentType }) {
  const running = useAuiState((state) => state.message.status?.type === "running");
  const text = useMessageText();

  return (
    <MessagePrimitive.Root
      data-role="assistant"
      data-ui-message=""
      className="fade-in slide-in-from-bottom-1 flex min-w-0 animate-in flex-col gap-2 duration-150 motion-reduce:animate-none"
    >
      {running ? (
        <div className="w-fit">
          <ThinkingLoader phases={[...phases]} />
        </div>
      ) : (
        <>
          <div className="min-w-0 text-foreground">
            <MessagePrimitive.Parts components={{ Text: MarkdownText }} />
          </div>
          {Extras && <Extras />}
          {text && <MessageActions text={text} actions={["copy"]} label="Answer actions" />}
        </>
      )}
    </MessagePrimitive.Root>
  );
}

function ThreadMessage({ phases, Extras }: { phases: readonly string[]; Extras?: ComponentType }) {
  const role = useAuiState((state) => state.message.role);
  return role === "user" ? <UserMessage /> : <AssistantMessage phases={phases} Extras={Extras} />;
}

function Starters({ suggestions, disabled }: { suggestions: readonly string[]; disabled: boolean }) {
  const aui = useAui();
  return (
    <ul className="flex flex-wrap justify-center gap-2">
      {suggestions.map((question) => (
        <li key={question}>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={disabled}
            className="h-auto whitespace-normal py-1.5 text-start font-normal"
            onClick={() => aui.thread().append({ role: "user", content: [{ type: "text", text: question }] })}
          >
            {question}
          </Button>
        </li>
      ))}
    </ul>
  );
}

function Composer({ placeholder, disabledReason }: { placeholder: string; disabledReason?: string | null }) {
  const disabled = Boolean(disabledReason);
  return (
    <ComposerPrimitive.Root className="flex flex-col gap-1.5">
      <div
        className={cn(
          "flex items-end gap-2 rounded-2xl border bg-card p-2 shadow-xs transition-[border-color,box-shadow] focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/30",
          disabled && "opacity-60",
        )}
      >
        <ComposerPrimitive.Input
          rows={1}
          maxLength={4000}
          disabled={disabled}
          placeholder={disabledReason ?? placeholder}
          aria-label="Your question"
          className="max-h-40 min-h-9 flex-1 resize-none bg-transparent px-2 py-1.5 text-sm outline-none placeholder:text-muted-foreground disabled:cursor-not-allowed"
        />
        <AuiIf condition={(state) => !state.thread.isRunning}>
          <ComposerPrimitive.Send asChild>
            <Button type="submit" size="icon" className="size-9 shrink-0 rounded-full" disabled={disabled}>
              <ArrowUp />
              <span className="sr-only">Ask</span>
            </Button>
          </ComposerPrimitive.Send>
        </AuiIf>
        <AuiIf condition={(state) => state.thread.isRunning}>
          <ComposerPrimitive.Cancel asChild>
            <Button type="button" size="icon" variant="secondary" className="size-9 shrink-0 rounded-full">
              <Square className="fill-current" />
              <span className="sr-only">Stop</span>
            </Button>
          </ComposerPrimitive.Cancel>
        </AuiIf>
      </div>
    </ComposerPrimitive.Root>
  );
}

/** A chat thread on assistant-ui's primitives, styled with the app's theme tokens. */
export function Thread({
  welcomeTitle,
  welcomeDescription,
  suggestions,
  placeholder,
  pendingPhases,
  AssistantExtras,
  disabledReason,
}: ThreadProps) {
  const disabled = Boolean(disabledReason);
  const empty: ReactNode = (
    <div className="flex flex-1 flex-col items-center justify-center gap-4 px-2 py-8 text-center">
      <div className="flex max-w-md flex-col gap-1">
        <p className="font-heading text-xl tracking-tight">{welcomeTitle}</p>
        <p className="text-muted-foreground text-sm">{welcomeDescription}</p>
      </div>
      <Starters suggestions={suggestions} disabled={disabled} />
    </div>
  );

  return (
    <ThreadPrimitive.Root className="flex h-full min-h-0 flex-col">
      <ThreadPrimitive.Viewport className="relative flex min-h-0 flex-1 flex-col overflow-y-auto scroll-smooth px-1">
        <AuiIf condition={(state) => state.thread.isEmpty}>{empty}</AuiIf>
        <div className="flex flex-col gap-5 py-2">
          <ThreadPrimitive.Messages>
            {() => <ThreadMessage phases={pendingPhases} Extras={AssistantExtras} />}
          </ThreadPrimitive.Messages>
        </div>
        <ThreadPrimitive.ScrollToBottom asChild>
          <Button
            type="button"
            variant="outline"
            size="icon"
            className="sticky bottom-2 z-10 mt-auto size-8 self-center rounded-full disabled:invisible"
          >
            <ArrowDown />
            <span className="sr-only">Scroll to the latest answer</span>
          </Button>
        </ThreadPrimitive.ScrollToBottom>
      </ThreadPrimitive.Viewport>
      <div className="pt-3">
        <Composer placeholder={placeholder} disabledReason={disabledReason} />
      </div>
    </ThreadPrimitive.Root>
  );
}
