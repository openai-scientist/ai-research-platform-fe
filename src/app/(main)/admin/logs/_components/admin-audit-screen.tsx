"use client";

import { useMemo, useState } from "react";

import { endOfDay, startOfDay } from "date-fns";
import { Download } from "lucide-react";
import type { DateRange } from "react-day-picker";
import { toast } from "sonner";

import { DateRangePicker } from "@/components/date-range-picker";
import { useFitPageSize, useServerPages } from "@/components/page-nav";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { useApiMutation } from "@/hooks/use-api";
import { adminKeys } from "@/lib/api/query-keys";
import { type AuditItem, type AuditListParams, fetchAdmin } from "@/lib/api/services/fetch-admin";

import { AdminRefresh } from "../../_components/admin-api-table";
import { AdminPageHeader } from "../../_components/admin-primitives";
import { useAdminAccess } from "../../_components/use-admin-access";
import { AdminAuditActivity } from "./admin-audit-activity";
import { actionPhrase, auditCategory, useAuditDirectory } from "./audit-directory";
import { actionLabels, auditTitle, readableValue } from "./audit-presentation";

/** The API's largest page; an export reads the filtered log a page at a time. */
const EXPORT_PAGE = 100;

function csvCell(value: string) {
  return /[",\n\r]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value;
}

function downloadCsv(name: string, lines: string[][]) {
  const blob = new Blob([`﻿${lines.map((line) => line.map(csvCell).join(",")).join("\r\n")}`], {
    type: "text/csv;charset=utf-8",
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
}

/** The platform's audit log: filters on what the API can filter, a table, details on the right, and a CSV export. */
export function AdminAuditScreen() {
  const { enabled } = useAdminAccess();
  const [action, setAction] = useState("");
  const [projectId, setProjectId] = useState("");
  const [dates, setDates] = useState<DateRange | undefined>();
  const filters = useMemo<AuditListParams>(
    () => ({
      ...(action ? { action } : {}),
      ...(projectId ? { project_id: projectId } : {}),
      ...(dates?.from && dates.to
        ? { from: startOfDay(dates.from).toISOString(), to: endOfDay(dates.to).toISOString() }
        : {}),
    }),
    [action, projectId, dates],
  );
  const filtered = Object.keys(filters).length > 0;
  // Measured from where the table starts: a row is one or two short lines (about 50 px); under and around the
  // rows sit the column headings, a day row or two, the page bar and the page's bottom padding.
  const fit = useFitPageSize({ rowHeight: 50, chrome: 170 });
  const { paged, query } = useServerPages<AuditItem>({
    queryKey: adminKeys.audit(filters),
    fetchPage: (page, signal) => fetchAdmin.getAudit({ ...filters, ...page }, signal),
    pageSize: fit.size,
    resetKey: JSON.stringify(filters),
    enabled,
  });
  const directory = useAuditDirectory(enabled);
  const actionOptions = new Map(Object.entries(actionLabels));
  for (const item of paged.rows) {
    if (!actionOptions.has(item.action)) actionOptions.set(item.action, readableValue(item.action));
  }

  const exportCsv = useApiMutation(async () => {
    const items: AuditItem[] = [];
    for (let offset = 0; ; offset += EXPORT_PAGE) {
      const page = await fetchAdmin.getAudit({ ...filters, limit: EXPORT_PAGE, offset });
      items.push(...page.data);
      const total = page.meta.pagination?.total ?? items.length;
      if (page.data.length < EXPORT_PAGE || items.length >= total) break;
    }
    return items;
  });

  const runExport = () =>
    exportCsv.mutate(undefined, {
      onSuccess: (items) => {
        const header = [
          "Time (UTC)",
          "Performed by",
          "Email",
          "Activity",
          "Action code",
          "Category",
          "Affected",
          "Resource type",
          "Resource ID",
          "Project",
          "Project ID",
          "Request ID",
          "Details",
        ];
        const lines = items.map((item) => {
          const event = directory.view(item);
          return [
            item.created_at,
            event.actor,
            event.actorEmail ?? "",
            `${auditTitle(item)} (${actionPhrase(item)})`,
            item.action,
            auditCategory(item),
            event.subject,
            item.resource_type,
            item.resource_id,
            event.project ?? "",
            item.project_id ?? "",
            item.request_id ?? "",
            JSON.stringify(item.details),
          ];
        });
        downloadCsv(`audit-log-${new Date().toISOString().slice(0, 10)}.csv`, [header, ...lines]);
        toast.success(`${items.length.toLocaleString("en-US")} ${items.length === 1 ? "event" : "events"} exported.`);
      },
    });

  return (
    <section className="flex min-w-0 flex-col gap-4">
      <AdminPageHeader
        title="Audit log"
        description="See who made changes, what changed, and when."
        actions={
          <>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={!enabled || exportCsv.isPending || paged.rows.length === 0}
              onClick={runExport}
            >
              {exportCsv.isPending ? <Spinner data-icon="inline-start" /> : <Download data-icon="inline-start" />}
              {exportCsv.isPending ? "Exporting…" : "Export CSV"}
            </Button>
            <AdminRefresh busy={!enabled || query.isFetching} onRefresh={() => void query.refetch()} />
          </>
        }
      />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-muted-foreground text-sm">
          {paged.total === null
            ? "Platform history"
            : `${paged.total.toLocaleString("en-US")} ${filtered ? "matching" : "recorded"} events`}
        </p>
        <div className="flex w-full min-w-0 flex-wrap items-center gap-2 sm:w-auto">
          <DateRangePicker value={dates} placeholder="All dates" className="w-full sm:w-auto" onChange={setDates} />
          <Select value={action || "all"} onValueChange={(value) => setAction(value === "all" ? "" : value)}>
            <SelectTrigger aria-label="Filter by activity" className="w-full sm:w-52">
              <SelectValue>
                {action ? (actionOptions.get(action) ?? readableValue(action)) : "Any activity"}
              </SelectValue>
            </SelectTrigger>
            <SelectContent position="popper" align="end">
              <SelectGroup>
                <SelectItem value="all">Any activity</SelectItem>
                {Array.from(actionOptions, ([code, label]) => (
                  <SelectItem key={code} value={code}>
                    {label}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
          <Select value={projectId || "all"} onValueChange={(value) => setProjectId(value === "all" ? "" : value)}>
            <SelectTrigger aria-label="Filter by project" className="w-full sm:w-52">
              <SelectValue>
                {projectId
                  ? (directory.projects.find((project) => project.id === projectId)?.name ?? "Project")
                  : "Any project"}
              </SelectValue>
            </SelectTrigger>
            <SelectContent position="popper" align="end">
              <SelectGroup>
                <SelectItem value="all">Any project</SelectItem>
                {directory.projects.map((project) => (
                  <SelectItem key={project.id} value={project.id}>
                    {project.name}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
        </div>
      </div>
      <div ref={fit.ref} className="flex min-w-0 flex-col gap-4">
        <AdminAuditActivity
          paged={paged}
          view={directory.view}
          pending={query.isPending}
          failed={query.isError && !query.data}
          enabled={enabled}
          filtered={filtered}
        />
      </div>
    </section>
  );
}
