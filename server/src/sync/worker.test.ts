import { describe, expect, it } from "vitest";
import { emptyActivity, FakeActivityProvider } from "../providers/fake.js";
import type {
  ActivityProvider,
  DateWindow,
  RepoRef,
} from "../providers/types.js";
import { SyncWorker } from "./worker.js";

const silentLogger = { info: () => {}, warn: () => {} };
const NOW = () => new Date("2026-06-09T15:00:00Z");

describe("SyncWorker", () => {
  it("warms every configured repo with the trailing window", async () => {
    const provider = new FakeActivityProvider();
    const worker = new SyncWorker({
      provider,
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

    expect(provider.calls).toHaveLength(2);
    expect(provider.calls[0]).toEqual({
      ref: { owner: "acme", repo: "rocket" },
      window: { from: "2026-05-11", to: "2026-06-09" },
    });
    expect(provider.calls[1]?.ref.repo).toBe("lander");
  });

  it("continues past a failing repo and logs the failure", async () => {
    const calls: RepoRef[] = [];
    const warned: string[] = [];
    const flaky: ActivityProvider = {
      async fetchActivity(ref: RepoRef, _window: DateWindow) {
        calls.push(ref);
        if (ref.repo === "broken") throw new Error("upstream exploded");
        return emptyActivity();
      },
    };
    const worker = new SyncWorker({
      provider: flaky,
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
    const provider = new FakeActivityProvider();
    const worker = new SyncWorker({
      provider,
      repos: [],
      intervalSeconds: 900,
      windowDays: 30,
      logger: silentLogger,
      now: NOW,
    });
    worker.start();
    worker.stop();
    expect(provider.calls).toHaveLength(0);
  });
});
