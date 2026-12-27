import { matchQuery, QueryClient, type QueryKey } from "@tanstack/react-query";
import { describe, expect, it } from "vitest";

import { designKeys, inboxKeys, projectKeys, workspaceKeys } from "@/lib/api/query-keys";

import { ANY_PROJECT_WORK, getProjectWorkFilters } from "./notification-queries";

const client = new QueryClient();
const query = (queryKey: QueryKey) => client.getQueryCache().build(client, { queryKey });

const WORK: QueryKey[] = [
  inboxKeys.all,
  projectKeys.list(),
  projectKeys.detail("p"),
  ["project-links", "p"],
  ["stage-history", "p"],
  designKeys.reviews("p", "w"),
  workspaceKeys.activity("p"),
];
const OTHER: QueryKey[] = [projectKeys.memberLists("p"), projectKeys.fileLists("p"), ["notifications", "list"]];

describe("the work of a project", () => {
  it("is read again after a step in it, and nothing else is", () => {
    const again = (key: QueryKey) => getProjectWorkFilters("p").some((filter) => matchQuery(filter, query(key)));
    expect(WORK.map(again)).toEqual(WORK.map(() => true));
    expect([...OTHER, ["project-links", "q"], projectKeys.detail("q")].some(again)).toBe(false);
  });

  it("is read again whole once the stream is back", () => {
    const again = (key: QueryKey) => matchQuery(ANY_PROJECT_WORK, query(key));
    expect(WORK.map(again)).toEqual(WORK.map(() => true));
    expect(OTHER.some(again)).toBe(false);
  });
});
