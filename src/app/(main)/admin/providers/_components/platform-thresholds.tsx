"use client";

import { useDeferredValue, useId, useState } from "react";

import { cn } from "cn";
import { ChevronDown, Search } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";

import { type PlatformDrafts, PlatformHistory } from "./platform-config-card";
import { NumberRow, rowState } from "./platform-config-fields";
import { filterThresholds, groupThresholds, isThresholdKey, sharedHelp } from "./platform-config-model";

/** The data check thresholds: closed until asked for, so 150 rows cost nothing before. */
export function PlatformThresholds({ config }: { config: PlatformDrafts }) {
  const switchId = useId();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [changedOnly, setChangedOnly] = useState(false);
  const deferredQuery = useDeferredValue(query);

  const all = [...config.settingsByKey.values()];
  const help = sharedHelp(all);
  const shown = open
    ? filterThresholds(all, {
        query: deferredQuery,
        changedOnly,
        edited: new Set(config.dirtyKeys),
        ignoreHelp: help !== null,
      })
    : [];

  return (
    <Collapsible open={open} onOpenChange={setOpen} className="flex min-w-0 flex-col gap-3">
      <CollapsibleTrigger asChild>
        <Button type="button" variant="outline" size="sm" className="self-start">
          {open ? "Hide thresholds" : `Show ${all.length} thresholds`}
          <ChevronDown data-icon="inline-end" className={cn("transition-transform", open && "rotate-180")} />
        </Button>
      </CollapsibleTrigger>
      <CollapsibleContent className="flex min-w-0 flex-col gap-4">
        {help && <p className="text-muted-foreground text-xs leading-relaxed">{help}</p>}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <div className="relative w-full sm:w-72">
            <Search className="absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <Input
              type="search"
              aria-label="Search thresholds"
              placeholder="Search thresholds"
              className="h-8 pl-8 text-xs"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                // Enter in a search box must not save the form around it.
                if (event.key === "Enter") event.preventDefault();
              }}
            />
          </div>
          <div className="flex items-center gap-2">
            <Switch id={switchId} checked={changedOnly} onCheckedChange={setChangedOnly} />
            <Label htmlFor={switchId} className="text-xs">
              Changed from default
            </Label>
          </div>
          <span role="status" className="text-muted-foreground text-xs tabular-nums">
            {shown.length} of {all.length}
          </span>
        </div>

        {shown.length === 0 && (
          <p className="rounded-xl border border-dashed px-4 py-6 text-center text-muted-foreground text-sm">
            No threshold matches.
          </p>
        )}
        {groupThresholds(shown, all).map((group) => (
          <section key={group.name} aria-label={group.name} className="flex flex-col gap-1.5">
            <h3 className="px-1 font-medium text-muted-foreground text-sm">{group.name}</h3>
            <div className="divide-y overflow-hidden rounded-xl border bg-card">
              {group.items.map((setting) => (
                <NumberRow
                  key={setting.key}
                  {...rowState(config, setting)}
                  text={config.textDrafts[setting.key]}
                  value={config.effectiveValue(setting.key)}
                  showHelp={help === null}
                  showKey
                  setKeyValue={config.setKeyValue}
                  dropDraft={config.dropDraft}
                  setTextDrafts={config.setTextDrafts}
                />
              ))}
            </div>
          </section>
        ))}
        <PlatformHistory config={config} includes={isThresholdKey} />
      </CollapsibleContent>
    </Collapsible>
  );
}
