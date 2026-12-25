"use client";

import { useEffect, useMemo, useState } from "react";

import Link from "next/link";

import { cn } from "cn";
import {
  ArrowRight,
  CheckCircle2,
  Database,
  Eye,
  Flag,
  FlaskConical,
  GitMerge,
  History,
  Lightbulb,
  Play,
  RefreshCw,
  Search,
  SearchX,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import type { ProjectItem } from "@/lib/api/services/fetch-project";
import { projectRefOf } from "@/lib/projects/project-ref";
import { stageUrl } from "@/lib/projects/project-url";

import { timeAgo } from "../../../_components/dataset-format";
import { useCanWrite } from "../use-can-write";
import { InboxHandoffDialog } from "./inbox-handoff-dialog";
import { type InboxItem, type PausedRun, useProjectInbox } from "./use-project-inbox";

type Filter = "all" | "decisions" | "approvals" | "resolved";
type Scope = "mine" | "everyone";

const FILTERS: readonly { value: Filter; label: string }[] = [
  { value: "all", label: "All open" },
  { value: "decisions", label: "Run decisions" },
  { value: "approvals", label: "Approvals" },
  { value: "resolved", label: "Resolved" },
];

const isOpen = (item: InboxItem) => item.state === "open" || item.state === "pending";

export function pick(items: readonly InboxItem[], filter: Filter) {
  if (filter === "resolved") return items.filter((item) => !isOpen(item));
  const open = items.filter(isOpen);
  if (filter === "decisions") return open.filter((item) => item.kind === "decision");
  if (filter === "approvals") return open.filter((item) => item.kind !== "decision");
  return open;
}

function statusMeta(item: InboxItem): { label: string; className: string; dotClass?: string } {
  if (item.state === "open") {
    return {
      label: item.statusLabel ?? "Needs decision",
      className: "border-amber-500/35 bg-amber-500/10 text-amber-900 dark:border-amber-400/35 dark:text-amber-200",
      dotClass: "bg-amber-500",
    };
  }
  if (item.state === "pending") {
    return {
      label: item.statusLabel ?? "Pending review",
      className: "border-sky-500/30 bg-sky-500/10 text-sky-800 dark:border-sky-400/30 dark:text-sky-300",
      dotClass: "bg-sky-500",
    };
  }
  if (item.state === "approved") {
    return {
      label: item.statusLabel ?? "Approved",
      className:
        "border-emerald-600/25 bg-emerald-500/10 text-emerald-800 dark:border-emerald-400/30 dark:text-emerald-300",
    };
  }
  return {
    label: item.statusLabel ?? "Rejected",
    className: "border-rose-500/30 bg-rose-500/10 text-rose-800 dark:border-rose-400/30 dark:text-rose-300",
  };
}

function StageIcon({ item }: { item: InboxItem }) {
  const kind = item.workspaceKind;
  if (item.kind === "design")
    return <FlaskConical className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />;
  if (kind === "question") return <Lightbulb className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />;
  if (kind === "data") return <Database className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />;
  if (kind === "design") return <FlaskConical className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />;
  if (kind === "execution") return <Play className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />;
  return <ShieldCheck className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />;
}

/** Open runs that stopped without a question: nothing moves until someone continues them. */
function PausedRuns({ runs }: { runs: readonly PausedRun[] }) {
  return (
    <section aria-labelledby="paused-runs-heading" className="overflow-hidden rounded-xl border bg-card">
      <div className="flex flex-col gap-0.5 border-b bg-muted/20 px-4 py-3">
        <h2 id="paused-runs-heading" className="font-medium text-sm">
          Paused runs <span className="text-muted-foreground tabular-nums">({runs.length})</span>
        </h2>
        <p className="text-muted-foreground text-xs">These runs stopped without a question. Open one to continue it.</p>
      </div>
      <ul className="divide-y">
        {runs.map((run) => (
          <li key={run.id} className="flex items-center justify-between gap-3 px-4 py-3">
            <div className="flex min-w-0 flex-col gap-0.5">
              <span className="line-clamp-2 text-sm">{run.title}</span>
              <span className="text-muted-foreground text-xs">
                {run.stage} {run.tag}
                {run.startedAt && ` · started ${timeAgo(run.startedAt)}`}
              </span>
            </div>
            <Button asChild size="sm" variant="outline" className="shrink-0">
              <Link href={run.href} aria-label={`Open ${run.stage} ${run.tag}`}>
                Open run
                <ArrowRight data-icon="inline-end" aria-hidden="true" />
              </Link>
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function NeedsYouView({
  projectId,
  items: allItems,
  loading,
  canWrite,
  isError = false,
  isFetching = false,
  activeRunsCount = 0,
  pausedRuns: allPausedRuns = [],
  onRefresh,
}: {
  projectId: string;
  items: readonly InboxItem[];
  loading: boolean;
  canWrite: boolean;
  isError?: boolean;
  isFetching?: boolean;
  activeRunsCount?: number;
  pausedRuns?: readonly PausedRun[];
  onRefresh?: () => void;
}) {
  const [filter, setFilter] = useState<Filter>("all");
  const [search, setSearch] = useState("");
  const [scope, setScope] = useState<Scope>("mine");
  const items = useMemo(() => (scope === "mine" ? allItems.filter((item) => item.mine) : allItems), [allItems, scope]);
  const pausedRuns = scope === "mine" ? allPausedRuns.filter((run) => run.mine) : allPausedRuns;
  const [reviewItem, setReviewItem] = useState<InboxItem | null>(null);

  useEffect(() => {
    if (isError) toast.error("Could not load all pending decisions. Please try again.", { id: "project-inbox-error" });
  }, [isError]);

  const counts = useMemo(
    () => ({
      all: pick(items, "all").length,
      decisions: pick(items, "decisions").length,
      approvals: pick(items, "approvals").length,
      resolved: pick(items, "resolved").length,
    }),
    [items],
  );

  const term = search.trim();
  const shown = useMemo(() => {
    const base = pick(items, filter);
    const needle = term.toLowerCase();
    if (!needle) return base;
    return base.filter((item) =>
      [item.title, item.detail, item.workspaceName, item.targetWorkspaceName, item.runTag, item.statusLabel]
        .filter(Boolean)
        .some((field) => String(field).toLowerCase().includes(needle)),
    );
  }, [filter, items, term]);

  const dataHref = stageUrl(projectRefOf(projectId), "data");
  const questionHref = stageUrl(projectRefOf(projectId), "question");
  const columns = 6;

  let waitingCaption = counts.all > 0 ? "Action required to continue" : "No answers or approvals waiting";
  if (loading) waitingCaption = "Checking your runs…";
  const summaryCards: Array<{
    key: Filter;
    label: string;
    value: number;
    caption: string;
    icon: typeof Flag;
    accent: "amber" | "sky" | "teal" | "muted";
  }> = [
    {
      key: "all",
      label: scope === "mine" ? "Waiting on you" : "Waiting on the team",
      value: counts.all,
      caption: waitingCaption,
      icon: counts.all > 0 || loading ? Flag : CheckCircle2,
      accent: loading ? "muted" : counts.all > 0 ? "amber" : "teal",
    },
    {
      key: "decisions",
      label: "Run decisions",
      value: counts.decisions,
      caption:
        activeRunsCount > 0
          ? `${activeRunsCount} active ${activeRunsCount === 1 ? "run" : "runs"} monitored`
          : "Runs waiting for an answer",
      icon: Flag,
      accent: counts.decisions > 0 ? "amber" : "muted",
    },
    {
      key: "approvals",
      label: "Approvals",
      value: counts.approvals,
      caption: "Handoffs and designs to review",
      icon: GitMerge,
      accent: counts.approvals > 0 ? "sky" : "muted",
    },
    {
      key: "resolved",
      label: "Resolved",
      value: counts.resolved,
      caption: "Handoffs and designs decided",
      icon: History,
      accent: "muted",
    },
  ];

  return (
    <div className="flex w-full min-w-0 flex-col gap-6">
      {/* Full-width Header matching Datasets / project pages */}
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <h1 className="font-heading text-3xl tracking-tight">Needs you</h1>
            {!canWrite && (
              <Badge variant="outline" className="gap-1">
                <Eye data-icon="inline-start" />
                Read-only
              </Badge>
            )}
            {!loading &&
              (counts.all > 0 ? (
                <Badge
                  variant="outline"
                  className="h-5 gap-1.5 border-amber-500/35 bg-amber-500/10 px-2 font-medium text-[11px] text-amber-900 dark:border-amber-400/35 dark:text-amber-200"
                >
                  <span className="size-1.5 animate-pulse rounded-full bg-amber-500" aria-hidden />
                  <span className="tabular-nums">{counts.all}</span> waiting
                </Badge>
              ) : pausedRuns.length > 0 ? null : (
                <Badge
                  variant="outline"
                  className="h-5 gap-1 border-emerald-600/25 bg-emerald-500/10 px-2 font-medium text-[11px] text-emerald-800 dark:border-emerald-400/30 dark:text-emerald-300"
                >
                  <CheckCircle2 className="size-3" aria-hidden />
                  All caught up
                </Badge>
              ))}
          </div>
          <p className="max-w-3xl text-muted-foreground text-sm">
            Decisions of your runs, handoffs and designs to approve, and resolved reviews across this project.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <ToggleGroup
            type="single"
            variant="outline"
            size="sm"
            spacing={0}
            value={scope}
            onValueChange={(value) => value && setScope(value as Scope)}
            aria-label="Whose items to show"
          >
            <ToggleGroupItem value="mine">Mine</ToggleGroupItem>
            <ToggleGroupItem value="everyone">Everyone</ToggleGroupItem>
          </ToggleGroup>
          {onRefresh && (
            <Button type="button" variant="outline" size="sm" disabled={isFetching} onClick={onRefresh}>
              <RefreshCw data-icon="inline-start" className={cn(isFetching && "animate-spin")} aria-hidden="true" />
              Refresh
            </Button>
          )}
        </div>
      </header>

      {/* Full-width 4-Card Summary Strip */}
      <section aria-label="Inbox summary" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {summaryCards.map((card) => {
          const Icon = card.icon;
          const active = filter === card.key;
          return (
            <button
              key={card.key}
              type="button"
              onClick={() => setFilter(card.key)}
              aria-pressed={active}
              className={cn(
                "group flex min-w-0 cursor-pointer flex-col gap-2 rounded-xl border bg-card p-4 text-left transition-all hover:border-foreground/25 focus-visible:outline-2 focus-visible:outline-ring",
                active
                  ? "border-foreground/40 ring-1 ring-foreground/15"
                  : card.accent === "amber"
                    ? "border-amber-500/35"
                    : "border-border/80",
              )}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="truncate font-medium text-muted-foreground text-xs">{card.label}</span>
                <span
                  className={cn(
                    "grid size-7 shrink-0 place-items-center rounded-lg border",
                    card.accent === "amber" && "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300",
                    card.accent === "sky" && "border-sky-500/30 bg-sky-500/10 text-sky-700 dark:text-sky-300",
                    card.accent === "teal" &&
                      "border-emerald-600/25 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
                    card.accent === "muted" && "border-border/70 bg-muted/45 text-muted-foreground",
                  )}
                >
                  <Icon className="size-3.5" aria-hidden />
                </span>
              </div>
              <div className="flex items-baseline gap-2">
                {loading ? (
                  <Skeleton className="h-7 w-10 rounded" />
                ) : (
                  <span className="font-heading font-semibold text-2xl text-foreground tabular-nums leading-none">
                    {card.value}
                  </span>
                )}
              </div>
              <span className="truncate text-[11px] text-muted-foreground">{card.caption}</span>
            </button>
          );
        })}
      </section>

      {!loading && pausedRuns.length > 0 && <PausedRuns runs={pausedRuns} />}

      {/* Full-width Queue Table Card */}
      <section
        aria-label="Decisions and approvals"
        className="flex min-w-0 flex-col overflow-hidden rounded-xl border bg-card"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b bg-muted/20 px-4 py-3">
          <div role="tablist" aria-label="Filter items" className="flex flex-wrap items-center gap-1.5">
            {FILTERS.map((entry) => {
              const active = filter === entry.value;
              const count = counts[entry.value];
              return (
                <button
                  key={entry.value}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setFilter(entry.value)}
                  className={cn(
                    "inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1 font-medium text-xs whitespace-nowrap transition-colors",
                    active
                      ? "border-foreground bg-foreground text-background"
                      : "border-border/80 bg-background text-muted-foreground hover:bg-muted/60 hover:text-foreground",
                  )}
                >
                  <span>{entry.label}</span>
                  <span
                    className={cn(
                      "rounded-full px-1.5 py-px font-mono text-[10px] tabular-nums",
                      active ? "bg-background/20 text-background" : "bg-muted text-muted-foreground",
                    )}
                  >
                    {count}
                  </span>
                </button>
              );
            })}
          </div>

          <InputGroup className="w-full sm:w-72">
            <InputGroupAddon align="inline-start">
              <Search aria-hidden="true" />
            </InputGroupAddon>
            <InputGroupInput
              type="search"
              value={search}
              placeholder="Search runs, handoffs or designs…"
              aria-label="Search runs, handoffs or designs"
              onChange={(event) => setSearch(event.target.value)}
            />
          </InputGroup>
        </div>

        <Table className="[&_td]:px-4 [&_th]:px-4">
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead>Item</TableHead>
              <TableHead className="hidden xl:table-cell">Workspace</TableHead>
              <TableHead className="hidden w-24 sm:table-cell">Run</TableHead>
              <TableHead className="w-36">Status</TableHead>
              <TableHead className="hidden w-32 lg:table-cell">Updated</TableHead>
              <TableHead className="w-28 text-right">
                <span className="sr-only">Action</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {loading &&
              [0, 1, 2].map((idx) => (
                <TableRow key={idx} className="hover:bg-transparent">
                  <TableCell colSpan={columns}>
                    <Skeleton className="h-8 w-full" />
                  </TableCell>
                </TableRow>
              ))}

            {!loading && shown.length === 0 && (
              <TableRow className="hover:bg-transparent">
                <TableCell colSpan={columns} className="whitespace-normal py-14">
                  <div className="flex flex-col items-center justify-center text-center">
                    <span
                      className={cn(
                        "mb-3 grid size-11 place-items-center rounded-full border",
                        term || filter === "resolved"
                          ? "border-border bg-muted/50 text-muted-foreground"
                          : "border-emerald-600/25 bg-emerald-500/10 text-emerald-700 dark:border-emerald-400/30 dark:text-emerald-300",
                      )}
                    >
                      {term ? (
                        <SearchX className="size-5" aria-hidden="true" />
                      ) : filter === "resolved" ? (
                        <History className="size-5" aria-hidden="true" />
                      ) : (
                        <CheckCircle2 className="size-5" aria-hidden="true" />
                      )}
                    </span>

                    <h2 className="font-semibold text-base text-foreground">
                      {term
                        ? "No matching items"
                        : filter === "resolved"
                          ? "No resolved reviews yet"
                          : filter === "decisions"
                            ? "No run decisions waiting"
                            : filter === "approvals"
                              ? "No approvals waiting"
                              : pausedRuns.length > 0
                                ? "No decisions or approvals waiting"
                                : "You are all caught up"}
                    </h2>
                    <p className="mt-1 max-w-md text-muted-foreground text-xs leading-relaxed">
                      {term
                        ? `No items match “${term}”. Try another keyword or clear your search.`
                        : filter === "resolved"
                          ? "Decided handoffs and locked designs appear here. Answered run decisions remain in each run's timeline."
                          : activeRunsCount > 0
                            ? `${activeRunsCount} active ${activeRunsCount === 1 ? "run is" : "runs are"} working and will ask here when they need you.`
                            : "Nothing across this project is waiting for your decision or approval right now."}
                    </p>

                    <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
                      {term ? (
                        <Button type="button" size="sm" variant="outline" onClick={() => setSearch("")}>
                          Clear search
                        </Button>
                      ) : (
                        <>
                          {filter !== "resolved" && counts.resolved > 0 && (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              className="gap-1.5"
                              onClick={() => setFilter("resolved")}
                            >
                              <History className="size-3.5" aria-hidden />
                              View resolved ({counts.resolved})
                            </Button>
                          )}
                          <Button asChild size="sm" variant="outline" className="gap-1.5">
                            <Link href={dataHref}>
                              <Database className="size-3.5" aria-hidden />
                              Data workspaces
                            </Link>
                          </Button>
                          <Button asChild size="sm" variant="outline" className="gap-1.5">
                            <Link href={questionHref}>
                              <Lightbulb className="size-3.5" aria-hidden />
                              Hypothesis workspaces
                            </Link>
                          </Button>
                        </>
                      )}
                    </div>
                  </div>
                </TableCell>
              </TableRow>
            )}

            {!loading &&
              shown.map((item) => {
                const status = statusMeta(item);
                const open = isOpen(item);
                const ItemIcon =
                  item.state === "approved"
                    ? CheckCircle2
                    : item.state === "rejected"
                      ? XCircle
                      : item.kind === "decision"
                        ? Flag
                        : item.kind === "design"
                          ? FlaskConical
                          : GitMerge;
                const iconTone =
                  item.state === "open"
                    ? "text-amber-600 dark:text-amber-400"
                    : item.state === "pending"
                      ? "text-sky-600 dark:text-sky-400"
                      : item.state === "approved"
                        ? "text-emerald-600 dark:text-emerald-400"
                        : "text-rose-600 dark:text-rose-400";

                return (
                  <TableRow key={item.id}>
                    <TableCell className="whitespace-normal py-3 sm:min-w-56">
                      <div className="flex items-center gap-3">
                        <ItemIcon className={cn("size-4 shrink-0", iconTone)} aria-hidden="true" />
                        <div className="min-w-0">
                          {item.kind === "approval" ? (
                            <button
                              type="button"
                              onClick={() => setReviewItem(item)}
                              className="cursor-pointer text-left font-medium text-foreground text-sm hover:underline focus-visible:outline-2 focus-visible:outline-ring"
                            >
                              {item.title}
                            </button>
                          ) : (
                            <Link
                              href={item.href}
                              className="font-medium text-foreground text-sm hover:underline focus-visible:outline-2 focus-visible:outline-ring"
                            >
                              {item.title}
                            </Link>
                          )}
                          <p className="text-muted-foreground text-xs">
                            {item.detail}
                            {item.version != null ? ` · v${item.version}` : ""}
                            {item.itemsCount != null && item.itemsCount > 0
                              ? ` · ${item.itemsCount} ${item.itemsCount === 1 ? "artifact" : "artifacts"}`
                              : ""}
                          </p>
                        </div>
                      </div>
                    </TableCell>

                    <TableCell className="hidden xl:table-cell">
                      <div className="flex items-center gap-2 text-sm">
                        <StageIcon item={item} />
                        <span className="truncate">{item.workspaceName}</span>
                        {item.targetWorkspaceName && (
                          <>
                            <ArrowRight className="size-3 shrink-0 text-muted-foreground" aria-hidden="true" />
                            <span className="truncate text-muted-foreground">{item.targetWorkspaceName}</span>
                          </>
                        )}
                      </div>
                    </TableCell>

                    <TableCell className="hidden font-mono text-muted-foreground text-xs tabular-nums sm:table-cell">
                      {item.runTag || "—"}
                    </TableCell>

                    <TableCell>
                      <Badge
                        variant="outline"
                        className={cn("h-5 gap-1.5 px-2 font-medium text-[11px] whitespace-nowrap", status.className)}
                      >
                        {status.dotClass && (
                          <span className={cn("size-1.5 animate-pulse rounded-full", status.dotClass)} aria-hidden />
                        )}
                        {status.label}
                      </Badge>
                    </TableCell>

                    <TableCell className="hidden text-muted-foreground text-xs tabular-nums lg:table-cell">
                      {item.updatedAt ? timeAgo(item.updatedAt) : "—"}
                    </TableCell>

                    <TableCell className="text-right">
                      {item.kind === "approval" ? (
                        open ? (
                          <Button
                            type="button"
                            size="sm"
                            variant={canWrite ? "default" : "outline"}
                            className="h-7 text-xs"
                            onClick={() => setReviewItem(item)}
                          >
                            Review
                          </Button>
                        ) : (
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            className="h-7 text-muted-foreground text-xs"
                            onClick={() => setReviewItem(item)}
                          >
                            View
                          </Button>
                        )
                      ) : open ? (
                        <Button asChild size="sm" variant={canWrite ? "default" : "outline"} className="h-7 text-xs">
                          <Link href={item.href}>Open</Link>
                        </Button>
                      ) : (
                        <Button asChild size="sm" variant="ghost" className="h-7 text-muted-foreground text-xs">
                          <Link href={item.href}>View</Link>
                        </Button>
                      )}
                    </TableCell>
                  </TableRow>
                );
              })}
          </TableBody>
        </Table>
      </section>

      {reviewItem && (
        <InboxHandoffDialog
          projectId={projectId}
          item={reviewItem}
          canWrite={canWrite}
          onClose={() => setReviewItem(null)}
        />
      )}
    </div>
  );
}

export function NeedsYouPage({ project }: { project: ProjectItem }) {
  const canWrite = useCanWrite(project);
  const { items, activeRunsCount, pausedRuns, isPending, isFetching, isError, refetch } = useProjectInbox(project.id);
  return (
    <NeedsYouView
      projectId={project.id}
      items={items}
      loading={isPending}
      canWrite={canWrite}
      isError={isError}
      isFetching={isFetching}
      activeRunsCount={activeRunsCount}
      pausedRuns={pausedRuns}
      onRefresh={() => void refetch()}
    />
  );
}
