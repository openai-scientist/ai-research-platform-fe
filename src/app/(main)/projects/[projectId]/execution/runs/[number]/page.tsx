import { StageRunPage } from "../../../_components/stage-run-page";

export default function Page({ params }: { params: Promise<{ projectId: string; number: string }> }) {
  return <StageRunPage kind="execution" params={params} />;
}
