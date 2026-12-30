"use client";

import { useState } from "react";

import { cn } from "cn";
import { format, parseISO } from "date-fns";
import { CalendarIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

/** One day as `yyyy-MM-dd`, "" for none. Replaces `<input type="date">`, whose calendar the browser draws. */
export function DateField({
  id,
  value,
  onChange,
  className,
}: {
  readonly id?: string;
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly className?: string;
}) {
  const [open, setOpen] = useState(false);
  const date = value ? parseISO(value) : undefined;
  const choose = (next: string) => {
    onChange(next);
    setOpen(false);
  };
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          id={id}
          type="button"
          variant="outline"
          className={cn("w-44 justify-between font-normal", !date && "text-muted-foreground", className)}
        >
          {date ? format(date, "d MMM yyyy") : "Choose a date"}
          <CalendarIcon data-icon="inline-end" aria-hidden="true" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-auto gap-0 p-0">
        <Calendar
          mode="single"
          autoFocus
          selected={date}
          defaultMonth={date}
          onSelect={(next) => choose(next ? format(next, "yyyy-MM-dd") : "")}
        />
        {date && (
          <Button type="button" variant="ghost" size="sm" className="m-2 mt-0 self-end" onClick={() => choose("")}>
            Clear
          </Button>
        )}
      </PopoverContent>
    </Popover>
  );
}
