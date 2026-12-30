"use client";

import { cn } from "cn";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";

import type { AskPicture, AskQuestionItem } from "./timeline-reducer";

const said = (value: number, unit: string | null) =>
  `${value.toLocaleString("en-US", { maximumFractionDigits: 3 })}${unit ? ` ${unit}` : ""}`;

function Picture({ picture: { form, title, unit, items, mark, markLabel } }: { picture: AskPicture }) {
  const values = items.flatMap((i) => [i.value, i.low ?? i.value, i.high ?? i.value]).concat(mark ?? 0, 0);
  const [least, most] = [Math.min(...values), Math.max(...values)];
  const pad = form === "range" ? (most - least) * 0.06 : 0;
  const from = least - pad;
  const width = most + pad - from || 1;
  const at = (value: number) => ((value - from) / width) * 100;
  return (
    <figure className="flex min-w-0 flex-col gap-2 rounded-lg border bg-background p-3">
      {title && <figcaption className="font-medium text-foreground text-xs">{title}</figcaption>}
      <ul className="flex flex-col gap-2">
        {items.map((item) => (
          <li key={item.label} className="flex min-w-0 flex-col gap-1 text-xs">
            <span className="flex items-baseline justify-between gap-3">
              <span className={cn("min-w-0", item.standsOut ? "font-medium text-foreground" : "text-muted-foreground")}>
                {item.label}
              </span>
              <span className="shrink-0 text-foreground tabular-nums">
                {said(item.value, unit)}
                {item.low !== null && item.high !== null && (
                  <span className="text-muted-foreground">
                    {" "}
                    ({said(item.low, null)} to {said(item.high, null)})
                  </span>
                )}
              </span>
            </span>
            <span className="relative block h-2.5 rounded-full bg-muted" aria-hidden="true">
              {form === "bars" ? (
                <span
                  className={cn("absolute inset-y-0 rounded-full", item.standsOut ? "bg-sky-600" : "bg-sky-600/40")}
                  style={{
                    left: `${at(Math.min(0, item.value))}%`,
                    width: `${Math.max(1, (Math.abs(item.value) / width) * 100)}%`,
                  }}
                />
              ) : (
                <>
                  {item.low !== null && item.high !== null && (
                    <span
                      className="absolute inset-y-[3px] rounded-full bg-sky-600/45"
                      style={{ left: `${at(item.low)}%`, width: `${((item.high - item.low) / width) * 100}%` }}
                    />
                  )}
                  <span
                    className="absolute top-1/2 size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-sky-600"
                    style={{ left: `${at(item.value)}%` }}
                  />
                </>
              )}
              {mark !== null && (
                <span className="absolute -inset-y-0.5 w-0.5 bg-amber-500" style={{ left: `${at(mark)}%` }} />
              )}
            </span>
          </li>
        ))}
      </ul>
      {mark !== null && (
        <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
          <span className="h-2.5 w-0.5 bg-amber-500" aria-hidden="true" />
          {markLabel ?? "The mark"}: {said(mark, unit)}
        </p>
      )}
    </figure>
  );
}

export const hasBasis = (ask: AskQuestionItem) =>
  Boolean(ask.evidence?.length) || Boolean(ask.unsure) || Boolean(ask.picture);

/** What a question of the agent rests on, and what could make its reading wrong. */
export function AskBasis({ ask }: { ask: AskQuestionItem }) {
  return (
    <div className="flex min-w-0 flex-col gap-2.5 text-xs leading-relaxed">
      {Boolean(ask.evidence?.length) && (
        <div className="flex flex-col gap-1">
          <p className="font-medium text-foreground">What it rests on</p>
          <ul className="flex flex-col gap-1">
            {ask.evidence?.map(({ says, source }) => (
              <li key={says} className="flex items-baseline gap-2">
                <span className="size-1.5 shrink-0 -translate-y-px rounded-full bg-sky-600" aria-hidden="true" />
                <span className="min-w-0 text-foreground/90">
                  {says}
                  {source && <span className="text-muted-foreground"> ({source})</span>}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {ask.picture && <Picture picture={ask.picture} />}
      {ask.unsure && (
        <p className="text-foreground/90">
          <span className="font-medium text-amber-800 dark:text-amber-300">Not sure: </span>
          {ask.unsure}
        </p>
      )}
    </div>
  );
}

/** The options of a question that takes more than one. */
export function SeveralOptions({
  options,
  chosen,
  disabled,
  onChange,
  onSend,
}: {
  options: AskQuestionItem["options"];
  chosen: readonly string[];
  disabled: boolean;
  onChange(chosen: string[]): void;
  onSend(): void;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      {options.map((option, at) => (
        // biome-ignore lint/a11y/noLabelWithoutControl: the checkbox inside is a button with the role
        <label
          key={option.label}
          className={cn(
            "flex cursor-pointer items-start gap-2.5 rounded-xl border bg-card px-3 py-2.5 hover:bg-muted/40",
            chosen.includes(option.label) && "border-sky-600/50 bg-sky-500/[0.06]",
          )}
        >
          <Checkbox
            className="mt-0.5"
            checked={chosen.includes(option.label)}
            disabled={disabled}
            aria-label={option.label}
            onCheckedChange={(on) =>
              onChange(
                options.flatMap(({ label }, i) => ((i === at ? on === true : chosen.includes(label)) ? [label] : [])),
              )
            }
          />
          <span className="min-w-0 flex-1">
            <span className="block font-medium text-[13px] text-foreground leading-snug">{option.label}</span>
            {option.consequence && (
              <span className="block text-muted-foreground text-xs leading-relaxed">{option.consequence}</span>
            )}
          </span>
          {option.recommended && <Badge variant="secondary">Recommended</Badge>}
        </label>
      ))}
      <div className="flex justify-end">
        <Button type="button" size="sm" disabled={disabled || !chosen.length} onClick={onSend}>
          {chosen.length ? `Send ${chosen.length} chosen` : "Send"}
        </Button>
      </div>
    </div>
  );
}
