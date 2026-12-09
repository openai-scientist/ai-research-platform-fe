"use client";

import { Lock } from "lucide-react";

import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";

export function ExploreAccessDenied() {
  return (
    <section
      aria-label="Explore datasets"
      className="-m-4 flex min-h-[34rem] min-w-0 flex-1 items-center justify-center bg-background p-6 md:-m-6 lg:h-[calc(100dvh-3rem)]"
    >
      <Empty className="max-w-md border bg-card">
        <EmptyHeader>
          <Lock className="size-8 text-muted-foreground" aria-hidden="true" />
          <EmptyTitle>You do not have access to the datasets</EmptyTitle>
          <EmptyDescription>
            Project Explore reads the project&apos;s datasets, which are hidden from your current role.
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    </section>
  );
}
