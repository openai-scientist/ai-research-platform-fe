import { DesignRunPage } from "../../../_components/design-run-page";

export default async function Page({ params }: { params: Promise<{ projectId: string; design: string }> }) {
  const { projectId, design } = await params;
  return <DesignRunPage projectId={projectId} number={null} segment={design} />;
}
