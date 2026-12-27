"use client";

import { WorkspaceAskButton } from "../../../workspaces/_components/workspace-ask";

/** Asks the assistant about one part of the page. Nothing is shown to whoever cannot ask, or once the run is finished. */
export function Ask({ about, question }: { about: string; question: string }) {
  return <WorkspaceAskButton focus={{ kind: "finding", label: about, prompt: question }} />;
}

/** The hypotheses a question is about, as its last words. */
export const forTag = (tag: string | null | undefined) => (tag ? ` for ${tag}` : "");
