"use client";

import { type ReactNode, useState } from "react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";

import { useWorkspaceAsk, WorkspaceAskContext } from "../../../workspaces/_components/workspace-ask";

/** The whole text of what the page gives in short, behind a button. */
export function DetailsDialog({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const ask = useWorkspaceAsk();
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm" variant="outline" aria-label={`Details: ${title}`}>
          Details
        </Button>
      </DialogTrigger>
      <DialogContent className="flex max-h-[85dvh] min-w-0 flex-col gap-0 overflow-hidden p-0 sm:max-w-2xl">
        <DialogHeader className="border-b px-5 py-4 pr-12">
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <div className="flex min-h-0 min-w-0 flex-col gap-4 overflow-y-auto px-5 py-4">
          {/* a question asked from here is answered beside the page: the dialog makes way for it */}
          <WorkspaceAskContext.Provider
            value={
              ask &&
              ((focus, text) => {
                setOpen(false);
                ask(focus, text);
              })
            }
          >
            {children}
          </WorkspaceAskContext.Provider>
        </div>
      </DialogContent>
    </Dialog>
  );
}
