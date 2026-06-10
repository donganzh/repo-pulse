import { createHash } from "node:crypto";
import { z } from "zod";
import type { QueryCache } from "../cache/sqlite.js";
import {
  type CommitRow,
  type DateWindow,
  type GitHubGateway,
  type IssueRow,
  type PullRow,
  type RepoActivity,
  RepoNotFoundError,
  type RepoRef,
  UpstreamError,
  UpstreamRateLimitedError,
  UpstreamTimeoutError,
} from "./gateway.js";
import {
  CLOSED_ISSUES_QUERY,
  COMMIT_HISTORY_QUERY,
  MERGED_PRS_QUERY,
} from "./queries.js";

const PAGE_SIZE = 100;

// Charset is enforced at the route boundary too; re-asserted here because
// owner/repo are interpolated into a GitHub search query string.
const OWNER_RE = /^[A-Za-z0-9-]{1,39}$/;
const REPO_RE = /^[A-Za-z0-9._-]{1,100}$/;

const actorSchema = z
  .object({ login: z.string(), __typename: z.string().optional() })
  .nullable();

const pageInfoSchema = z.object({
  hasNextPage: z.boolean(),
  endCursor: z.string().nullable(),
});

const commitHistorySchema = z.object({
  repository: z
    .object({
      defaultBranchRef: z
        .object({
          name: z.string(),
          target: z.object({
            history: z
              .object({
                totalCount: z.number(),
                pageInfo: pageInfoSchema,
                nodes: z.array(
                  z.object({
                    oid: z.string(),
                    committedDate: z.string(),
                    additions: z.number(),
                    deletions: z.number(),
                    author: z
                      .object({
                        name: z.string().nullable(),
                        user: z.object({ login: z.string() }).nullable(),
                      })
                      .nullable(),
                  }),
                ),
              })
              .optional(),
          }),
        })
        .nullable(),
    })
    .nullable(),
});

const reviewStateSchema = z.enum([
  "APPROVED",
  "CHANGES_REQUESTED",
  "COMMENTED",
  "DISMISSED",
  "PENDING",
]);

const mergedPrsSchema = z.object({
  search: z.object({
    issueCount: z.number(),
    pageInfo: pageInfoSchema,
    nodes: z.array(
      // Search can theoretically return non-PR nodes; `{}` rows are skipped.
      z
        .object({
          number: z.number(),
          title: z.string(),
          createdAt: z.string(),
          mergedAt: z.string().nullable(),
          additions: z.number(),
          deletions: z.number(),
          author: actorSchema,
          reviews: z.object({
            totalCount: z.number(),
            nodes: z.array(
              z.object({
                state: reviewStateSchema,
                submittedAt: z.string().nullable(),
                author: actorSchema,
              }),
            ),
          }),
        })
        .or(z.object({})),
    ),
  }),
});

const closedIssuesSchema = z.object({
  search: z.object({
    issueCount: z.number(),
    pageInfo: pageInfoSchema,
    nodes: z.array(
      z
        .object({
          number: z.number(),
          createdAt: z.string(),
          closedAt: z.string().nullable(),
          timelineItems: z.object({
            nodes: z.array(z.object({ actor: actorSchema })),
          }),
        })
        .or(z.object({})),
    ),
  }),
});

const graphqlBodySchema = z.object({
  data: z.unknown().optional(),
  errors: z
    .array(
      z.object({ type: z.string().optional(), message: z.string().optional() }),
    )
    .optional(),
});

function isBot(
  actor: { login?: string | null; __typename?: string } | null | undefined,
): boolean {
  if (!actor) return false;
  return actor.__typename === "Bot" || (actor.login ?? "").endsWith("[bot]");
}

export interface GitHubGraphQLOptions {
  token: string;
  endpoint: string;
  cache: QueryCache;
  fetchImpl?: typeof fetch;
  maxPagesPerQuery?: number;
  timeoutMs?: number;
}

