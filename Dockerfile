FROM node:22-bookworm-slim AS base
RUN corepack enable
WORKDIR /app

FROM base AS build
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json tsconfig.base.json ./
COPY server/package.json server/
COPY web/package.json web/
COPY evals/package.json evals/
RUN pnpm install --frozen-lockfile
COPY server server
COPY web web
RUN pnpm --filter @repo-pulse/server build && pnpm --filter @repo-pulse/web build

FROM base AS runtime
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000 CACHE_DB_PATH=/data/cache.db WEB_DIST=/app/web/dist
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY server/package.json server/
RUN pnpm install --frozen-lockfile --prod --filter @repo-pulse/server \
    && mkdir -p /data && chown node:node /data
COPY --from=build /app/server/dist server/dist
COPY --from=build /app/web/dist web/dist
USER node
EXPOSE 3000
CMD ["node", "server/dist/index.js"]
