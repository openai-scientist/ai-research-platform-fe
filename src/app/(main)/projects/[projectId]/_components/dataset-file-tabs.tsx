"use client";

import { type ReactNode, useLayoutEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { TabsList, TabsTrigger } from "@/components/ui/tabs";

import { fitTabs } from "./fit-tabs";

/** Room kept for the "+n" button and the gap before it. */
const MORE_WIDTH = 52;
/** The list's own padding, on both sides. */
const LIST_PADDING = 6;

export interface FileTab {
  value: string;
  name: string;
  /** The full name, when `name` leaves something out. */
  title?: string;
  icon: ReactNode;
  /** A word on what it is among the others, such as "Main". */
  note?: string;
}

function TabLabel({ tab }: { tab: FileTab }) {
  return (
    <>
      {tab.icon}
      <span className="min-w-0 max-w-56 truncate" title={tab.title}>
        {tab.name}
      </span>
      {tab.note && <span className="shrink-0 font-normal text-[11px] text-muted-foreground">{tab.note}</span>}
    </>
  );
}

/** The tabs of a dataset's tables and files on one line; those that do not fit open from "+n". */
export function DatasetFileTabs({
  tabs,
  active,
  onSelect,
}: {
  tabs: readonly FileTab[];
  active: string;
  onSelect: (value: string) => void;
}) {
  const row = useRef<HTMLDivElement>(null);
  const ruler = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<{ available: number; widths: number[] } | null>(null);
  const [open, setOpen] = useState(false);

  useLayoutEffect(() => {
    const [rowElement, rulerElement] = [row.current, ruler.current];
    if (!rowElement || !rulerElement) return;
    const measure = () =>
      setSize({
        available: rowElement.clientWidth - LIST_PADDING,
        widths: Array.from(rulerElement.children, (item) => Math.ceil(item.getBoundingClientRect().width)),
      });
    measure();
    // The ruler changes with the names and with the font once it has loaded.
    const observer = new ResizeObserver(measure);
    observer.observe(rowElement);
    observer.observe(rulerElement);
    return () => observer.disconnect();
  }, []);

  const activeIndex = tabs.findIndex((tab) => tab.value === active);
  const measured = size?.widths.length === tabs.length ? size : null;
  const shown = new Set(
    measured ? fitTabs(measured.widths, measured.available, MORE_WIDTH, activeIndex) : tabs.map((_, index) => index),
  );
  const rest = tabs.filter((_, index) => !shown.has(index));

  return (
    <div ref={row} className="relative flex min-w-0 items-center gap-1.5 overflow-hidden">
      {/* Every tab at its natural width, never seen: what the row is fitted against. */}
      <div className="invisible absolute top-0 left-0 h-0 w-max overflow-hidden" aria-hidden="true">
        <div ref={ruler} className="flex w-max">
          {tabs.map((tab) => (
            <span
              key={tab.value}
              className="inline-flex items-center gap-1.5 whitespace-nowrap border px-2.5 font-medium text-sm"
            >
              <TabLabel tab={tab} />
            </span>
          ))}
        </div>
      </div>
      <TabsList
        className={rest.length > 0 ? "w-auto min-w-0 flex-1" : "min-w-0 max-w-full"}
        aria-label="Tables and files in this dataset"
      >
        {tabs.map(
          (tab, index) =>
            shown.has(index) && (
              <TabsTrigger key={tab.value} value={tab.value} className="min-w-0 flex-auto px-2.5">
                <TabLabel tab={tab} />
              </TabsTrigger>
            ),
        )}
      </TabsList>
      {rest.length > 0 && (
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger asChild>
            <Button
              type="button"
              variant="secondary"
              className="shrink-0 px-2.5 tabular-nums"
              aria-label={`Show ${rest.length} more ${rest.length === 1 ? "file" : "files"}`}
            >
              +{rest.length}
            </Button>
          </PopoverTrigger>
          <PopoverContent
            align="end"
            className="max-h-80 w-80 max-w-[calc(100vw-2rem)] gap-0.5 overflow-y-auto p-1"
            aria-label="More files"
          >
            {rest.map((tab) => (
              <Button
                key={tab.value}
                type="button"
                variant="ghost"
                className="w-full shrink-0 justify-start gap-2 px-2 font-normal"
                onClick={() => {
                  onSelect(tab.value);
                  setOpen(false);
                }}
              >
                {tab.icon}
                <span className="min-w-0 flex-1 truncate text-left" title={tab.title}>
                  {tab.name}
                </span>
                {tab.note && <span className="shrink-0 text-muted-foreground text-xs">{tab.note}</span>}
              </Button>
            ))}
          </PopoverContent>
        </Popover>
      )}
    </div>
  );
}
