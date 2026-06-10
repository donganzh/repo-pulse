import { describe, expect, it } from "vitest";
import { buildApp } from "../app.js";
import { emptyActivity, FakeGitHubGateway } from "../github/fake.js";
import {
  type RepoActivity,
  RepoNotFoundError,
  UpstreamRateLimitedError,
} from "../github/gateway.js";

const NOW = () => new Date("2026-06-09T15:00:00Z");

function appWith(gateway: FakeGitHubGateway, maxWindowDays = 180) {
  return buildApp({ gateway, maxWindowDays, now: NOW, logLevel: "silent" });
}

const activity: RepoActivity = {
  ...emptyActivity(),
  commits: [
    {
      sha: "abc",
      committedDate: "2026-05-10T08:00:00Z",
      login: "alice",
      authorName: "Alice",
      additions: 10,
      deletions: 2,
      isBot: false,
    },
  ],
};

describe("GET /api/v1/repos/:owner/:repo/insights", () => {
  it("returns computed insights with cache headers", async () => {
    const gateway = new FakeGitHubGateway(activity);
    const res = await appWith(gateway).inject({
      method: "GET",
      url: "/api/v1/repos/acme/rocket/insights?from=2026-05-01&to=2026-05-31",
    });

    expect(res.statusCode).toBe(200);
    expect(res.headers["cache-control"]).toBe("public, max-age=60");
    const body = res.json();
    expect(body.repo).toBe("acme/rocket");
    expect(body.period).toEqual({ from: "2026-05-01", to: "2026-05-31" });
    expect(body.contributors.total_commits).toBe(1);
    expect(body.meta.generated_at).toBe("2026-06-09T15:00:00.000Z");
    expect(gateway.calls).toEqual([
      {
        ref: { owner: "acme", repo: "rocket" },
        window: { from: "2026-05-01", to: "2026-05-31" },
      },
    ]);
  });

  it("defaults to the trailing 30-day window ending today", async () => {
    const gateway = new FakeGitHubGateway();
    const res = await appWith(gateway).inject({
      method: "GET",
      url: "/api/v1/repos/acme/rocket/insights",
    });

    expect(res.statusCode).toBe(200);
    expect(gateway.calls[0]?.window).toEqual({
      from: "2026-05-11",
      to: "2026-06-09",
    });
  });

  it.each([
    ["bad owner charset", "/api/v1/repos/ac%20me/rocket/insights", /owner/],
    ["bad repo charset", "/api/v1/repos/acme/ro%24cket/insights", /repo/],
    [
      "malformed date",
      "/api/v1/repos/acme/rocket/insights?from=2026-13-99",
      /from/,
    ],
    [
      "from after to",
      "/api/v1/repos/acme/rocket/insights?from=2026-06-01&to=2026-05-01",
      /after/,
    ],
  ])("rejects %s with 400 problem+json", async (_label, url, detailRe) => {
    const gateway = new FakeGitHubGateway();
    const res = await appWith(gateway).inject({ method: "GET", url });

    expect(res.statusCode).toBe(400);
    expect(res.headers["content-type"]).toContain("application/problem+json");
    expect(res.json().detail).toMatch(detailRe);
    expect(gateway.calls).toHaveLength(0);
  });

  it("rejects windows above the configured cap", async () => {
    const gateway = new FakeGitHubGateway();
    const res = await appWith(gateway, 30).inject({
      method: "GET",
      url: "/api/v1/repos/acme/rocket/insights?from=2026-01-01&to=2026-06-01",
    });

    expect(res.statusCode).toBe(400);
    expect(res.json().detail).toContain("maximum is 30");
  });

  it("maps gateway errors to their HTTP status", async () => {
    const notFound = new FakeGitHubGateway(
      emptyActivity(),
      new RepoNotFoundError({ owner: "acme", repo: "gone" }),
    );
    const res404 = await appWith(notFound).inject({
      method: "GET",
      url: "/api/v1/repos/acme/gone/insights",
    });
    expect(res404.statusCode).toBe(404);
    expect(res404.json().title).toBe("Repository not found");

    const limited = new FakeGitHubGateway(
      emptyActivity(),
      new UpstreamRateLimitedError("2026-06-09T16:00:00Z"),
    );
    const res503 = await appWith(limited).inject({
      method: "GET",
      url: "/api/v1/repos/acme/rocket/insights",
    });
    expect(res503.statusCode).toBe(503);
    expect(res503.json().detail).toContain("2026-06-09T16:00:00Z");
  });
});
