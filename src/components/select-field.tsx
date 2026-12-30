"use client";

import { cn } from "cn";

import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

/** The select keeps "" for "nothing chosen", so the item that clears it needs a value of its own. */
const CLEAR = "__clear__";

export interface SelectFieldOption<T extends string = string> {
  readonly value: T;
  readonly label: string;
  readonly disabled?: boolean;
}

/**
 * One choice of a list, drawn like the rest of the app. Replaces `<select>`, whose list the browser draws in its own
 * style. With `clearLabel` the choice can be taken back: that item gives "".
 */
export function SelectField<T extends string>({
  id,
  value,
  options,
  onChange,
  placeholder = "Choose",
  clearLabel,
  disabled,
  size,
  className,
  "aria-label": ariaLabel,
  "aria-invalid": ariaInvalid,
}: {
  readonly id?: string;
  readonly value: T | "";
  readonly options: readonly SelectFieldOption<T>[];
  readonly onChange: (value: T | "") => void;
  readonly placeholder?: string;
  readonly clearLabel?: string;
  readonly disabled?: boolean;
  readonly size?: "sm" | "default";
  readonly className?: string;
  readonly "aria-label"?: string;
  readonly "aria-invalid"?: boolean;
}) {
  return (
    <Select
      value={value}
      disabled={disabled}
      onValueChange={(next) => {
        // inside a form the select also reports "" when its list changes; only a press on an item is a choice
        if (next) onChange(next === CLEAR ? "" : (next as T));
      }}
    >
      <SelectTrigger
        id={id}
        size={size}
        aria-label={ariaLabel}
        aria-invalid={ariaInvalid}
        className={cn("w-full min-w-0", className)}
      >
        {/* a value the list does not offer is still shown */}
        <SelectValue placeholder={placeholder}>
          <span className="truncate">{options.find((option) => option.value === value)?.label ?? value}</span>
        </SelectValue>
      </SelectTrigger>
      {/* never narrower than the field, or the tick of the chosen item is cut off */}
      <SelectContent
        position="popper"
        align="start"
        className="max-w-(--radix-select-trigger-width) sm:max-w-[max(var(--radix-select-trigger-width),36rem)]"
      >
        <SelectGroup>
          {clearLabel && (
            <SelectItem value={CLEAR} className="text-muted-foreground">
              {clearLabel}
            </SelectItem>
          )}
          {options.map((option) => (
            <SelectItem key={option.value} value={option.value} disabled={option.disabled}>
              {option.label}
            </SelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  );
}
