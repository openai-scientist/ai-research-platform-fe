"use client";

import { useEffect, useState } from "react";

import { useQuery } from "@tanstack/react-query";

import { useFitPageSize, useServerPages } from "@/components/page-nav";
import { Button } from "@/components/ui/button";
import { projectKeys } from "@/lib/api/query-keys";
import { type DatasetItem, fetchDatasets } from "@/lib/api/services/fetch-datasets";

import { DatasetConnectionImport } from "./dataset-connection-import";
import { DatasetLibrary } from "./dataset-library";
import { DatasetUpload } from "./dataset-upload";
import type { WorkspaceProps } from "./workspace-ui";

// A row, and everything else the table spends height on: the search bar, the header row and the page bar.
const ROW_HEIGHT = 56;
const TABLE_CHROME = 190;

export function DatasetsSection({ project, canWrite, canManage, userId }: WorkspaceProps) {
  const [search, setSearch] = useState("");
  const [q, setQ] = useState("");
  const [onlyPending, setOnlyPending] = useState(false);
  useEffect(() => {
    const next = search.trim();
    if (next === q) return;
    const timer = window.setTimeout(() => setQ(next), 300);
    return () => window.clearTimeout(timer);
  }, [search, q]);

  const fit = useFitPageSize({ rowHeight: ROW_HEIGHT, chrome: TABLE_CHROME });
  const { paged, query } = useServerPages<DatasetItem>({
    queryKey: [...projectKeys.datasets(project.id), { q, onlyPending }],
    fetchPage: (page, signal) =>
      fetchDatasets.getList(
        project.id,
        { ...page, ...(q ? { q } : {}), ...(onlyPending ? { approval_status: "pending" } : {}) },
        signal,
      ),
    pageSize: fit.size,
    resetKey: `${q}|${onlyPending}`,
    // Other members upload and delete too: look again every so often.
    refetchInterval: 30_000,
  });
  // How many are waiting for a manager, whatever page is showing.
  const waiting = useQuery({
    queryKey: [...projectKeys.datasets(project.id), "waiting"],
    queryFn: ({ signal }) =>
      fetchDatasets.getList(project.id, { limit: 1, offset: 0, approval_status: "pending" }, signal),
    enabled: canManage,
    refetchInterval: 30_000,
  });
  const [picking, setPicking] = useState(false);
  const hasDatasets = (paged.total ?? 0) > 0 || q !== "" || onlyPending;

  return (
    <div className="relative flex min-h-96 min-w-0 flex-col gap-6">
      {canWrite && (
        <>
          <DatasetUpload
            projectId={project.id}
            compact={hasDatasets || query.isPending}
            dragDisabled={picking}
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
      {query.isError && !query.data ? (
        <Button variant="outline" className="self-start" onClick={() => void query.refetch()}>
          Reload datasets
        </Button>
      ) : (
        <DatasetLibrary
          fitRef={fit.ref}
          projectId={project.id}
          datasets={paged.rows}
          paged={paged}
          search={search}
          onSearchChange={setSearch}
          onlyPending={onlyPending}
          onOnlyPendingChange={setOnlyPending}
          waitingCount={waiting.data?.meta.pagination?.total ?? 0}
          canWrite={canWrite}
          canManage={canManage}
          userId={userId}
          pending={query.isPending || fit.size === null}
        />
      )}
    </div>
  );
}
