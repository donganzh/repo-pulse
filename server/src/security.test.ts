import { describe, expect, it } from "vitest";
import { buildApp } from "./app.js";
import { FakeActivityProvider } from "./providers/fake.js";

const SECRET = "ghp_supersecrettoken12345";

describe("log redaction", () => {
  it("never writes auth header values to logs", async () => {
    const lines: string[] = [];
    const app = buildApp({
      provider: new FakeActivityProvider(),
      logLevel: "info",
      logStream: { write: (msg) => void lines.push(msg) },
    });

    await app.inject({
      method: "GET",
      url: "/api/v1/repos/acme/rocket/insights",
      headers: { authorization: `Bearer ${SECRET}`, "x-api-key": SECRET },
    });

    // Default serializers must not log header values at all...
    const requestLogs = lines.join("");
    expect(requestLogs.length).toBeGreaterThan(0);
    expect(requestLogs).not.toContain(SECRET);

    // ...and code that logs headers directly gets them redacted.
    lines.length = 0;
    app.log.info(
      { headers: { authorization: `Bearer ${SECRET}`, "x-api-key": SECRET } },
      "synthetic header log",
    );
    const syntheticLog = lines.join("");
    expect(syntheticLog).toContain("[redacted]");
    expect(syntheticLog).not.toContain(SECRET);
  });
});
