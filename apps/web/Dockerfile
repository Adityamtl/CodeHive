# syntax=docker/dockerfile:1
# Build context: repository root — docker build -f apps/web/Dockerfile .
#
# NEXT_PUBLIC_* values are inlined at build time. Pass them as build args:
#   --build-arg NEXT_PUBLIC_API_URL=https://codehive.example.com
#   --build-arg NEXT_PUBLIC_SOCKET_URL=https://codehive.example.com
#   --build-arg NEXT_PUBLIC_COLLAB_URL=wss://codehive.example.com/collab

FROM node:22-alpine AS builder
RUN apk add --no-cache openssl libc6-compat python3 make g++
RUN corepack enable
WORKDIR /app

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json apps/api/
COPY apps/collab/package.json apps/collab/
COPY apps/web/package.json apps/web/
COPY apps/worker/package.json apps/worker/
COPY packages/contracts/package.json packages/contracts/
COPY packages/db/package.json packages/db/
COPY patches patches
RUN --mount=type=cache,target=/root/.local/share/pnpm/store pnpm install --frozen-lockfile

COPY tsconfig.base.json ./
COPY packages/contracts packages/contracts
COPY apps/web apps/web
RUN pnpm --filter @codehive/contracts build

ARG NEXT_PUBLIC_API_URL=http://localhost:4000
ARG NEXT_PUBLIC_SOCKET_URL=http://localhost:4000
ARG NEXT_PUBLIC_COLLAB_URL=ws://localhost:4001/collab
ARG NEXT_PUBLIC_GITHUB_AUTH_ENABLED=false
ENV NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL \
    NEXT_PUBLIC_SOCKET_URL=$NEXT_PUBLIC_SOCKET_URL \
    NEXT_PUBLIC_COLLAB_URL=$NEXT_PUBLIC_COLLAB_URL \
    NEXT_PUBLIC_GITHUB_AUTH_ENABLED=$NEXT_PUBLIC_GITHUB_AUTH_ENABLED \
    NEXT_TELEMETRY_DISABLED=1

RUN pnpm --filter @codehive/web build

FROM node:22-alpine AS runner
RUN apk add --no-cache openssl libc6-compat
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0
WORKDIR /app
RUN addgroup --system --gid 1001 codehive && adduser --system --uid 1001 --ingroup codehive codehive

# outputFileTracingRoot is the workspace root, so the standalone tree mirrors
# the monorepo layout: apps/web/server.js.
COPY --from=builder /app/apps/web/.next/standalone ./
COPY --from=builder /app/apps/web/.next/static ./apps/web/.next/static
COPY --from=builder /app/apps/web/public ./apps/web/public

USER codehive
EXPOSE 3000
CMD ["node", "apps/web/server.js"]
