# Local/self-hosted alternative to Cloudflare Pages: static build behind nginx,
# with nginx doing what the Pages Function does in production (proxy /api and /hooks).
#   docker build -f Frontend/Dockerfile -t agentry-web .
FROM node:26-alpine AS build
RUN corepack enable
WORKDIR /repo
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json tsconfig.base.json ./
COPY Shared/package.json Shared/
COPY Frontend/package.json Frontend/
RUN pnpm install --frozen-lockfile --filter @agentry/frontend...
COPY Shared Shared
COPY Frontend Frontend
RUN pnpm --filter @agentry/frontend build

FROM nginx:1.29-alpine
COPY Frontend/nginx.conf.template /etc/nginx/templates/default.conf.template
COPY --from=build /repo/Frontend/dist /usr/share/nginx/html
ENV API_ORIGIN=http://api:4000
EXPOSE 80
