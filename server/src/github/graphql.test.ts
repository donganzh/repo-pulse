import { describe, expect, it } from "vitest";
import { InMemoryCache } from "../cache/sqlite.js";
import {
  RepoNotFoundError,
  UpstreamError,
  UpstreamRateLimitedError,
  UpstreamTimeoutError,
} from "../providers/types.js";
import { GitHubProvider } from "./graphql.js";

const REF = { owner: "acme", repo: "rocket" };
const WINDOW = { from: "2026-05-01", to: "2026-05-31" };

function commitPage(opts: {
  nodes?: unknown[];
  hasNextPage?: boolean;
  endCursor?: string | null;
}) {
  return {
    repository: {
      defaultBranchRef: {
        name: "main",
        target: {
          history: {
            totalCount: opts.nodes?.length ?? 0,
            pageInfo: {
              hasNextPage: opts.hasNextPage ?? false,
              endCursor: opts.endCursor ?? null,
            },
            nodes: opts.nodes ?? [],
          },
        },
      },
    },
  };
}

function commitNode(login: string | null, name: string, additions = 10) {
  return {
    oid: `sha-${login ?? name}-${additions}`,
    committedDate: "2026-05-10T12:00:00Z",
    additions,
    deletions: 2,
    author: { name, user: login === null ? null : { login } },
  };
}

const emptySearch = {
  search: {
    issueCount: 0,
    pageInfo: { hasNextPage: false, endCursor: null },
    nodes: [],
  },
};

/** Routes stubbed responses by query name; records every request body. */
function stubFetch(
  responder: (queryName: string, variables: Record<string, unknown>) => unknown,
) {
  const requests: Array<{ query: string; variables: Record<string, unknown> }> =
    [];
  const impl = (async (_url: unknown, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body)) as {
      query: string;
      variables: Record<string, unknown>;
    };
    requests.push(body);
    const name = body.query.includes("CommitHistory")
      ? "commits"
      : body.query.includes("MergedPRs")
        ? "pulls"
        : body.query.includes("StaleCount")
          ? "stale"
          : "issues";
    const data = responder(name, body.variables);
    return new Response(JSON.stringify({ data }), { status: 200 });
  }) as typeof fetch;
  return { impl, requests };
}

function makeGateway(impl: typeof fetch, opts: { maxPages?: number } = {}) {
  return new GitHubProvider({
    token: "test-token-do-not-leak",
    endpoint: "https://api.github.test/graphql",
    cache: new InMemoryCache(600),
    fetchImpl: impl,
    maxPagesPerQuery: opts.maxPages ?? 5,
    now: () => new Date("2026-06-09T15:00:00Z"),
  });
}

