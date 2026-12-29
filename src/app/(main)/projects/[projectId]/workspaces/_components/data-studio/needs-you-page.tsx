"use client";

import { useEffect, useMemo, useState } from "react";

import Link from "next/link";

import { cn } from "cn";
import {
  ArrowRight,
  CheckCircle2,
  CircleDollarSign,
  Database,
  Eye,
  Flag,
  FlaskConical,
  GitMerge,
  History,
  Lightbulb,
  List,
  Play,
  RefreshCw,
  Search,
  SearchX,
  ShieldCheck,
  SquareKanban,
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
import { RunStarter } from "../../../_components/run-starter";
import { BOARD_DOT, StageBoardSkeleton } from "../../../_components/stage-board";
import { TokenRequestDialog } from "../../../_components/token-request-dialog";
import { useCanWrite } from "../use-can-write";
import { InboxBoard, SORT_TONE } from "./inbox-board";
import { InboxHandoffDialog } from "./inbox-handoff-dialog";
import { type InboxSort, isOpenItem, sortOf } from "./inbox-stages";
import { type InboxItem, useProjectInbox } from "./use-project-inbox";

type Filter = "all" | "decisions" | "approvals" | "resolved";
type Scope = "mine" | "everyone";
type View = "board" | "list";

const VIEW_KEY = "needs-you-view";

const FILTERS: readonly { value: Filter; label: string; sort?: InboxSort }[] = [
  { value: "all", label: "All open" },
  { value: "decisions", label: "Runs", sort: "run" },
  { value: "approvals", label: "Approvals", sort: "approval" },
  { value: "resolved", label: "Resolved", sort: "resolved" },
];

export function pick(items: readonly InboxItem[], filter: Filter) {
  const sort = FILTERS.find(({ value }) => value === filter)?.sort;
  return items.filter((item) => (sort ? sortOf(item) === sort : isOpenItem(item)));
}

function statusMeta(item: InboxItem): { label: string; className: string; dotClass?: string } {
  if (item.state === "open") {
    return {
      label: item.statusLabel ?? "Waiting",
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

function StatusBadge({ status, className }: { status: ReturnType<typeof statusMeta>; className?: string }) {
  return (
    <Badge
      variant="outline"
      className={cn("h-5 gap-1.5 whitespace-nowrap px-2 font-medium text-[11px]", status.className, className)}
    >
      {status.dotClass && (
        <span className={cn("size-1.5 animate-pulse rounded-full", status.dotClass)} aria-hidden="true" />
      )}
      {status.label}
    </Badge>
  );
}

function StageIcon({ item }: { item: InboxItem }) {
  const kind = item.workspaceKind;
  if (item.kind === "tokens")
    return <CircleDollarSign className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />;
  if (item.kind === "design")
    return <FlaskConical className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />;
  if (kind === "question") return <Lightbulb className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />;
  if (kind === "data") return <Database className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />;
  if (kind === "design") return <FlaskConical className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />;
  if (kind === "execution") return <Play className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />;
  return <ShieldCheck className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />;
}

export function NeedsYouView({
  projectId,
  items: allItems,
  loading,
  canWrite,
  isError = false,
  isFetching = false,
  activeRunsCount = 0,
  onRefresh,
}: {
  projectId: string;
  items: readonly InboxItem[];
  loading: boolean;
  canWrite: boolean;
  isError?: boolean;
  isFetching?: boolean;
  activeRunsCount?: number;
  onRefresh?: () => void;
}) {
  const [filter, setFilter] = useState<Filter>("all");
  const [search, setSearch] = useState("");
  const [scope, setScope] = useState<Scope>("mine");
  const items = useMemo(() => (scope === "mine" ? allItems.filter((item) => item.mine) : allItems), [allItems, scope]);
  const [reviewItem, setReviewItem] = useState<InboxItem | null>(null);
  const [view, setView] = useState<View>("board");
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(VIEW_KEY);
      if (saved === "list" || saved === "board") setView(saved);
    } catch {
      // Without storage the page opens as a board.
    }
  }, []);
  const changeView = (next: View) => {
    setView(next);
    try {
      window.localStorage.setItem(VIEW_KEY, next);
    } catch {
      // The choice then holds until the page is left.
    }
  };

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
  const matching = (found: readonly InboxItem[]) => {
    const needle = term.toLowerCase();
    if (!needle) return [...found];
    return found.filter((item) =>
      [item.title, item.detail, item.workspaceName, item.targetWorkspaceName, item.runTag, item.statusLabel]
        .filter(Boolean)
        .some((field) => String(field).toLowerCase().includes(needle)),
    );
  };
  const shown = matching(pick(items, filter));

  const dataHref = stageUrl(projectRefOf(projectId), "data");
  const questionHref = stageUrl(projectRefOf(projectId), "question");
  const columns = 6;

  // nothing for this person is not nothing at all: the rest of the team may be holding the project up
  const others = scope === "mine" ? pick(allItems, "all").length - counts.all : 0;
  const othersWait = `${others} ${others === 1 ? "item waits" : "items wait"} on others`;
  const about = [
    scope === "mine" ? "What waits for your answer or your approval." : "What waits for anyone in the project.",
    others > 0 && `${othersWait}.`,
    activeRunsCount > 0 && `${activeRunsCount} ${activeRunsCount === 1 ? "run is" : "runs are"} working.`,
  ]
    .filter(Boolean)
    .join(" ");

  const empty = (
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
              ? "No runs waiting"
              : filter === "approvals"
                ? "No approvals waiting"
                : others > 0
                  ? "Nothing waits on you"
                  : "You are all caught up"}
      </h2>
      <p className="mt-1 max-w-md text-muted-foreground text-xs leading-relaxed">
        {term
          ? `No items match “${term}”. Try another keyword or clear your search.`
          : filter === "resolved"
            ? "Decided handoffs and locked designs appear here. Answered run decisions remain in each run's timeline."
            : others > 0
              ? `${othersWait}.`
              : activeRunsCount > 0
                ? `${activeRunsCount} active ${activeRunsCount === 1 ? "run is" : "runs are"} working and will show here when they need you.`
                : "Nothing across this project is waiting for your decision or approval right now."}
      </p>

      <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
        {term ? (
          <Button type="button" size="sm" variant="outline" onClick={() => setSearch("")}>
            Clear search
          </Button>
        ) : (
          <>
            {others > 0 && (
              <Button type="button" size="sm" onClick={() => setScope("everyone")}>
                Show the whole team
              </Button>
            )}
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
                Data preparation
              </Link>
            </Button>
            <Button asChild size="sm" variant="outline" className="gap-1.5">
              <Link href={questionHref}>
                <Lightbulb className="size-3.5" aria-hidden />
                Hypothesis
              </Link>
            </Button>
          </>
        )}
      </div>
    </div>
  );

  return (
    // on a computer the page is as high as the screen, and what it lists scrolls inside
    <div className="flex w-full min-w-0 flex-col gap-6 lg:h-[calc(100dvh-6rem)] lg:min-h-[30rem] lg:group-has-data-[variant=inset]/sidebar-wrapper:h-[calc(100dvh-7rem-2px)]">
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
          </div>
          <p className="max-w-3xl text-muted-foreground text-sm">{about}</p>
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

      {/* Full-width Queue Table Card */}
      <section
        aria-label="Decisions and approvals"
        className="flex min-w-0 flex-col overflow-hidden rounded-xl border bg-card lg:min-h-0 lg:flex-1"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b bg-muted/20 px-4 py-3">
          <ToggleGroup
            type="single"
            spacing={1}
            value={filter}
            onValueChange={(value) => value && setFilter(value as Filter)}
            aria-label="Which items to show"
            className="flex-wrap"
          >
            {FILTERS.map(({ value, label, sort }) => (
              <ToggleGroupItem key={value} value={value} className="gap-1.5 px-2.5">
                {sort && <span aria-hidden="true" className={cn("size-2 rounded-full", BOARD_DOT[SORT_TONE[sort]])} />}
                {label}
                {!loading && <span className="text-muted-foreground tabular-nums">{counts[value]}</span>}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>

          <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
            <ToggleGroup
              type="single"
              variant="outline"
              spacing={0}
              value={view}
              onValueChange={(value) => value && changeView(value as View)}
              aria-label="How to show the items"
            >
              <ToggleGroupItem value="board" aria-label="Board view" title="Board view">
                <SquareKanban />
              </ToggleGroupItem>
              <ToggleGroupItem value="list" aria-label="List view" title="List view">
                <List />
              </ToggleGroupItem>
            </ToggleGroup>
            <InputGroup className="min-w-0 flex-1 sm:w-72 sm:flex-none">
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
        </div>

        {view === "board" && (
          <div className="p-4 lg:min-h-0 lg:flex-1 lg:overflow-y-auto">
            {loading ? (
              <StageBoardSkeleton label="Loading what needs you" />
            ) : shown.length === 0 ? (
              <div className="grid place-items-center py-10 lg:min-h-full">{empty}</div>
            ) : (
              <InboxBoard
                projectId={projectId}
                items={shown}
                resolved={filter === "all" ? matching(pick(items, "resolved")) : undefined}
                onAllResolved={() => setFilter("resolved")}
                statusOf={(item) => statusMeta(item).label}
                onReview={setReviewItem}
              />
            )}
          </div>
        )}
        {view === "list" && (
          <div className="lg:min-h-0 lg:flex-1 lg:*:data-[slot=table-container]:h-full">
            <Table className="[&_td]:px-2 [&_th]:px-2 sm:[&_td]:px-4 sm:[&_th]:px-4">
              <TableHeader className="lg:sticky lg:top-0 lg:z-10 lg:bg-card">
                <TableRow className="hover:bg-transparent">
                  <TableHead>Item</TableHead>
                  <TableHead className="hidden xl:table-cell">Workspace</TableHead>
                  <TableHead className="hidden w-24 sm:table-cell">Run</TableHead>
                  <TableHead className="hidden w-36 sm:table-cell">Status</TableHead>
                  <TableHead className="hidden w-32 lg:table-cell">Updated</TableHead>
                  <TableHead className="text-right sm:w-28">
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
                      {empty}
                    </TableCell>
                  </TableRow>
                )}

                {!loading &&
                  shown.map((item) => {
                    const status = statusMeta(item);
                    const open = isOpenItem(item);
                    const ItemIcon =
                      item.state === "approved"
                        ? CheckCircle2
                        : item.state === "rejected"
                          ? XCircle
                          : item.kind === "decision"
                            ? Flag
                            : item.kind === "design"
                              ? FlaskConical
                              : item.kind === "tokens"
                                ? CircleDollarSign
                                : GitMerge;
                    // decided in a dialog over this page
                    const inPlace = item.kind === "approval" || item.kind === "tokens";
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
                            <ItemIcon className={cn("size-4 shrink-0 max-sm:hidden", iconTone)} aria-hidden="true" />
                            <div className="min-w-0">
                              {inPlace ? (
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
                                {item.itemsCount != null && item.itemsCount > 1 ? ` · ${item.itemsCount} items` : ""}
                              </p>
                              <StatusBadge status={status} className="mt-1.5 sm:hidden" />
                              {!item.mine && item.startedBy && (
                                <RunStarter
                                  projectId={projectId}
                                  starterId={item.startedBy}
                                  className="mt-0.5 text-muted-foreground text-xs"
                                />
                              )}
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

                        <TableCell className="hidden sm:table-cell">
                          <StatusBadge status={status} />
                        </TableCell>

                        <TableCell className="hidden text-muted-foreground text-xs tabular-nums lg:table-cell">
                          {item.updatedAt ? timeAgo(item.updatedAt) : "—"}
                        </TableCell>

                        <TableCell className="text-right">
                          {inPlace ? (
                            open ? (
                              <Button
                                type="button"
                                size="sm"
                                variant={canWrite && (item.mine || item.kind === "approval") ? "default" : "outline"}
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
                            <Button
                              asChild
                              size="sm"
                              variant={canWrite && item.mine ? "default" : "outline"}
                              className="h-7 text-xs"
                            >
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
          </div>
        )}
      </section>

      {reviewItem?.kind === "tokens" && (
        <TokenRequestDialog projectId={projectId} requestId={reviewItem.runId} onClose={() => setReviewItem(null)} />
      )}
      {reviewItem?.kind === "approval" && (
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
  const { items, activeRunsCount, isPending, isFetching, isError, refetch } = useProjectInbox(project.id);
  return (
    <NeedsYouView
      projectId={project.id}
      items={items}
      loading={isPending}
      canWrite={canWrite}
      isError={isError}
      isFetching={isFetching}
      activeRunsCount={activeRunsCount}
      onRefresh={() => void refetch()}
    />
  );
}
