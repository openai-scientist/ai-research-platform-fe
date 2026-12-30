"use client";

import { useEffect } from "react";

import { Button } from "@/components/ui/button";
import { reportClientError } from "@/lib/client-errors";

import "./globals.css";

/** Shown when the frame around every page broke, so it brings its own document. */
export default function GlobalError({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) {
  useEffect(() => {
    console.error(error);
    void reportClientError(error);
  }, [error]);

  return (
    <html lang="en">
      <body className="min-h-screen antialiased">
        <title>This page did not load</title>
        <main className="flex h-dvh flex-col items-center justify-center gap-2 px-6 text-center">
          <h1 className="font-semibold text-2xl">This page did not load.</h1>
          <p className="max-w-md text-muted-foreground">
            Something broke on our side. What you saved is not affected. Wait a moment, then try again.
          </p>
          <Button variant="outline" className="mt-2" onClick={() => retry()}>
            Try again
          </Button>
        </main>
      </body>
    </html>
  );
}
