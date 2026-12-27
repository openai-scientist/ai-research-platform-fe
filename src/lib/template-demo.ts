import { notFound } from "next/navigation";

/** The template's demo screens show made-up data: they stay as references while developing, never in production. */
export function hideInProduction() {
  if (process.env.NODE_ENV === "production") notFound();
}
