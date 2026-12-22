# Build context: repository root (the workspace lockfile lives there).
#   docker build -f Backend/Dockerfile -t agentry-api .
FROM node:24-alpine AS base
RUN corepack enable
WORKDIR /repo

FROM base AS build
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json tsconfig.base.json ./
COPY Shared/package.json Shared/
COPY Backend/package.json Backend/
RUN pnpm install --frozen-lockfile --filter @agentry/backend...
COPY Shared Shared
COPY Backend Backend
RUN pnpm --filter @agentry/backend... build \
 && pnpm --filter @agentry/backend deploy --prod --legacy /out

FROM node:24-alpine
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build --chown=node:node /out ./
USER node
EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=5s CMD wget -qO- http://localhost:${PORT:-4000}/health || exit 1
CMD ["node", "--conditions=built", "dist/index.js"]
