"use client";

import { useState } from "react";

import { cn } from "cn";

import { Skeleton } from "@/components/ui/skeleton";

type PdfPreviewProps = { url: string; filename: string; page?: number | null; className?: string };

export function PdfPreview(props: PdfPreviewProps) {
  const iframeSrc =
    typeof props.page === "number" && Number.isFinite(props.page) && props.page >= 1
      ? `${props.url}#page=${Math.trunc(props.page)}`
      : props.url;
  return <PdfFrame key={iframeSrc} {...props} url={iframeSrc} />;
}

function PdfFrame({ url, filename, className }: PdfPreviewProps) {
  const [loaded, setLoaded] = useState(false);
  return (
    <div
      data-slot="pdf-preview-frame"
      className={cn("relative flex min-h-0 w-full flex-1 flex-col overflow-hidden", className)}
      aria-busy={!loaded}
    >
      {!loaded && (
        <div role="status" aria-label={`Loading ${filename}`} className="absolute inset-0">
          <Skeleton className="size-full motion-reduce:animate-none" />
        </div>
      )}
      <iframe
        title={filename}
        src={url}
        onLoad={() => setLoaded(true)}
        className={cn("block size-full min-h-0 flex-1 border-0", !loaded && "invisible")}
      />
    </div>
  );
}
