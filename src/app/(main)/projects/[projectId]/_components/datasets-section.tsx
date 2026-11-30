"use client";

import { useState } from "react";

import { Button } from "@/components/ui/button";
import { useInfiniteDatasets } from "@/hooks/use-datasets-query";

import { DatasetConnectionImport } from "./dataset-connection-import";
import { DatasetLibrary } from "./dataset-library";
import { DatasetUpload } from "./dataset-upload";
import { LoadMore, type WorkspaceProps } from "./workspace-ui";

export function DatasetsSection({ project, canWrite, canManage, userId }: WorkspaceProps) {
  const query = useInfiniteDatasets(project.id, {
    // Other members upload and delete too: look again every so often, and when the tab is back.
    refetchInterval: 30_000,
    refetchOnWindowFocus: "always",
  });
  const [picking, setPicking] = useState(false);
  const hasDatasets = query.datasets.length > 0;

  return (
    <div className="flex min-w-0 flex-col gap-6">
      {canWrite && (
        <>
          <DatasetUpload
            projectId={project.id}
            compact={hasDatasets || query.isPending}
            onImport={() => setPicking(true)}
          />
          <DatasetConnectionImport
            project={project}
            userId={userId}
            canWrite={canWrite}
            picking={picking}
            onPickingChange={setPicking}
          />
        </>
      )}
      {query.isError && !hasDatasets ? (
        <Button variant="outline" className="self-start" onClick={() => void query.refetch()}>
          Reload datasets
        </Button>
      ) : (
        <DatasetLibrary
          projectId={project.id}
          datasets={query.datasets}
          canWrite={canWrite}
          canManage={canManage}
          userId={userId}
          pending={query.isPending}
          footer={
            query.hasNextPage ? <LoadMore visible pending={query.isFetching} onClick={query.loadMore} /> : undefined
          }
        />
      )}
    </div>
  );
}
