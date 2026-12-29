"use client";

import { type ComponentProps, useEffect, useState } from "react";

import { cn } from "cn";
import { Check, Copy, CornerDownRight } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";

export function ChatUserBubble({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <div
      className={cn(
        "wrap-break-word rounded-2xl rounded-br-md bg-muted px-4 py-3 text-foreground text-sm leading-relaxed",
        className,
      )}
    >
      {children}
    </div>
  );
}

export function UserQuestionBubble({ question, parentNumber }: { question: string; parentNumber?: string | null }) {
  return (
    <div className="flex justify-end">
      <div className="flex max-w-[85%] flex-col items-end gap-1">
        {parentNumber && (
          <span className="inline-flex items-center gap-1 px-1 text-[11px] text-muted-foreground">
            <CornerDownRight className="size-3" aria-hidden="true" />
            <span>Follow-up to {parentNumber}</span>
          </span>
        )}
        <ChatUserBubble>{question}</ChatUserBubble>
      </div>
    </div>
  );
}

export function ChatComposerForm({ className, ...props }: ComponentProps<"form">) {
  return (
    <form
      {...props}
      className={cn(
        "flex flex-col overflow-hidden rounded-2xl border border-border bg-card transition-[border-color,box-shadow,background-color] focus-within:border-foreground/35 focus-within:ring-2 focus-within:ring-ring/20",
        className,
      )}
    />
  );
}

export function ChatComposerInput({ className, ...props }: ComponentProps<"textarea">) {
  return (
    <Textarea
      {...props}
      className={cn(
        "field-sizing-fixed block min-h-0 resize-none rounded-none border-0 bg-transparent! p-0 text-foreground text-sm leading-6 focus-visible:ring-0 disabled:opacity-75",
        className,
      )}
    />
  );
}

export function ChatComposerToolbar({ className, ...props }: ComponentProps<"div">) {
  return <div {...props} className={cn("flex min-w-0 flex-wrap items-center justify-between gap-2", className)} />;
}

export function ChatProgressToggle({
  expanded,
  className,
  ...props
}: ComponentProps<typeof Button> & { expanded: boolean }) {
  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      {...props}
      aria-expanded={expanded}
      className={cn(
        "h-auto justify-start gap-1.5 whitespace-normal text-left text-muted-foreground text-xs",
        className,
      )}
    />
  );
}

export function ChatCopyButton({ text, iconOnly = false }: { text: string; iconOnly?: boolean }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 1500);
    return () => window.clearTimeout(timer);
  }, [copied]);
  const copy = () => {
    if (!navigator.clipboard?.writeText) {
      toast.error("Could not copy response");
      return;
    }
    void navigator.clipboard.writeText(text).then(
      () => {
        setCopied(true);
        if (iconOnly) toast.success("Response copied");
      },
      () => toast.error("Could not copy response"),
    );
  };
  return (
    <Button
      type="button"
      variant="ghost"
      size={iconOnly ? "icon-xs" : "xs"}
      aria-label={iconOnly ? "Copy response" : undefined}
      onClick={copy}
      className={
        iconOnly ? undefined : "h-7 gap-1 px-2 text-foreground/75 text-xs hover:bg-secondary hover:text-foreground"
      }
    >
      {copied ? (
        <Check data-icon="inline-start" className="text-emerald-600 dark:text-emerald-400" />
      ) : (
        <Copy data-icon="inline-start" />
      )}
      {!iconOnly && <span>{copied ? "Copied" : "Copy"}</span>}
    </Button>
  );
}
