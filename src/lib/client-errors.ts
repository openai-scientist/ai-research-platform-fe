import { APP_CONFIG } from "@/config/app-config";
import { ApiError } from "@/types/api";

/* Tells the platform's own monitoring that a screen broke for someone. It never sends the error's message or the
   page's address: either can hold a person's work. */

export interface ClientErrorReport {
  error_class: string;
  page: string;
  frame: string | null;
  version: string;
}

const LONGEST = 80;
/** Of one page load: an error that repeats on every render is told once, and a broken page stays quiet after a few. */
const MOST = 10;
const told = new Set<string>();

/** "/projects/my-study/report/001" → "/projects/[id]/report/[id]". Null where nobody is signed in. */
export function pageOf(pathname: string): string | null {
  const parts = pathname.split("/").filter(Boolean);
  const keeps: Record<string, readonly number[]> = { projects: [0, 2], admin: [0, 1] };
  const kept = keeps[parts[0]];
  return kept ? `/${parts.map((part, i) => (kept.includes(i) ? part : "[id]")).join("/")}` : null;
}

/** The file and line the error came from: "page-1a2b.js:1:2345". */
function frameOf(error: Error & { digest?: string }): string | null {
  const place = /([\w.~-]+\.(?:m?js|tsx?))(?:\?[^\s:)]*)?:(\d+):(\d+)/.exec(error.stack ?? "");
  if (error.digest) return `digest ${error.digest}`;
  return place ? `${place[1]}:${place[2]}:${place[3]}` : null;
}

/** What to say of an error, or null when it is none of the app's own. */
export function clientErrorReport(error: unknown, pathname: string): ClientErrorReport | null {
  const page = pageOf(pathname);
  if (!page || !(error instanceof Error)) return null;
  // the API records its own failures; a cancelled request is none
  if (error instanceof ApiError || /^(Abort|Canceled|Cancelled)Error$/.test(error.name)) return null;
  if (/ResizeObserver loop/.test(error.message)) return null;
  if (/\b(?:chrome|moz|safari-web)-extension:/.test(error.stack ?? "")) return null;
  return {
    error_class: (error.name || "Error").slice(0, LONGEST),
    page: page.slice(0, LONGEST),
    frame: frameOf(error)?.slice(0, LONGEST) ?? null,
    version: APP_CONFIG.version.slice(0, LONGEST),
  };
}

export async function reportClientError(error: unknown): Promise<void> {
  if (typeof window === "undefined" || process.env.NODE_ENV === "development") return;
  try {
    const report = clientErrorReport(error, window.location.pathname);
    const key = JSON.stringify(report);
    if (!report || told.has(key) || told.size >= MOST) return;
    told.add(key);
    const { default: apiService } = await import("@/lib/api/core");
    await apiService.post("/client-errors", report);
  } catch {
    // telling of an error must never be one
  }
}