describe("GitHubProvider", () => {
  it("maps rows with null-user fallback and bot detection", async () => {
    const { impl } = stubFetch((name) => {
      if (name === "commits")
        return commitPage({
          nodes: [
            commitNode("alice", "Alice A"),
            commitNode(null, "Unlinked Author"), // observed live: author.user null
            commitNode("dependabot[bot]", "dependabot[bot]"),
          ],
        });
      if (name === "pulls")
        return {
          search: {
            issueCount: 1,
            pageInfo: { hasNextPage: false, endCursor: null },
            nodes: [
              {
                number: 7,
                title: "Add telemetry",
                createdAt: "2026-05-09T10:00:00Z",
                mergedAt: "2026-05-10T10:00:00Z",
                additions: 100,
                deletions: 5,
                author: { login: "alice", __typename: "User" },
                reviews: {
                  totalCount: 2,
                  nodes: [
                    {
                      state: "APPROVED",
                      submittedAt: "2026-05-10T09:00:00Z",
                      author: { login: "bob", __typename: "User" },
                    },
                    {
                      state: "COMMENTED",
                      submittedAt: "2026-05-10T08:00:00Z",
                      author: { login: "review-bot", __typename: "Bot" },
                    },
                  ],
                },
              },
            ],
          },
        };
      return {
        search: {
          issueCount: 1,
          pageInfo: { hasNextPage: false, endCursor: null },
          nodes: [
            {
              number: 42,
              createdAt: "2026-05-01T00:00:00Z",
              closedAt: "2026-05-20T00:00:00Z",
              timelineItems: { nodes: [{ actor: null }] }, // ghost closer
            },
          ],
        },
      };
    });

    const activity = await makeGateway(impl).fetchActivity(REF, WINDOW);

    expect(activity.defaultBranch).toBe("main");
    expect(activity.commits).toHaveLength(3);
    expect(activity.commits[1]).toMatchObject({
      login: null,
      authorName: "Unlinked Author",
      isBot: false,
    });
    expect(activity.commits[2]?.isBot).toBe(true);
    expect(activity.pulls[0]?.reviews[1]?.isBot).toBe(true);
    expect(activity.issues[0]).toMatchObject({
      closedByLogin: null,
      closedByIsBot: false,
    });
    expect(activity.truncated).toEqual({
      commits: false,
      pulls: false,
      issues: false,
    });
  });

  it("paginates commits and flags truncation at the page budget", async () => {
    let commitCalls = 0;
    const { impl, requests } = stubFetch((name) => {
      if (name !== "commits") return emptySearch;
      commitCalls++;
      return commitPage({
        nodes: [commitNode("alice", "Alice", commitCalls)],
        hasNextPage: true, // always more — must stop at maxPages
        endCursor: `cursor-${commitCalls}`,
      });
    });

    const activity = await makeGateway(impl, { maxPages: 2 }).fetchActivity(
      REF,
      WINDOW,
    );

    expect(commitCalls).toBe(2);
    expect(activity.commits).toHaveLength(2);
    expect(activity.truncated.commits).toBe(true);
    const second = requests.filter((r) => r.query.includes("CommitHistory"))[1];
    expect(second?.variables.after).toBe("cursor-1");
  });

  it("builds search queries with the inclusive date window", async () => {
    const { impl, requests } = stubFetch((name) =>
      name === "commits" ? commitPage({}) : emptySearch,
    );
    await makeGateway(impl).fetchActivity(REF, WINDOW);

    const searchQs = requests
      .map((r) => r.variables.q)
      .filter((q): q is string => typeof q === "string");
    expect(searchQs).toContain(
      "repo:acme/rocket is:pr is:merged merged:2026-05-01..2026-05-31",
    );
    expect(searchQs).toContain(
      "repo:acme/rocket is:issue closed:2026-05-01..2026-05-31",
    );
    const commitVars = requests.find((r) =>
      r.query.includes("CommitHistory"),
    )?.variables;
    expect(commitVars?.since).toBe("2026-05-01T00:00:00Z");
    expect(commitVars?.until).toBe("2026-05-31T23:59:59Z");
  });

  it("serves the second identical fetch from cache", async () => {
    let fetches = 0;
    const { impl } = stubFetch((name) => {
      fetches++;
      return name === "commits" ? commitPage({}) : emptySearch;
    });
    const provider = makeGateway(impl);

    await provider.fetchActivity(REF, WINDOW);
    expect(fetches).toBe(5); // 3 window queries + 2 stale counts
    await provider.fetchActivity(REF, WINDOW);
    expect(fetches).toBe(5); // all five queries cached
  });

  it("counts stale open items with a 14-day cutoff from injected now", async () => {
    const { impl, requests } = stubFetch((name, vars) => {
      if (name === "commits") return commitPage({});
      if (name === "stale") {
        const q = String(vars.q);
        return { search: { issueCount: q.includes("is:pr") ? 7 : 9 } };
      }
      return emptySearch;
    });

    const activity = await makeGateway(impl).fetchActivity(REF, WINDOW);

    expect(activity.stale).toEqual({ prs: 7, issues: 9, thresholdDays: 14 });
    const staleQs = requests
      .filter((r) => r.query.includes("StaleCount"))
      .map((r) => String(r.variables.q));
    // now = 2026-06-09 → cutoff 14 days earlier
    expect(staleQs).toContain(
      "repo:acme/rocket is:pr is:open updated:<2026-05-26",
    );
    expect(staleQs).toContain(
      "repo:acme/rocket is:issue is:open updated:<2026-05-26",
    );
  });

  it("maps NOT_FOUND to RepoNotFoundError", async () => {
    const impl = (async () =>
      new Response(
        JSON.stringify({
          data: { repository: null },
          errors: [{ type: "NOT_FOUND", message: "Could not resolve" }],
        }),
        { status: 200 },
      )) as typeof fetch;

    await expect(
      makeGateway(impl).fetchActivity(REF, WINDOW),
    ).rejects.toBeInstanceOf(RepoNotFoundError);
  });

  it("maps GraphQL-level RATE_LIMITED errors (HTTP 200) to 503", async () => {
    const impl = (async () =>
      new Response(
        JSON.stringify({
          errors: [
            { type: "RATE_LIMITED", message: "API rate limit exceeded" },
          ],
        }),
        { status: 200 },
      )) as typeof fetch;

    await expect(
      makeGateway(impl).fetchActivity(REF, WINDOW),
    ).rejects.toBeInstanceOf(UpstreamRateLimitedError);
  });

  it("never caches malformed upstream bodies", async () => {
    let fetches = 0;
    const impl = (async () => {
      fetches++;
      return new Response(
        JSON.stringify({ data: { repository: { defaultBranchRef: 12 } } }),
        { status: 200 },
      );
    }) as typeof fetch;
    const provider = makeGateway(impl);

    await expect(provider.fetchActivity(REF, WINDOW)).rejects.toBeInstanceOf(
      UpstreamError,
    );
    const firstRound = fetches;
    await expect(provider.fetchActivity(REF, WINDOW)).rejects.toBeInstanceOf(
      UpstreamError,
    );
    // A poisoned cache would serve the bad body without refetching.
    expect(fetches).toBeGreaterThan(firstRound);
  });

  it("maps exhausted rate limit to 503 with reset time", async () => {
    const impl = (async () =>
      new Response("rate limited", {
        status: 403,
        headers: {
          "x-ratelimit-remaining": "0",
          "x-ratelimit-reset": "1780000000",
        },
      })) as typeof fetch;

    const err = await makeGateway(impl)
      .fetchActivity(REF, WINDOW)
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(UpstreamRateLimitedError);
    expect((err as UpstreamRateLimitedError).status).toBe(503);
    expect((err as UpstreamRateLimitedError).message).toContain("2026-05-28");
  });

  it("maps timeouts to 504 and wraps network errors without leaking the token", async () => {
    const timeoutImpl = (async () => {
      const e = new Error("operation timed out");
      e.name = "TimeoutError";
      throw e;
    }) as typeof fetch;
    await expect(
      makeGateway(timeoutImpl).fetchActivity(REF, WINDOW),
    ).rejects.toBeInstanceOf(UpstreamTimeoutError);

    const netImpl = (async () => {
      throw new Error("connect ECONNREFUSED 127.0.0.1:443");
    }) as typeof fetch;
    const err = await makeGateway(netImpl)
      .fetchActivity(REF, WINDOW)
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(UpstreamError);
    expect((err as Error).message).not.toContain("test-token-do-not-leak");
  });

  it("rejects malformed upstream shapes as 502, not a crash", async () => {
    const impl = (async () =>
      new Response(
        JSON.stringify({ data: { repository: { defaultBranchRef: 12 } } }),
        { status: 200 },
      )) as typeof fetch;

    const err = await makeGateway(impl)
      .fetchActivity(REF, WINDOW)
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(UpstreamError);
    expect((err as UpstreamError).status).toBe(502);
  });

  it("refuses unsafe owner/repo before any request is made", async () => {
    let fetches = 0;
    const impl = (async () => {
      fetches++;
      return new Response("{}", { status: 200 });
    }) as typeof fetch;

    await expect(
      makeGateway(impl).fetchActivity(
        { owner: "acme", repo: "rocket is:public" }, // search-injection attempt
        WINDOW,
      ),
    ).rejects.toBeInstanceOf(RepoNotFoundError);
    expect(fetches).toBe(0);
  });
});
