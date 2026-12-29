"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useState } from "react";

import { keepPreviousData, type QueryKey } from "@tanstack/react-query";
import { cn } from "cn";
import { ChevronLeft, ChevronRight } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Pagination, PaginationContent, PaginationItem } from "@/components/ui/pagination";
import { Spinner } from "@/components/ui/spinner";
import { useApiQuery } from "@/hooks/use-api";
import type { ApiResult } from "@/types/api";

/** The page numbers to show: the first, the last and the neighbours of the current one, with gaps as `null`. */
export function pageNumbers(current: number, count: number): (number | null)[] {
  const wanted = new Set([0, count - 1, current - 1, current, current + 1]);
  const shown = [...wanted].filter((page) => page >= 0 && page < count).sort((a, b) => a - b);
  const out: (number | null)[] = [];
  for (const page of shown) {
    const last = out.at(-1);
    if (typeof last === "number" && page - last > 1) out.push(null);
    out.push(page);
  }
  return out;
}

const MAX_PAGE_SIZE = 100; // what the API accepts as `limit`

/**
 * How many rows fit between the top of the list and the bottom of the window, so a page never needs a scroll.
 * Attach the returned `ref` to the element the list starts at; `chrome` is the height of everything in and under
 * it that is not a row (headers, toolbar, the page bar). `columns` is how many rows' worth sit side by side.
 * `size` is null until the list has been measured.
 */
export function useFitPageSize({
  rowHeight,
  chrome = 0,
  columns,
  min = 3,
}: {
  rowHeight: number;
  chrome?: number;
  columns?: () => number;
  min?: number;
}) {
  const [element, setElement] = useState<HTMLElement | null>(null);
  const [size, setSize] = useState<number | null>(null);
  const ref = useCallback((node: HTMLElement | null) => setElement(node), []);

  useLayoutEffect(() => {
    if (!element) return;
    const measure = () => {
      // Where the list starts with the page scrolled to the top.
      let top = element.getBoundingClientRect().top + window.scrollY;
      for (let parent = element.parentElement; parent; parent = parent.parentElement) top += parent.scrollTop;
      const across = columns ? Math.max(1, columns()) : 1;
      const rows = Math.max(1, Math.floor((window.innerHeight - top - chrome) / rowHeight));
      setSize((current) => {
        const next = Math.min(MAX_PAGE_SIZE, Math.max(min, rows * across));
        return current === next ? current : next;
      });
    };
    measure();
    let timer = 0;
    const onResize = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(measure, 150);
    };
    window.addEventListener("resize", onResize);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("resize", onResize);
    };
  }, [element, rowHeight, chrome, columns, min]);

  return { ref, size };
}

export interface PagedList<T> {
  /** The rows of the current page. */
  rows: T[];
  /** Zero based. */
  page: number;
  pageCount: number;
  pageSize: number;
  /** Rows in the whole list. */
  total: number | null;
  /** First and last row number on this page, for "Showing 1–20 of 47". */
  from: number;
  to: number;
  /** A page is on its way. */
  loading: boolean;
  goTo: (page: number) => void;
}

function describe<T>(
  rows: T[],
  page: number,
  pageSize: number,
  total: number | null,
  loading: boolean,
  goTo: (page: number) => void,
): PagedList<T> {
  const count = total === null ? page + 1 : Math.max(1, Math.ceil(total / pageSize));
  return {
    rows,
    page,
    pageCount: count,
    pageSize,
    total,
    from: rows.length ? page * pageSize + 1 : 0,
    to: page * pageSize + rows.length,
    loading,
    goTo: (next) => goTo(Math.min(Math.max(0, next), count - 1)),
  };
}

/**
 * One page of a list at a time, asked of the API with `limit` and `offset`; the total comes back in the response.
 * Nothing is requested until `pageSize` is known. `resetKey` sends the reader back to page one when a filter changes.
 */