export class GitHubGraphQLGateway implements GitHubGateway {
  private readonly token: string;
  private readonly endpoint: string;
  private readonly cache: QueryCache;
  private readonly fetchImpl: typeof fetch;
  private readonly maxPages: number;
  private readonly timeoutMs: number;

  constructor(opts: GitHubGraphQLOptions) {
    this.token = opts.token;
    this.endpoint = opts.endpoint;
    this.cache = opts.cache;
    this.fetchImpl = opts.fetchImpl ?? fetch;
    this.maxPages = opts.maxPagesPerQuery ?? 5;
    this.timeoutMs = opts.timeoutMs ?? 15_000;
  }

  async fetchActivity(ref: RepoRef, window: DateWindow): Promise<RepoActivity> {
    if (!OWNER_RE.test(ref.owner) || !REPO_RE.test(ref.repo)) {
      throw new RepoNotFoundError(ref);
    }
    const [commits, pulls, issues] = await Promise.all([
      this.fetchCommits(ref, window),
      this.fetchPulls(ref, window),
      this.fetchIssues(ref, window),
    ]);
    return {
      defaultBranch: commits.defaultBranch,
      commits: commits.rows,
      pulls: pulls.rows,
      issues: issues.rows,
      truncated: {
        commits: commits.truncated,
        pulls: pulls.truncated,
        issues: issues.truncated,
      },
    };
  }

  private async fetchCommits(ref: RepoRef, window: DateWindow) {
    const rows: CommitRow[] = [];
    let defaultBranch: string | null = null;
    let truncated = false;
    let after: string | null = null;

    for (let page = 0; page < this.maxPages; page++) {
      const data = await this.execute(COMMIT_HISTORY_QUERY, {
        owner: ref.owner,
        name: ref.repo,
        since: `${window.from}T00:00:00Z`,
        until: `${window.to}T23:59:59Z`,
        first: PAGE_SIZE,
        after,
      });
      const parsed = this.parseUpstream(commitHistorySchema, data);
      if (!parsed.repository) throw new RepoNotFoundError(ref);
      const branchRef = parsed.repository.defaultBranchRef;
      if (!branchRef?.target.history) break; // empty repository
      defaultBranch = branchRef.name;
      const history = branchRef.target.history;
      for (const node of history.nodes) {
        rows.push({
          sha: node.oid,
          committedDate: node.committedDate,
          login: node.author?.user?.login ?? null,
          authorName: node.author?.name ?? null,
          additions: node.additions,
          deletions: node.deletions,
          isBot: isBot({
            login: node.author?.user?.login ?? node.author?.name,
          }),
        });
      }
      if (!history.pageInfo.hasNextPage)
        return { rows, defaultBranch, truncated: false };
      after = history.pageInfo.endCursor;
      truncated = true; // refuted if a later page is the last one
    }
    return { rows, defaultBranch, truncated };
  }

  private async fetchPulls(ref: RepoRef, window: DateWindow) {
    const q = `repo:${ref.owner}/${ref.repo} is:pr is:merged merged:${window.from}..${window.to}`;
    const rows: PullRow[] = [];
    let truncated = false;
    let after: string | null = null;

    for (let page = 0; page < this.maxPages; page++) {
      const data = await this.execute(MERGED_PRS_QUERY, {
        q,
        first: PAGE_SIZE,
        after,
      });
      const parsed = this.parseUpstream(mergedPrsSchema, data);
      for (const node of parsed.search.nodes) {
        if (!("number" in node) || node.mergedAt === null) continue;
        rows.push({
          number: node.number,
          title: node.title,
          createdAt: node.createdAt,
          mergedAt: node.mergedAt,
          additions: node.additions,
          deletions: node.deletions,
          authorLogin: node.author?.login ?? null,
          authorIsBot: isBot(node.author),
          reviews: node.reviews.nodes.map((r) => ({
            state: r.state,
            submittedAt: r.submittedAt,
            login: r.author?.login ?? null,
            isBot: isBot(r.author),
          })),
          reviewsTruncated: node.reviews.totalCount > node.reviews.nodes.length,
        });
      }
      if (!parsed.search.pageInfo.hasNextPage)
        return { rows, truncated: false };
      after = parsed.search.pageInfo.endCursor;
      truncated = true;
    }
    return { rows, truncated };
  }

