import type { SearchParams } from "@/server/run-address";

import { DesignRunPage } from "../../../../_components/design-run-page";

export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ projectId: string; number: string; design: string }>;
  searchParams: Promise<SearchParams>;
}) {
  const { projectId, number, design } = await params;
  return <DesignRunPage projectId={projectId} number={number} segment={design} searchParams={searchParams} />;
}
