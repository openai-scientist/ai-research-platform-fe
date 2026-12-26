import { StageRunPage, type StageRunPageProps } from "../../../_components/stage-run-page";

export default function Page({ params, searchParams }: StageRunPageProps) {
  return <StageRunPage kind="question" params={params} searchParams={searchParams} />;
}
