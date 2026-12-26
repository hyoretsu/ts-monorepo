# syntax=docker/dockerfile:1.7

FROM oven/bun:1.4.4 AS deps

WORKDIR /app

COPY package.json bun.lock ./

# Keep dependency downloads cached when workspace manifests change.
RUN bun pm fetch

COPY backend/package.json backend/package.json
COPY frontend/package.json frontend/package.json
COPY packages/sql/package.json packages/sql/package.json
COPY packages/domain/package.json packages/domain/package.json
COPY packages/observability/package.json packages/observability/package.json

RUN bun i --offline --frozen-lockfile --linker=isolated --ignore-scripts

FROM deps AS build

WORKDIR /app

# Vite inlines VITE_* vars at build time. The API and CDN URLs are not among them: the deployment provides
# /public/config.js (see frontend/public/config.js).
ARG VITE_APP_URL=http://localhost:3000
ARG VARIANT
ENV VARIANT=${VARIANT}
ARG NODE_ENV=production

ENV VITE_APP_URL=${VITE_APP_URL}
ENV NODE_ENV=${NODE_ENV}

COPY . .
# Database branding can change independently of source or selection.
ARG BRANDING_REVISION
RUN --mount=type=secret,id=DATABASE_URL,env=DATABASE_URL bunx turbo -F frontend build

FROM ghcr.io/static-web-server/static-web-server:2 AS runtime

COPY --from=build /app/frontend/dist /public
COPY frontend/sws.toml /sws.toml

# Scratch-based static binary: no OS packages, so ~no CVEs.
ENV SERVER_ROOT=/public
ENV SERVER_PORT=3000
# SPA fallback: client-side routing handles unknown paths.
ENV SERVER_FALLBACK_PAGE=/public/index.html
# Only adds a Cache-Control override for /config.js; every other option comes from the SERVER_* variables.
ENV SERVER_CONFIG_FILE=/sws.toml

# The image has no users: any unprivileged number works, and port 3000 needs no privilege.
USER 1000:1000

EXPOSE 3000