  private async fetchIssues(ref: RepoRef, window: DateWindow) {
    const q = `repo:${ref.owner}/${ref.repo} is:issue closed:${window.from}..${window.to}`;
    const rows: IssueRow[] = [];
    let truncated = false;
    let after: string | null = null;

    for (let page = 0; page < this.maxPages; page++) {
      const data = await this.execute(CLOSED_ISSUES_QUERY, {
        q,
        first: PAGE_SIZE,
        after,
      });
      const parsed = this.parseUpstream(closedIssuesSchema, data);
      for (const node of parsed.search.nodes) {
        if (!("number" in node) || node.closedAt === null) continue;
        const closedBy = node.timelineItems.nodes.at(-1)?.actor ?? null;
        rows.push({
          number: node.number,
          createdAt: node.createdAt,
          closedAt: node.closedAt,
          closedByLogin: closedBy?.login ?? null,
          closedByIsBot: isBot(closedBy),
        });
      }
      if (!parsed.search.pageInfo.hasNextPage)
        return { rows, truncated: false };
      after = parsed.search.pageInfo.endCursor;
      truncated = true;
    }
    return { rows, truncated };
  }

  private parseUpstream<T extends z.ZodType>(
    schema: T,
    data: unknown,
  ): z.infer<T> {
    const result = schema.safeParse(data);
    if (!result.success) {
      throw new UpstreamError(
        `unexpected GitHub response shape: ${result.error.issues[0]?.path.join(".") ?? "?"}`,
      );
    }
    return result.data;
  }

  private async execute(
    query: string,
    variables: Record<string, unknown>,
  ): Promise<unknown> {
    const cacheKey = createHash("sha256")
      .update(JSON.stringify({ query, variables }))
      .digest("hex");
    const hit = this.cache.get(cacheKey);
    if (hit !== undefined) return JSON.parse(hit);

    let res: Response;
    try {
      res = await this.fetchImpl(this.endpoint, {
        method: "POST",
        headers: {
          authorization: `Bearer ${this.token}`,
          "content-type": "application/json",
          "user-agent": "repo-pulse",
        },
        body: JSON.stringify({ query, variables }),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (err) {
      if (err instanceof Error && err.name === "TimeoutError") {
        throw new UpstreamTimeoutError();
      }
      // Wrap rather than rethrow: raw fetch errors can carry request context.
      throw new UpstreamError(
        err instanceof Error
          ? `network failure: ${err.message}`
          : "network failure",
      );
    }

    if (res.status === 401) {
      throw new UpstreamError(
        "GitHub rejected credentials — check GITHUB_TOKEN",
      );
    }
    if (res.status === 403 || res.status === 429) {
      if (res.headers.get("x-ratelimit-remaining") === "0") {
        const reset = res.headers.get("x-ratelimit-reset");
        throw new UpstreamRateLimitedError(
          reset ? new Date(Number(reset) * 1000).toISOString() : undefined,
        );
      }
      throw new UpstreamError(`GitHub returned ${res.status}`);
    }
    if (!res.ok) throw new UpstreamError(`GitHub returned ${res.status}`);

    const body = graphqlBodySchema.safeParse(await res.json());
    if (!body.success)
      throw new UpstreamError("GitHub returned a non-GraphQL body");
    if (body.data.errors?.length) {
      if (body.data.errors.some((e) => e.type === "NOT_FOUND")) {
        return { repository: null };
      }
      throw new UpstreamError(
        `GraphQL error: ${body.data.errors[0]?.message ?? "unknown"}`,
      );
    }
    if (body.data.data === undefined) {
      throw new UpstreamError("GitHub GraphQL returned no data");
    }
    this.cache.set(cacheKey, JSON.stringify(body.data.data));
    return body.data.data;
  }
}
