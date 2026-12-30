"use client";

import type { ReactNode } from "react";

import { cn } from "cn";
import { Search, Sparkles } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";

// The classes below follow the Data and Hypothesis stage hub (workspaces/_components/stage-hub.tsx).
export const HUB_LIST =
  "flex flex-col divide-y divide-border/70 overflow-hidden rounded-xl border border-border/80 bg-card";
export const HUB_COLUMNS =
  "hidden bg-muted/25 px-4 py-2 font-mono text-[10.5px] text-muted-foreground uppercase tracking-wider lg:grid lg:gap-4";

export interface Tone {
  label: string;
  badge: string;
  dot: string;
  pulse?: boolean;
}

export const TONES = {
  muted: { badge: "border-border bg-muted/60 text-muted-foreground", dot: "bg-muted-foreground/60" },
  sky: {
    badge: "border-sky-500/30 bg-sky-500/10 text-sky-800 dark:border-sky-400/30 dark:text-sky-300",
    dot: "bg-sky-500",
  },
  amber: {
    badge: "border-amber-500/40 bg-amber-500/12 text-amber-900 dark:border-amber-400/40 dark:text-amber-200",
    dot: "bg-amber-500",
  },
  emerald: {
    badge: "border-emerald-600/30 bg-emerald-500/10 text-emerald-800 dark:border-emerald-400/30 dark:text-emerald-300",
    dot: "bg-emerald-500",
  },
  rose: {
    badge: "border-rose-500/35 bg-rose-500/10 text-rose-800 dark:border-rose-400/35 dark:text-rose-300",
    dot: "bg-rose-500",
  },
} as const;

export function StatusBadge({ tone, className }: { tone: Tone; className?: string }) {
  return (
    <Badge variant="outline" className={cn("h-5 shrink-0 gap-1.5 px-1.5 text-[10px]", tone.badge, className)}>
      <span className="relative flex size-1.5" aria-hidden>
        {tone.pulse && (
          <span className={cn("absolute inline-flex size-full animate-ping rounded-full opacity-75", tone.dot)} />
        )}
        <span className={cn("relative inline-flex size-1.5 rounded-full", tone.dot)} />
      </span>
      {tone.label}
    </Badge>
  );
}

export function dateLabel(value: string | null | undefined): string {
  const date = value ? new Date(value) : null;
  return !date || Number.isNaN(date.getTime())
    ? "Date unavailable"
    : date.toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" });
}

/** The status filter and search box on the right of the tab row. */
export function HubToolbar<T extends string>({
  noun,
  filters,
  filter,
  onFilter,
  search,
  onSearch,
  placeholder,
  children,
}: {
  /** What is filtered, for the accessible names: "designs", "runs". */
  noun: string;
  filters: readonly { value: T; label: string; count: number }[];
  filter: T;
  onFilter: (value: T) => void;
  search: string;
  onSearch: (value: string) => void;
  placeholder: string;
  children?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <ToggleGroup
        type="single"
        value={filter}
        onValueChange={(value) => value && onFilter(value as T)}
        aria-label={`Filter ${noun}`}
        className="flex-wrap"
        variant="outline"
        size="sm"
      >
        {filters.map((item) => (
          <ToggleGroupItem key={item.value} value={item.value} className="h-7 whitespace-nowrap px-2 text-xs">
            {item.label} ({item.count})
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
      <div className="relative w-full sm:w-52">
        <Search aria-hidden className="pointer-events-none absolute top-2 left-2.5 size-3.5 text-muted-foreground" />
        <Input
          aria-label={`Search ${noun}`}
          placeholder={placeholder}
          value={search}
          onChange={(event) => onSearch(event.target.value)}
          className="h-7.5 pl-8 text-xs"
        />
      </div>
      {children}
    </div>
  );
}

export function HubEmpty({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children?: ReactNode;
}) {
  return (
    <Empty className="border bg-card py-10">
      <EmptyHeader>
        <Sparkles className="size-7 text-muted-foreground" aria-hidden />
        <EmptyTitle>{title}</EmptyTitle>
        <EmptyDescription>{description}</EmptyDescription>
      </EmptyHeader>
      {children}
    </Empty>
  );
}

export function HubListSkeleton({ label }: { label: string }) {
  return (
    <div className={HUB_LIST} role="status" aria-label={label}>
      {Array.from({ length: 4 }, (_, i) => (
        <div key={i} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5">
          <div className="flex min-w-0 flex-col gap-1.5">
            <Skeleton className="h-3.5 w-44" />
            <Skeleton className="h-2.5 w-24" />
          </div>
          <Skeleton className="h-5 w-16 rounded-full" />
          <Skeleton className="h-6.5 w-24 rounded-md" />
        </div>
      ))}
    </div>
  );
}
