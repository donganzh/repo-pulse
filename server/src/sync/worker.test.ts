import { describe, expect, it } from "vitest";
import { emptyActivity, FakeGitHubGateway } from "../github/fake.js";
import type { DateWindow, GitHubGateway, RepoRef } from "../github/gateway.js";
import { SyncWorker } from "./worker.js";

const silentLogger = { info: () => {}, warn: () => {} };
const NOW = () => new Date("2026-06-09T15:00:00Z");

describe("SyncWorker", () => {
  it("warms every configured repo with the trailing window", async () => {
    const gateway = new FakeGitHubGateway();
    const worker = new SyncWorker({
      gateway,
      repos: [
        { owner: "acme", repo: "rocket" },
        { owner: "acme", repo: "lander" },
      ],
      intervalSeconds: 900,
      windowDays: 30,
      logger: silentLogger,
      now: NOW,
    });

    await worker.runOnce();

    expect(gateway.calls).toHaveLength(2);
    expect(gateway.calls[0]).toEqual({
      ref: { owner: "acme", repo: "rocket" },
      window: { from: "2026-05-11", to: "2026-06-09" },
    });
    expect(gateway.calls[1]?.ref.repo).toBe("lander");
  });

  it("continues past a failing repo and logs the failure", async () => {
    const calls: RepoRef[] = [];
    const warned: string[] = [];
    const flaky: GitHubGateway = {
      async fetchActivity(ref: RepoRef, _window: DateWindow) {
        calls.push(ref);
        if (ref.repo === "broken") throw new Error("upstream exploded");
        return emptyActivity();
      },
    };
    const worker = new SyncWorker({
      gateway: flaky,
      repos: [
        { owner: "acme", repo: "broken" },
        { owner: "acme", repo: "rocket" },
      ],
      intervalSeconds: 900,
      windowDays: 30,
      logger: {
        info: () => {},
        warn: (obj) => void warned.push(JSON.stringify(obj)),
      },
      now: NOW,
    });

    await worker.runOnce();

    expect(calls).toHaveLength(2);
    expect(warned).toHaveLength(1);
    expect(warned[0]).toContain("upstream exploded");
  });

  it("does nothing when no repos are configured", () => {
    const gateway = new FakeGitHubGateway();
    const worker = new SyncWorker({
      gateway,
      repos: [],
      intervalSeconds: 900,
      windowDays: 30,
      logger: silentLogger,
      now: NOW,
    });
    worker.start();
    worker.stop();
    expect(gateway.calls).toHaveLength(0);
  });
});
