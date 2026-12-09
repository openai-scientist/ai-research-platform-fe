import { cn } from "cn";
import { FileSpreadsheet, Globe, Package } from "lucide-react";

import { isPackageVersion } from "@/lib/api/services/dataset-package-schemas";
import type { DatasetItem, DatasetVersionItem } from "@/lib/api/services/fetch-datasets";

import { ConnectionLogo } from "./data-connections/connection-display";

/**
 * The provider's logo for data read from a connection, a globe for a public repository, a package
 * icon for a multi-file Data Package, and a sheet icon for a single uploaded file.
 */
export function DatasetSourceIcon({
  dataset,
  version: versionOverride,
  large = false,
}: {
  dataset: DatasetItem;
  version?: DatasetVersionItem | null;
  large?: boolean;
}) {
  const version = versionOverride ?? dataset.latest_version;
  const size = large ? "size-7" : "size-5";
  if (isPackageVersion(version)) {
    return <Package aria-label="Data package" className={cn("shrink-0 text-sky-600 dark:text-sky-400", size)} />;
  }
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
