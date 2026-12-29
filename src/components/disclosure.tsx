import type { ReactNode } from "react";

import { cn } from "cn";
import { ChevronRight } from "lucide-react";

import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";

/** A line of text that opens what is under it. Replaces a bare `<details>`, whose marker the browser draws. */
export function Disclosure({
  title,
  className,
  triggerClassName,
  children,
}: {
  readonly title: ReactNode;
  readonly className?: string;
  readonly triggerClassName?: string;
  readonly children: ReactNode;
}) {
  return (
    <Collapsible className={cn("min-w-0", className)}>
      <CollapsibleTrigger
        className={cn(
          "group flex max-w-full cursor-pointer items-center gap-1.5 rounded-sm text-left outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring",
          triggerClassName,
        )}
      >
        <ChevronRight
          aria-hidden="true"
          className="size-3.5 shrink-0 text-muted-foreground transition-transform group-data-[state=open]:rotate-90 motion-reduce:transition-none"
        />
        {title}
      </CollapsibleTrigger>
      <CollapsibleContent>{children}</CollapsibleContent>
    </Collapsible>
  );
}
