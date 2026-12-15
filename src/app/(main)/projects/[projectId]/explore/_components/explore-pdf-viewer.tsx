"use client";

import dynamic from "next/dynamic";

import { Skeleton } from "@/components/ui/skeleton";

import type { ExplorePdfViewerProps } from "./explore-pdf-viewer-client";

const DynamicExplorePdfViewer = dynamic(
  () => import("./explore-pdf-viewer-client").then((mod) => mod.ExplorePdfViewerClient),
  {
    ssr: false,
    loading: () => (
      <div role="status" aria-label="Loading PDF viewer" className="flex flex-1 flex-col gap-3 p-4">
        <Skeleton className="h-9 w-full rounded-md" />
        <Skeleton className="min-h-80 w-full flex-1 rounded-lg" />
      </div>
    ),
  },
);

export function ExplorePdfViewer(props: ExplorePdfViewerProps) {
  return <DynamicExplorePdfViewer {...props} />;
}
