"use client";

import { rememberProjectRefs } from "./project-ref";
import type { ProjectRef } from "./project-url";

/** Placed first in the project layout: the parts after it that hold only an id then link by slug. */
export function RememberProjectRefs({ projects }: { projects: readonly ProjectRef[] }) {
  // during render, so the links of this same pass, on the server too, already carry the slug
  rememberProjectRefs(projects);
  return null;
}
