"use client";

import { useEffect, useRef } from "react";

import { Grid2X2, List, Search, SlidersHorizontal, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Kbd } from "@/components/ui/kbd";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";

import type { ProjectFilters } from "./project-filters";

export type ProjectsViewMode = "grid" | "list";

interface FilterOption {
  readonly label: string;
  readonly value: string;
}

const SHOW: FilterOption[] = [
  { label: "All projects", value: "all" },
  { label: "Waiting for you", value: "waiting" },
  { label: "Shared with me", value: "shared" },
  { label: "Archived", value: "archived" },
];

const STAGES: FilterOption[] = [
  { label: "Any stage", value: "all" },
  { label: "Not started", value: "none" },
  { label: "Data", value: "data" },
  { label: "Hypothesis", value: "question" },
  { label: "Design", value: "design" },
  { label: "Execution", value: "execution" },
];

const SORTS: FilterOption[] = [
  { label: "Waiting for you first", value: "waiting" },
  { label: "Last activity", value: "activity" },
  { label: "Name", value: "name" },
];

function FilterSelect({
  id,
  label,
  value,
  options,
  onChange,
}: {
  readonly id: string;
  readonly label: string;
  readonly value: string;
  readonly options: readonly FilterOption[];
  readonly onChange: (value: string) => void;
}) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-muted-foreground text-xs">
        {label}
      </label>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger id={id} className="h-8 w-full text-xs">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {options.map((option) => (
            <SelectItem key={option.value} value={option.value} className="text-xs">
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

/** Search, filters and the choice between folders and a list. */
export function ProjectsToolbar({
  search,
  onSearchChange,
  filters,
  onFiltersChange,
  tags,
  filtered,
  onReset,
  activeView,
  onActiveViewChange,
}: {
  readonly search: string;
  readonly onSearchChange: (search: string) => void;
  readonly filters: ProjectFilters;
  readonly onFiltersChange: (filters: ProjectFilters) => void;
  readonly tags: readonly string[];
  /** Something in the popover is not as it was at first. */
  readonly filtered: boolean;
  readonly onReset: () => void;
  readonly activeView: ProjectsViewMode;
  readonly onActiveViewChange: (view: ProjectsViewMode) => void;
}) {
  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key !== "/" || event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      event.preventDefault();
      searchInputRef.current?.focus();
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  const pick = (key: keyof ProjectFilters) => (value: string) => onFiltersChange({ ...filters, [key]: value });

  return (
    <div className="flex min-w-0 items-center gap-2">
      <div className="relative min-w-0 flex-1 sm:w-60 sm:flex-none">
        <Search
          className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
          aria-hidden="true"
        />
        <Input
          ref={searchInputRef}
          type="search"
          value={search}
          onChange={(event) => onSearchChange(event.target.value)}
          placeholder="Search projects"
          aria-label="Search projects"
          className="h-9 bg-card pr-10 pl-9 text-sm"
        />
        {search ? (
          <button
            type="button"
            onClick={() => onSearchChange("")}
            aria-label="Clear search"
            className="absolute top-1/2 right-2.5 inline-flex size-5 -translate-y-1/2 cursor-pointer items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <X className="size-3.5" aria-hidden="true" />
          </button>
        ) : (
          <Kbd className="absolute top-1/2 right-2 -translate-y-1/2 max-sm:hidden">/</Kbd>
        )}
      </div>
      <Popover>
        <PopoverTrigger asChild>
          <Button
            type="button"
            variant="outline"
            size="icon"
            aria-label="Filter and sort projects"
            className="relative size-9 bg-card"
          >
            <SlidersHorizontal className="size-4" aria-hidden="true" />
            {filtered && (
              <span aria-hidden="true" className="absolute top-1.5 right-1.5 size-1.5 rounded-full bg-amber-500" />
            )}
          </Button>
        </PopoverTrigger>
        <PopoverContent align="end" className="w-64 space-y-3 p-3.5">
          <div className="flex items-center justify-between">
            <span className="font-medium text-foreground text-xs">Filter &amp; sort</span>
            {filtered && (
              <button
                type="button"
                onClick={onReset}
                className="cursor-pointer text-muted-foreground text-xs hover:text-foreground hover:underline"
              >
                Reset
              </button>
            )}
          </div>
          <FilterSelect
            id="projects-filter-show"
            label="Show"
            value={filters.show}
            options={SHOW}
            onChange={pick("show")}
          />
          <FilterSelect
            id="projects-filter-stage"
            label="Stage"
            value={filters.stage}
            options={STAGES}
            onChange={pick("stage")}
          />
          {tags.length > 0 && (
            <FilterSelect
              id="projects-filter-tag"
              label="Tag"
              value={filters.tag}
              options={[{ label: "All tags", value: "all" }, ...tags.map((tag) => ({ label: tag, value: tag }))]}
              onChange={pick("tag")}
            />
          )}
          <FilterSelect
            id="projects-filter-sort"
            label="Sort by"
            value={filters.sort}
            options={SORTS}
            onChange={pick("sort")}
          />
        </PopoverContent>
      </Popover>
      <ToggleGroup
        type="single"
        variant="outline"
        size="sm"
        spacing={0}
        value={activeView}
        onValueChange={(value) => {
          if (value === "grid" || value === "list") onActiveViewChange(value);
        }}
        aria-label="Project view"
        className="h-9 bg-card"
      >
        <ToggleGroupItem value="grid" aria-label="Grid view" className="h-9 w-9 px-0">
          <Grid2X2 className="size-4" aria-hidden="true" />
        </ToggleGroupItem>
        <ToggleGroupItem value="list" aria-label="List view" className="h-9 w-9 px-0">
          <List className="size-4" aria-hidden="true" />
        </ToggleGroupItem>
      </ToggleGroup>
    </div>
  );
}
