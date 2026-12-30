import type { Metadata } from "next";

import { APP_CONFIG } from "@/config/app-config";

import { ContextScreen } from "../../../_components/context-screen";
import { routeId } from "../../../_components/writing-bank-format";

export const metadata: Metadata = {
  title: `Research context · Writing Bank · ${APP_CONFIG.name}`,
  description: "The sections, moves, steps and paragraph plan of a Writing Bank research context.",
};

export default async function Page({ params }: { params: Promise<{ journalId: string; contextId: string }> }) {
  const { journalId, contextId } = await params;
  return <ContextScreen journalId={routeId(journalId)} contextId={routeId(contextId)} />;
}
