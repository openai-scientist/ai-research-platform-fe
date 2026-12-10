"use client";

import { useState } from "react";

import { CircleHelp } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Spinner } from "@/components/ui/spinner";
import { useWhyQuery } from "@/hooks/use-design-query";
import type { StepTeaching } from "@/lib/api/services/fetch-design";

import { words } from "./design-labels";

/** What a step teaches, open on the step's screen (spec 6a): what to know, what you enter, where to find it. Plain
    text under headings, the way a guide reads; nothing folded away. */
export function StepTeach({ teach }: { teach: StepTeaching | undefined }) {
  if (!teach) return null;
  return (
    <section aria-label="What this step needs" className="flex flex-col gap-4">
      <h3 className="font-semibold text-sm">What you do in this step</h3>
      <div className="grid gap-x-8 gap-y-4 text-sm md:grid-cols-3">
        <div className="flex flex-col gap-1.5">
          <h4 className="font-medium">What to know</h4>
          <p className="text-muted-foreground leading-relaxed">{teach.know}</p>
        </div>
        <div className="flex flex-col gap-1.5">
          <h4 className="font-medium">What you enter</h4>
          <ul className="flex list-disc flex-col gap-1 pl-4 text-muted-foreground leading-relaxed">
            {teach.enter.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </div>
        <div className="flex flex-col gap-1.5">
          <h4 className="font-medium">Where to find it</h4>
          <ul className="flex list-disc flex-col gap-1 pl-4 text-muted-foreground leading-relaxed">
            {teach.where.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </div>
      </div>
      <dl className="grid gap-x-8 gap-y-2 text-sm md:grid-cols-2">
        <div>
          <dt className="font-medium">Before you choose</dt>
          <dd className="text-muted-foreground leading-relaxed">{teach.guess}</dd>
        </div>
        <div>
          <dt className="font-medium">Not sure?</dt>
          <dd className="text-muted-foreground leading-relaxed">{teach.unsure}</dd>
        </div>
      </dl>
    </section>
  );
}

const SET_BY: Record<string, string> = {
  researcher: "You chose it",
  standard: "The standard set it",
  agent_accepted: "You accepted the assistant's proposal",
  deviation: "You changed the standard's value",
};

/** "Why?" beside a field: the choice, who set it, what was not allowed and why. Works without any model. */
export function WhyButton({
  projectId,
  workspaceId,
  designId,
  field,
}: {
  projectId: string;
  workspaceId: string;
  designId: string;
  field: string;
}) {
  const [open, setOpen] = useState(false);
  const why = useWhyQuery(projectId, workspaceId, designId, open ? field : null);
  const data = why.data;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="sm" className="h-7 gap-1 px-2 text-muted-foreground">
          <CircleHelp data-icon="inline-start" />
          Why?
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-[min(26rem,calc(100vw-2rem))] text-sm" align="start">
        {why.isPending && <Spinner aria-label="Loading the reason" />}
        {data && (
          <div className="flex flex-col gap-3">
            {data.choice && (
              <div className="flex flex-col gap-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{words(String(data.choice.value ?? "—"))}</span>
                  <Badge variant="outline">{SET_BY[data.choice.set_by] ?? data.choice.set_by}</Badge>
                </div>
                <p className="text-muted-foreground">{data.choice.why}</p>
              </div>
            )}
            {[...new Set(data.standard ?? [])]
              .filter((text) => text !== data.choice?.why)
              .map((text) => (
                <p key={text} className="text-muted-foreground">
                  {text}
                </p>
              ))}
            {data.choice && data.choice.alternatives.length > 0 && (
              <div className="flex flex-col gap-1">
                <span className="font-medium">Not allowed here</span>
                {data.choice.alternatives.map((a) => (
                  <p key={a.value} className="text-muted-foreground">
                    <span className="text-foreground">{a.value}:</span> {a.why_not}
                  </p>
                ))}
              </div>
            )}
            <p className="border-t pt-2 text-muted-foreground">{data.teach.know}</p>
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}

/** What a step teaches, behind one button: the screen keeps the figure, the guide opens on demand. */
export function TeachButton({ teach }: { teach: StepTeaching | undefined }) {
  if (!teach) return null;
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="outline" size="sm">
          <CircleHelp data-icon="inline-start" />
          How to decide
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="flex w-[min(92vw,28rem)] flex-col gap-3 text-sm">
        <p className="leading-relaxed">{teach.know}</p>
        <div className="flex flex-col gap-1">
          <span className="font-medium text-xs">You enter</span>
          <ul className="flex list-disc flex-col gap-0.5 pl-4 text-muted-foreground">
            {teach.enter.map((x) => (
              <li key={x}>{x}</li>
            ))}
          </ul>
        </div>
        <div className="flex flex-col gap-1">
          <span className="font-medium text-xs">Where to find it</span>
          <ul className="flex list-disc flex-col gap-0.5 pl-4 text-muted-foreground">
            {teach.where.map((x) => (
              <li key={x}>{x}</li>
            ))}
          </ul>
        </div>
        <p className="rounded-lg bg-muted/60 px-3 py-2 text-muted-foreground text-xs">
          <span className="font-medium text-foreground">Not sure? </span>
          {teach.unsure}
        </p>
      </PopoverContent>
    </Popover>
  );
}
