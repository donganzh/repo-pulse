import fastify, { type FastifyInstance } from "fastify";
import { toProblem } from "./errors.js";

export interface AppOptions {
  logLevel?: string;
}

export function buildApp(opts: AppOptions = {}): FastifyInstance {
  const app = fastify({
    logger: {
      level: opts.logLevel ?? "info",
      redact: {
        paths: [
          "req.headers.authorization",
          "req.headers['x-api-key']",
          "err.config.headers",
        ],
        censor: "[redacted]",
      },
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

  return app;
}
