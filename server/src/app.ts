import fastifyStatic from "@fastify/static";
import fastify, { type FastifyInstance } from "fastify";
import { toProblem } from "./errors.js";
import { UnconfiguredNarrator } from "./llm/claude.js";
import type { NarrativeGenerator } from "./llm/narrator.js";
import type { ActivityProvider } from "./providers/types.js";
import { registerInsightsRoute } from "./routes/insights.js";
import { registerNarrativeRoute } from "./routes/narrative.js";

export interface AppDeps {
  provider: ActivityProvider;
  /** Defaults to UnconfiguredNarrator — /narrative answers 503 until a key is set. */
  narrator?: NarrativeGenerator;
  maxWindowDays?: number;
  now?: () => Date;
  logLevel?: string;
  /** Test seam: capture log output to assert redaction. */
  logStream?: { write(msg: string): void };
  /** Absolute path to built frontend assets; served at / when provided. */
  webDist?: string;
}

export function buildApp(deps: AppDeps): FastifyInstance {
  const app = fastify({
    logger: {
      level: deps.logLevel ?? "info",
      redact: {
        paths: [
          "req.headers.authorization",
          'req.headers["x-api-key"]',
          "headers.authorization",
          'headers["x-api-key"]',
        ],
        censor: "[redacted]",
      },
      ...(deps.logStream ? { stream: deps.logStream } : {}),
    },
  });

  app.setErrorHandler((err, req, reply) => {
    const problem = toProblem(err);
    if (problem.status >= 500) {
      req.log.error({ err }, "unhandled error");
    }
    reply.status(problem.status).type("application/problem+json").send(problem);
  });

  app.setNotFoundHandler((_req, reply) => {
    reply
      .status(404)
      .type("application/problem+json")
      .send({ title: "Not Found", status: 404 });
  });

  app.get("/healthz", async () => ({ status: "ok" }));

  const windowOpts = {
    maxWindowDays: deps.maxWindowDays ?? 180,
    now: deps.now ?? (() => new Date()),
  };
  registerInsightsRoute(app, { provider: deps.provider, ...windowOpts });
  registerNarrativeRoute(app, {
    provider: deps.provider,
    narrator: deps.narrator ?? new UnconfiguredNarrator(),
    ...windowOpts,
  });

  if (deps.webDist) {
    app.register(fastifyStatic, { root: deps.webDist });
  }

  return app;
}
