import { SkeletonStatus } from "@/app/(main)/_components/content-skeletons";
import { Skeleton } from "@/components/ui/skeleton";

const GRID_CARDS = ["c1", "c2", "c3", "c4", "c5", "c6"];
const RAIL_ROWS = ["r1", "r2", "r3", "r4"];

/** The projects page skeleton matching the 2-column Vercel-style layout. */
export function ProjectsSkeleton() {
  return (
    <SkeletonStatus label="Loading projects" className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center gap-2">
        <Skeleton className="h-9 min-w-52 flex-1 rounded-md" />
        <Skeleton className="size-9 rounded-md" />
        <Skeleton className="h-9 w-18 rounded-md" />
        <Skeleton className="h-9 w-30 rounded-md" />
        <Skeleton className="h-9 w-28 rounded-md" />
      </div>

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[268px_minmax(0,1fr)]">
        <div className="order-2 flex flex-col gap-5 lg:order-1">
          <div className="flex flex-col gap-2.5">
            <Skeleton className="h-4 w-20" />
            <div className="rounded-lg border border-border bg-card p-3">
              <div className="flex flex-col gap-2.5">
                {RAIL_ROWS.map((key) => (
                  <div key={key} className="flex items-center justify-between">
                    <Skeleton className="h-3.5 w-28" />
                    <Skeleton className="h-3.5 w-10" />
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="flex flex-col gap-2.5">
            <Skeleton className="h-4 w-28" />
            <div className="rounded-lg border border-border bg-card p-4">
              <Skeleton className="h-14 w-full" />
            </div>
          </div>

          <div className="flex flex-col gap-2.5">
            <Skeleton className="h-4 w-28" />
            <div className="rounded-lg border border-border bg-card p-3">
              <div className="flex flex-col gap-2.5">
                {RAIL_ROWS.slice(0, 3).map((key) => (
                  <div key={key} className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Skeleton className="size-6 rounded-full" />
                      <Skeleton className="h-3.5 w-28" />
                    </div>
                    <Skeleton className="h-3 w-10" />
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>

        <div className="order-1 flex flex-col gap-3 lg:order-2">
          <div className="flex items-center justify-between">
            <Skeleton className="h-4 w-16" />
            <Skeleton className="h-3.5 w-16" />
          </div>
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 xl:grid-cols-3">
            {GRID_CARDS.map((key) => (
              <div key={key} className="flex flex-col gap-3 rounded-lg border border-border bg-card p-4">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <Skeleton className="size-8 rounded-full" />
                    <div className="flex flex-col gap-1.5">
                      <Skeleton className="h-4 w-32" />
                      <Skeleton className="h-3 w-20" />
                    </div>
                  </div>
                  <Skeleton className="size-6 rounded-full" />
                </div>
                <div className="flex flex-col gap-1.5">
                  <Skeleton className="h-3.5 w-full" />
                  <Skeleton className="h-3 w-2/3" />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </SkeletonStatus>
  );
}
