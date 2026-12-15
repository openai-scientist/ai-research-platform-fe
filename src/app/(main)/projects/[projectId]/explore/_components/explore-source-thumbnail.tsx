"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { Files, FileText, Table2 } from "lucide-react";

import { useProjectAccess } from "@/hooks/use-project-access";
import type { ExploreSource } from "@/lib/api/services/fetch-explore";
import { getProjectFileContentUrl, type PaperIndexItem } from "@/lib/api/services/fetch-papers";
import type { ProjectFileItem } from "@/lib/api/services/fetch-project-files";

import { useDatasetVersionPreview } from "../../_components/dataset-sheet-utils";
import { canPreviewSourceRows } from "./explore-model";

type Props = { projectId: string } & (
  | { kind: "dataset"; source: ExploreSource }
  | { kind: "paper"; paper: PaperIndexItem }
  | { kind: "document"; document: ProjectFileItem }
);

const MAX_JOBS = 2;
const MAX_PDF_BYTES = 25 * 1024 * 1024;
let active = 0;
const queue: Array<() => void> = [];

function schedule(start: () => void) {
  let running = false;
  let cancelled = false;
  const run = () => {
    if (cancelled) return;
    running = true;
    active += 1;
    start();
  };
  if (active < MAX_JOBS) run();
  else queue.push(run);
  return () => {
    if (cancelled) return;
    cancelled = true;
    if (running) {
      active -= 1;
      queue.shift()?.();
    } else {
      const index = queue.indexOf(run);
      if (index >= 0) queue.splice(index, 1);
    }
  };
}

function useVisible() {
  const ref = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const node = ref.current;
    if (!node || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting));
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  return { ref, visible };
}

function useJob(enabled: boolean) {
  const [started, setStarted] = useState(false);
  const release = useRef<(() => void) | null>(null);
  useEffect(() => {
    if (!enabled) {
      setStarted(false);
      return;
    }
    release.current = schedule(() => setStarted(true));
    return () => {
      release.current?.();
      release.current = null;
    };
  }, [enabled]);
  const finish = useCallback(() => release.current?.(), []);
  return { started, finish };
}

