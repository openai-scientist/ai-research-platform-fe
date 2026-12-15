"use client";

import { ArrowRight } from "lucide-react";
import { createPortal } from "react-dom";

import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";

/**
 * The footer of a setup step: Back on the left, a one-line status and the primary action on the right. It is drawn
 * into the sticky slot at the bottom of the centre column.
 */
export function SetupFooter({
  slot,
  back,
  status,
  primary,
}: {
  slot: HTMLElement | null;
  back?: { onClick: () => void; disabled?: boolean };
  status: React.ReactNode;
  primary: { label: string; onClick: () => void; disabled?: boolean; busy?: boolean };
}) {
  if (!slot) return null;
  return createPortal(
    <div className="flex flex-wrap items-center gap-3">
      {back && (
        <Button variant="outline" onClick={back.onClick} disabled={back.disabled}>
          Back
        </Button>
      )}
      <p className="min-w-0 flex-1 truncate text-muted-foreground text-sm max-sm:hidden">{status}</p>
      <Button className="ml-auto" onClick={primary.onClick} disabled={primary.disabled}>
        {primary.busy && <Spinner data-icon="inline-start" />}
        {primary.label}
        {!primary.busy && <ArrowRight data-icon="inline-end" />}
      </Button>
    </div>,
    slot,
  );
}
