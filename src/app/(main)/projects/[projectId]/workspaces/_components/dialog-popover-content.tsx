"use client";

import type * as React from "react";

import { cn } from "cn";
import { Popover as PopoverPrimitive } from "radix-ui";

/**
 * Popover content portaled inside a Radix Dialog's DOM subtree (`container`) so the
 * Dialog's FocusScope and RemoveScroll allow typing in CommandInput and wheel-scrolling
 * in CommandList without modifying `src/components/ui/popover.tsx`.
 */
export function DialogPopoverContent({
  container,
  className,
  align = "start",
  sideOffset = 4,
  collisionPadding = 12,
  collisionBoundary,
  ...props
}: React.ComponentProps<typeof PopoverPrimitive.Content> & {
  container: HTMLElement | null;
}) {
  return (
    <PopoverPrimitive.Portal container={container ?? undefined}>
      <PopoverPrimitive.Content
        data-slot="popover-content"
        align={align}
        sideOffset={sideOffset}
        collisionPadding={collisionPadding}
        collisionBoundary={collisionBoundary ?? container}
        className={cn(
          "z-50 flex max-h-[min(18rem,var(--radix-popover-content-available-height))] w-(--radix-popover-trigger-width) origin-(--radix-popover-content-transform-origin) flex-col overflow-hidden rounded-lg bg-popover p-0 text-popover-foreground text-sm shadow-md outline-hidden ring-1 ring-foreground/10 duration-100 data-closed:animate-out data-open:animate-in data-closed:fade-out-0 data-open:fade-in-0 data-closed:zoom-out-95 data-open:zoom-in-95 data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 [&_[data-slot=command-input-wrapper]]:shrink-0 [&_[data-slot=command-input-wrapper]]:border-border/60 [&_[data-slot=command-input-wrapper]]:border-b [&_[data-slot=command-input-wrapper]]:pb-1.5 [&_[data-slot=command-list]]:min-h-0 [&_[data-slot=command-list]]:flex-1 [&_[data-slot=command]]:max-h-[min(18rem,var(--radix-popover-content-available-height))]",
          className,
        )}
        {...props}
      />
    </PopoverPrimitive.Portal>
  );
}
