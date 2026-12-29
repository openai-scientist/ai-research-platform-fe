import { SkeletonStatus } from "@/app/(main)/_components/content-skeletons";
import { Skeleton } from "@/components/ui/skeleton";

const FOLDERS = ["f1", "f2", "f3", "f4", "f5", "f6", "f7", "f8"];

/** The folders under the page's heading. */
export function ProjectFoldersSkeleton() {
  return (
    <SkeletonStatus
      label="Loading projects"
      className="grid grid-cols-2 gap-x-5 gap-y-6 sm:grid-cols-[repeat(auto-fill,minmax(13.5rem,1fr))] sm:gap-x-8"
    >
      {FOLDERS.map((key) => (
        <div key={key} className="flex flex-col gap-3">
          <Skeleton className="mt-6 h-31 w-full rounded-xl" />
          <div className="flex flex-col gap-1.5">
            <Skeleton className="h-4 w-36" />
            <Skeleton className="h-3 w-28" />
          </div>
        </div>
      ))}
    </SkeletonStatus>
  );
}

/** The whole page before its code is here. */
export function ProjectsSkeleton() {
  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-4">
        <Skeleton className="mr-auto h-9 w-32" />
        <div className="flex gap-2 max-sm:order-last max-sm:w-full">
          <Skeleton className="h-9 flex-1 sm:w-60 sm:flex-none" />
          <Skeleton className="size-9" />
          <Skeleton className="h-9 w-18" />
        </div>
        <Skeleton className="h-9 w-30" />
      </div>
      <ProjectFoldersSkeleton />
    </div>
  );
}
