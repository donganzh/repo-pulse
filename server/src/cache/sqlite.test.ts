import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { InMemoryCache, SqliteCache } from "./sqlite.js";

describe.each([
  {
    label: "InMemoryCache",
    make: (ttl: number, now: () => number) => new InMemoryCache(ttl, now),
  },
  {
    label: "SqliteCache",
    make: (ttl: number, now: () => number) => {
      const dir = mkdtempSync(join(tmpdir(), "repo-pulse-cache-"));
      cleanupDirs.push(dir);
      return new SqliteCache(join(dir, "cache.db"), ttl, now);
    },
  },
])("$label", ({ make }) => {
  it("round-trips values and misses unknown keys", () => {
    const cache = make(60, () => 1_000_000);
    expect(cache.get("k")).toBeUndefined();
    cache.set("k", '{"a":1}');
    expect(cache.get("k")).toBe('{"a":1}');
  });

  it("expires entries after the TTL", () => {
    let clock = 1_000_000;
    const cache = make(60, () => clock);
    cache.set("k", "v");
    clock += 59_000;
    expect(cache.get("k")).toBe("v");
    clock += 2_000; // 61s after set
    expect(cache.get("k")).toBeUndefined();
  });

  it("overwrites an existing key with a fresh timestamp", () => {
    let clock = 1_000_000;
    const cache = make(60, () => clock);
    cache.set("k", "old");
    clock += 50_000;
    cache.set("k", "new");
    clock += 50_000; // old would be expired, new is not
    expect(cache.get("k")).toBe("new");
  });
});

const cleanupDirs: string[] = [];
afterEach(() => {
  for (const dir of cleanupDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});
