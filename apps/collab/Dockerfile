# syntax=docker/dockerfile:1
# Build context: repository root — docker build -f apps/collab/Dockerfile .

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
RUN pnpm install --frozen-lockfile

COPY tsconfig.base.json ./
COPY packages/contracts packages/contracts
COPY packages/db packages/db
COPY apps/collab apps/collab
RUN pnpm --filter @codehive/contracts build \
 && pnpm --filter @codehive/db build \
 && pnpm --filter @codehive/collab build

FROM node:22-alpine AS runner
RUN apk add --no-cache openssl libc6-compat
RUN corepack enable
ENV NODE_ENV=production
WORKDIR /app
RUN addgroup --system --gid 1001 codehive && adduser --system --uid 1001 --ingroup codehive codehive

COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/package.json ./package.json
COPY --from=builder /app/apps/collab ./apps/collab
COPY --from=builder /app/packages ./packages

USER codehive
EXPOSE 4001
WORKDIR /app/apps/collab
CMD ["node", "dist/index.js"]
