import { cn } from "cn";
import { FileSpreadsheet, Globe } from "lucide-react";

import type { DatasetItem } from "@/lib/api/services/fetch-datasets";

import { ConnectionLogo } from "./data-connections/connection-display";

/**
 * The provider's logo for data read from a connection, a globe for a public repository, and a
 * sheet icon for an uploaded file. `large` is for a page heading, the default for a list row.
 */
export function DatasetSourceIcon({ dataset, large = false }: { dataset: DatasetItem; large?: boolean }) {
  const version = dataset.latest_version;
  const size = large ? "size-7" : "size-5";
  if (version?.source_type === "connection") {
    return (
      <span
        title={`Imported from ${version.source.connection_name}`}
        className={cn("shrink-0", large ? "[&_img]:size-7 [&_svg]:size-7" : "[&_img]:size-5 [&_svg]:size-5")}
      >
        <ConnectionLogo kind={version.source.connection_kind} />
      </span>
    );
  }
  if (version?.source_type === "public") {
    return (
      <Globe
        aria-label="Imported from a public repository"
        className={cn("shrink-0 text-indigo-600 dark:text-indigo-400", size)}
      />
    );
  }
  const excel = /\.xlsx?$/i.test(version?.original_filename ?? "");
  return (
    <FileSpreadsheet
      aria-label={excel ? "Excel file" : "CSV file"}
      className={cn(
        "shrink-0",
        size,
        excel ? "text-green-700 dark:text-green-500" : "text-emerald-600 dark:text-emerald-400",
      )}
    />
  );
}
