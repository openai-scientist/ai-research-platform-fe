import { DesignRunPage } from "../../../../_components/design-run-page";

export default async function Page({
  params,
}: {
  params: Promise<{ projectId: string; number: string; design: string }>;
}) {
  const { projectId, number, design } = await params;
  return <DesignRunPage projectId={projectId} number={number} segment={design} />;
}