export function useServerPages<T>({
  queryKey,
  fetchPage,
  pageSize,
  resetKey,
  enabled = true,
  refetchInterval,
}: {
  queryKey: QueryKey;
  fetchPage: (params: { limit: number; offset: number }, signal: AbortSignal) => Promise<ApiResult<T[]>>;
  /** From {@link useFitPageSize}; null while it is still being measured. */
  pageSize: number | null;
  resetKey?: unknown;
  enabled?: boolean;
  refetchInterval?: number;
}) {
  const [page, setPage] = useState(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new filter means page one.
  useEffect(() => setPage(0), [resetKey]);
  const size = pageSize ?? 1;
  const query = useApiQuery(
    [...queryKey, "page", { page, size }],
    (signal) => fetchPage({ limit: size, offset: page * size }, signal),
    { enabled: enabled && pageSize !== null, placeholderData: keepPreviousData, refetchInterval },
  );
  const total = query.data?.meta.pagination?.total ?? null;
  const lastPage = total === null ? page : Math.max(0, Math.ceil(total / size) - 1);
  // A page that no longer exists (the last row was deleted, or the window grew) falls back to the last one.
  useEffect(() => {
    if (page > lastPage) setPage(lastPage);
  }, [page, lastPage]);

  const rows = useMemo(() => query.data?.data ?? [], [query.data]);
  const paged = describe(rows, Math.min(page, lastPage), size, total, query.isFetching, setPage);
  return { paged, query, measuring: pageSize === null };
}

/** Pages over a list that is already in memory (one the API cannot sort or filter the way the screen needs). */
export function useLocalPages<T>(
  items: readonly T[],
  { pageSize, resetKey }: { pageSize: number | null; resetKey?: unknown },
): PagedList<T> {
  const [page, setPage] = useState(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new filter means page one.
  useEffect(() => setPage(0), [resetKey]);
  const size = pageSize ?? Math.max(1, items.length);
  const lastPage = Math.max(0, Math.ceil(items.length / size) - 1);
  const current = Math.min(page, lastPage);
  const rows = useMemo(() => items.slice(current * size, (current + 1) * size), [items, current, size]);
  return describe(rows, current, size, items.length, false, setPage);
}

/** Keeps fetching until every server page is in, for lists that are sorted or filtered in the browser. */
export function useLoadAll(list: {
  hasNextPage: boolean;
  isFetching: boolean;
  isError: boolean;
  loadMore: () => unknown;
}) {
  const { hasNextPage, isFetching, isError, loadMore } = list;
  useEffect(() => {
    if (hasNextPage && !isFetching && !isError) void loadMore();
  }, [hasNextPage, isFetching, isError, loadMore]);
}

/** "Showing 21–40 of 47" with Previous, the page numbers and Next. Nothing for a list that fits on one page. */
export function PageNav({
  paged,
  noun = "items",
  className,
}: {
  paged: PagedList<unknown>;
  noun?: string;
  className?: string;
}) {
  if (paged.pageCount <= 1) return null;
  const { page, pageCount, goTo } = paged;
  return (
    <div
      className={cn("flex flex-col items-center justify-between gap-3 text-sm sm:flex-row", className)}
      data-slot="page-nav"
    >
      <p className="flex items-center gap-2 text-muted-foreground tabular-nums" role="status">
        {paged.loading && <Spinner aria-hidden="true" />}
        {paged.total !== null
          ? `Showing ${paged.from}–${paged.to} of ${paged.total.toLocaleString("en-US")} ${noun}`
          : `Showing ${paged.from}–${paged.to} ${noun}`}
      </p>
      <Pagination className="mx-0 w-auto">
        <PaginationContent>
          <PaginationItem>
            <Button variant="ghost" size="sm" disabled={page === 0} onClick={() => goTo(page - 1)}>
              <ChevronLeft data-icon="inline-start" />
              Previous
            </Button>
          </PaginationItem>
          {pageNumbers(page, pageCount).map((number, index) =>
            number === null ? (
              // biome-ignore lint/suspicious/noArrayIndexKey: gaps have no identity of their own.
              <PaginationItem key={`gap-${index}`} aria-hidden="true" className="px-1 text-muted-foreground">
                …
              </PaginationItem>
            ) : (
              <PaginationItem key={number} className="max-sm:hidden">
                <Button
                  variant={number === page ? "outline" : "ghost"}
                  size="icon-sm"
                  aria-label={`Page ${number + 1}`}
                  aria-current={number === page ? "page" : undefined}
                  onClick={() => goTo(number)}
                >
                  {number + 1}
                </Button>
              </PaginationItem>
            ),
          )}
          <PaginationItem>
            <Button variant="ghost" size="sm" disabled={page >= pageCount - 1} onClick={() => goTo(page + 1)}>
              Next
              <ChevronRight data-icon="inline-end" />
            </Button>
          </PaginationItem>
        </PaginationContent>
      </Pagination>
    </div>
  );
}
