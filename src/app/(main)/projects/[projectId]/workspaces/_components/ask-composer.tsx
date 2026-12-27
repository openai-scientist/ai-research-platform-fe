"use client";

import type { ReactNode, Ref } from "react";

import { ComposerPrimitive } from "@assistant-ui/react";
import { cn } from "cn";
import { ArrowUp, X } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";

/** What every studio's box says while nothing is typed. */
export const ASK_PLACEHOLDER = "Ask anything about this run…";

/**
 * The box of "Ask the assistant", the same in the Data, Hypothesis, Design and Execution studios: what the question is
 * about, the text and Send. A question can be written while the assistant works, and sent once it is done.
 */
export function AskComposer({
  context,
  onDetach,
  running,
  disabled = false,
  placeholder = ASK_PLACEHOLDER,
  inputRef,
  notice,
}: {
  /** The view sent along with the question; null when there is none or it was removed. */
  context: string | null;
  onDetach(): void;
  running: boolean;
  disabled?: boolean;
  placeholder?: string;
  inputRef?: Ref<HTMLTextAreaElement>;
  /** A line over the box, such as a lost connection. */
  notice?: ReactNode;
}) {
  const ready = !disabled && !running;
  return (
    <div
      className={cn("flex flex-col gap-2 px-3 pt-1.5 pb-3", process.env.NODE_ENV !== "production" && "max-md:pb-16")}
    >
      {notice}
      <ComposerPrimitive.Root
        className={cn(
          "flex flex-col gap-2.5 overflow-hidden rounded-2xl border border-border bg-background px-3.5 pt-3 pb-2.5 shadow-xs transition-[border-color,box-shadow,background-color] focus-within:border-foreground/35 focus-within:ring-2 focus-within:ring-ring/20 dark:border-border/80 dark:focus-within:border-foreground/25 dark:focus-within:ring-0",
          disabled && "bg-muted/30",
        )}
      >
        {context && (
          <Badge variant="outline" className="h-auto max-w-full gap-1 self-start pr-0">
            <span className="truncate" title={context}>
              @ {context}
            </span>
            <Button variant="ghost" size="icon-xs" aria-label="Remove current view" type="button" onClick={onDetach}>
              <X />
            </Button>
          </Badge>
        )}
        <div className="flex items-end gap-2">
          <ComposerPrimitive.Input
            aria-label="Message"
            ref={inputRef}
            rows={2}
            maxLength={4000}
            disabled={disabled}
            // Enter would empty the box while nothing can be sent
            submitMode={running ? "none" : "enter"}
            placeholder={placeholder}
            className="block max-h-30 min-h-11 w-full min-w-0 flex-1 resize-none bg-transparent text-foreground text-sm leading-6 outline-none placeholder:text-muted-foreground disabled:cursor-not-allowed disabled:opacity-70"
          />
          <ComposerPrimitive.Send asChild>
            <Button
              type="submit"
              size="icon-sm"
              aria-label={running ? "The assistant is working" : "Send"}
              disabled={!ready}
              className="size-7 shrink-0 rounded-full bg-foreground text-background hover:bg-foreground/90"
            >
              {running ? <Spinner className="size-3.5" /> : <ArrowUp className="size-4" />}
            </Button>
          </ComposerPrimitive.Send>
        </div>
      </ComposerPrimitive.Root>
    </div>
  );
}
