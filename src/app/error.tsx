"use client";

import { useEffect } from "react";

import { Button } from "@/components/ui/button";
import { reportClientError } from "@/lib/client-errors";

/** Shown in place of a page that could not be built, most often because the server did not answer. */
export default function ErrorPage({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) {
  useEffect(() => {
    console.error(error);
    void reportClientError(error);
  }, [error]);

  return (
    <div className="flex h-dvh flex-col items-center justify-center gap-2 px-6 text-center">
      <h1 className="font-semibold text-2xl">This page did not load.</h1>
      <p className="max-w-md text-muted-foreground">
        The server did not answer as expected. What you saved is not affected. Wait a moment, then try again.
      </p>
      <Button variant="outline" className="mt-2" onClick={() => retry()}>
        Try again
      </Button>
    </div>
  );
}