function DatasetThumbnail({ projectId, source }: { projectId: string; source: ExploreSource }) {
  const access = useProjectAccess(projectId);
  const allowed = Boolean(access.context?.permissions.can_read_raw_datasets && source.readable);
  const job = useJob(allowed);
  const preview = useDatasetVersionPreview(projectId, source.dataset_id, source.version_id, job.started && allowed);
  useEffect(() => {
    if (job.started && !preview.loading) job.finish();
  }, [job.started, job.finish, preview.loading]);
  const data = allowed && job.started && !preview.error ? preview.data : null;
  const columns = data?.columns.slice(0, 3) ?? [];
  if (!columns.length) return <Fallback kind="dataset" />;
  return (
    <div
      className="flex size-full items-center justify-center overflow-hidden bg-emerald-500/10 px-4 pt-3"
      aria-hidden="true"
    >
      <div className="w-full overflow-hidden rounded-t-md border border-border bg-background text-left text-[10px] shadow-sm">
        <div
          className="grid bg-emerald-500/15 font-medium"
          style={{ gridTemplateColumns: `repeat(${columns.length}, minmax(0, 1fr))` }}
        >
          {columns.map((column) => (
            <span key={column} className="truncate border-border/50 border-r px-1.5 py-1">
              {column}
            </span>
          ))}
        </div>
        {data?.rows.slice(0, 3).map((row, index) => (
          <div
            // biome-ignore lint/suspicious/noArrayIndexKey: Fixed sample rows have no IDs and can contain identical values.
            key={index}
            className="grid border-border/50 border-t text-muted-foreground"
            style={{ gridTemplateColumns: `repeat(${columns.length}, minmax(0, 1fr))` }}
          >
            {columns.map((name, column) => (
              <span key={name} className="truncate border-border/50 border-r px-1.5 py-1">
                {row[column] === "[REDACTED]" ? "••••" : (row[column] ?? "")}
              </span>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

function PdfThumbnail({ projectId, file, visible }: { projectId: string; file: ProjectFileItem; visible: boolean }) {
  const [image, setImage] = useState<string | null>(null);
  const job = useJob(visible && !image);
  useEffect(() => {
    if (!job.started) return;
    let cancelled = false;
    let destroy: (() => void) | undefined;
    void (async () => {
      try {
        const { pdfjs } = await import("react-pdf");
        if (cancelled) return;
        pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
        const task = pdfjs.getDocument({
          url: getProjectFileContentUrl(projectId, file.id),
          withCredentials: true,
          disableAutoFetch: true,
        });
        destroy = () => {
          void task.destroy().catch(() => undefined);
        };
        const pdf = await task.promise;
        const page = await pdf.getPage(1);
        const base = page.getViewport({ scale: 1 });
        const viewport = page.getViewport({ scale: Math.min(1, 320 / base.width) });
        const canvas = document.createElement("canvas");
        canvas.width = Math.ceil(viewport.width);
        canvas.height = Math.min(240, Math.ceil(viewport.height));
        const context = canvas.getContext("2d");
        if (context) {
          await page.render({ canvas, canvasContext: context, viewport }).promise;
          if (!cancelled) setImage(canvas.toDataURL("image/webp", 0.8));
        }
        page.cleanup();
      } catch {
        // Unavailable or restricted files retain the type-specific fallback.
      } finally {
        destroy?.();
        destroy = undefined;
        if (!cancelled) job.finish();
      }
    })();
    return () => {
      cancelled = true;
      destroy?.();
    };
  }, [job.started, job.finish, projectId, file.id]);
  if (!visible || !image) return <Fallback kind="document" />;
  return (
    <div className="flex size-full justify-center overflow-hidden bg-blue-500/10 px-4 pt-3" aria-hidden="true">
      {/* biome-ignore lint/performance/noImgElement: Canvas data URL with no network request. */}
      <img
        src={image}
        alt=""
        className="w-full max-w-48 rounded-t-sm border border-border bg-white object-cover object-top shadow-sm"
      />
    </div>
  );
}

function Fallback({ kind }: { kind: "dataset" | "package" | "paper" | "document" }) {
  const Icon = { dataset: Table2, package: Files, paper: FileText, document: FileText }[kind];
  return (
    <div
      className={`flex size-full items-center justify-center ${kind === "dataset" || kind === "package" ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300" : "bg-blue-500/10 text-blue-700 dark:text-blue-300"}`}
      aria-hidden="true"
    >
      <div className="flex size-12 items-center justify-center rounded-xl border border-current/15 bg-background/80 shadow-sm">
        <Icon className="size-6" strokeWidth={1.5} />
      </div>
    </div>
  );
}

export function ExploreSourceThumbnail(props: Props) {
  const { ref, visible } = useVisible();
  function renderPreview() {
    if (props.kind === "dataset") {
      if (props.source.layout === "package") return <Fallback kind="package" />;
      if (!visible || !canPreviewSourceRows(props.source)) return <Fallback kind="dataset" />;
      return <DatasetThumbnail key={props.source.version_id} projectId={props.projectId} source={props.source} />;
    }
    if (props.kind === "document") {
      const file = props.document;
      if (file.kind !== "pdf" || !(file.size_bytes > 0 && file.size_bytes <= MAX_PDF_BYTES)) {
        return <Fallback kind="document" />;
      }
      return (
        <PdfThumbnail
          key={`${props.projectId}:${file.id}:${file.sha256}`}
          projectId={props.projectId}
          file={file}
          visible={visible}
        />
      );
    }
    return <Fallback kind="paper" />;
  }
  return (
    <div ref={ref} className="size-full overflow-hidden" aria-hidden="true">
      {renderPreview()}
    </div>
  );
}
