import { describe, expect, it } from "vitest";
import { loadConfig } from "./config.js";

const minimalEnv = { GITHUB_TOKEN: "test-token" };

describe("loadConfig", () => {
  it("fails fast without GITHUB_TOKEN", () => {
    expect(() => loadConfig({})).toThrow(/GITHUB_TOKEN.*required/s);
  });

  it("applies defaults with only the token set", () => {
    const config = loadConfig(minimalEnv);
    expect(config.PORT).toBe(3000);
    expect(config.HOST).toBe("127.0.0.1");
    expect(config.GITHUB_GRAPHQL_URL).toBe("https://api.github.com/graphql");
    expect(config.CACHE_TTL_SECONDS).toBe(600);
    expect(config.MAX_WINDOW_DAYS).toBe(180);
    expect(config.ANTHROPIC_API_KEY).toBeUndefined();
  });

  it("coerces PORT from string and rejects out-of-range values", () => {
    expect(loadConfig({ ...minimalEnv, PORT: "8080" }).PORT).toBe(8080);
    expect(() => loadConfig({ ...minimalEnv, PORT: "70000" })).toThrow(/PORT/);
  });

  it("rejects an unknown LOG_LEVEL", () => {
    expect(() => loadConfig({ ...minimalEnv, LOG_LEVEL: "loud" })).toThrow(
      /LOG_LEVEL/,
    );
  });
});
