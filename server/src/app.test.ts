import { describe, expect, it } from "vitest";
import { buildApp } from "./app.js";
import { AppError } from "./errors.js";
import { FakeActivityProvider } from "./providers/fake.js";

describe("app basics", () => {
  it("serves /healthz", async () => {
    const app = buildApp({
      provider: new FakeActivityProvider(),
      logLevel: "silent",
    });
    const res = await app.inject({ method: "GET", url: "/healthz" });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: "ok" });
  });

  it("returns problem+json for unknown routes", async () => {
    const app = buildApp({
      provider: new FakeActivityProvider(),
      logLevel: "silent",
    });
    const res = await app.inject({ method: "GET", url: "/nope" });
    expect(res.statusCode).toBe(404);
    expect(res.headers["content-type"]).toContain("application/problem+json");
    expect(res.json()).toEqual({ title: "Not Found", status: 404 });
  });

  it("maps AppError to its status and hides internals on unexpected errors", async () => {
    const app = buildApp({
      provider: new FakeActivityProvider(),
      logLevel: "silent",
    });
    app.get("/teapot", async () => {
      throw new AppError(418, "I'm a teapot", "short and stout");
    });
    app.get("/boom", async () => {
      throw new Error("secret internal detail: token=abc");
    });

    const teapot = await app.inject({ method: "GET", url: "/teapot" });
    expect(teapot.statusCode).toBe(418);
    expect(teapot.json()).toEqual({
      title: "I'm a teapot",
      status: 418,
      detail: "short and stout",
    });

    const boom = await app.inject({ method: "GET", url: "/boom" });
    expect(boom.statusCode).toBe(500);
    expect(boom.body).not.toContain("token=abc");
    expect(boom.json()).toEqual({
      title: "Internal Server Error",
      status: 500,
    });
  });
});
