"use client";

import type { ComponentProps } from "react";

import { ChevronDown } from "lucide-react";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from "@/components/ui/input-group";

export interface Suggestion {
  value: string;
  /** What the value means, when it does not speak for itself. */
  hint?: string;
}

/** The suggestions containing the typed text; all of them once one is chosen or when none match. */
export function matchingSuggestions(suggestions: readonly Suggestion[], typed: string): readonly Suggestion[] {
  const text = typed.trim().toLowerCase();
  if (!text || suggestions.some((item) => item.value.toLowerCase() === text)) return suggestions;
  const matches = suggestions.filter((item) => `${item.value} ${item.hint ?? ""}`.toLowerCase().includes(text));
  return matches.length > 0 ? matches : suggestions;
}

/** Free text with common values one click away. Replaces `<datalist>`, which browsers draw in their own style. */
export function SuggestionInput({
  value,
  onChange,
  suggestions,
  menuLabel,
  disabled,
  ...props
}: Omit<ComponentProps<typeof InputGroupInput>, "value" | "onChange" | "list"> & {
  value: string;
  onChange: (value: string) => void;
  suggestions: readonly Suggestion[];
  /** Accessible name of the button that opens the list. */
  menuLabel: string;
}) {
  return (
    <InputGroup>
      <InputGroupInput
        autoComplete="off"
        {...props}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        disabled={disabled}
      />
      <InputGroupAddon align="inline-end">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <InputGroupButton size="icon-xs" aria-label={menuLabel} disabled={disabled}>
              <ChevronDown />
            </InputGroupButton>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="end"
            sideOffset={8}
            className="max-h-[min(20rem,var(--radix-dropdown-menu-content-available-height))] w-80 max-w-[calc(100vw-2rem)]"
          >
            <DropdownMenuRadioGroup value={value} onValueChange={onChange}>
              {matchingSuggestions(suggestions, value).map((item) => (
                <DropdownMenuRadioItem key={item.value} value={item.value} className="whitespace-nowrap">
                  <span className={item.hint ? "font-medium" : "truncate"}>{item.value}</span>
                  {item.hint && <span className="truncate text-muted-foreground">{item.hint}</span>}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </InputGroupAddon>
    </InputGroup>
  );
}
