import type { SearchParams } from "@/server/run-address";

import { DesignRunPage } from "../../../_components/design-run-page";

export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ projectId: string; design: string }>;
  searchParams: Promise<SearchParams>;
}) {
  const { projectId, design } = await params;
  return <DesignRunPage projectId={projectId} number={null} segment={design} searchParams={searchParams} />;
}
