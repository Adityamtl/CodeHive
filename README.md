# CodeHive

A collaborative coding workspace: live multiplayer editing, real sandboxed code execution, AI
code review, and room chat — with one server-side membership policy authorizing all of it.

![Stack](https://img.shields.io/badge/Next.js-16-black) ![TypeScript](https://img.shields.io/badge/TypeScript-end_to_end-blue)
![Fastify](https://img.shields.io/badge/Fastify-API-green) ![Hocuspocus](https://img.shields.io/badge/Hocuspocus-Yjs-orange)
![BullMQ](https://img.shields.io/badge/BullMQ-Redis-red)

## What it does

- **Rooms** with OWNER / EDITOR / VIEWER roles. Owners manage members, invite links, settings and
  deletion; editors code, run and review; viewers get a strictly read-only experience.
- **Live editing** — Monaco + Yjs over Hocuspocus, authorized with short-lived signed tickets and
  rechecked against PostgreSQL membership on every connect. Remote cursors, selections, presence.
- **Code execution** — runs are queued on BullMQ, executed by a worker on self-hosted
  [Piston](https://github.com/engineer-man/piston) (8 languages), with stdout/stderr/compile
  output, exit codes and durations. `QUEUED → RUNNING → COMPLETED | FAILED | TIMED_OUT`.
- **AI review** — Groq-powered, severity-tagged findings with line numbers (click to jump). Results
  are cached per room + language + code hash; a missing `GROQ_API_KEY` fails gracefully.
- **Chat & presence** — Socket.IO with membership-checked rooms, persisted history (last 50),
  rate limiting, and live presence avatars.
- **Auth** — Better Auth (email/password, optional GitHub OAuth, anonymous guest sessions for demos).

## Architecture

```
Browser (Next.js 16, Monaco/Yjs)
   │  REST + Socket.IO            ▲ websocket (ticket auth)
   ▼                              │
apps/api  Fastify ──► Postgres (Prisma)        apps/collab  Hocuspocus/Yjs
   │  BullMQ queues                            (documents persisted to Postgres)
   ▼
apps/worker ──► Piston (sandbox) · Groq (review)
```

| App                  | Port | Role                                                                               |
| -------------------- | ---- | ---------------------------------------------------------------------------------- |
| `apps/web`           | 3000 | Next.js App Router UI (landing, auth, dashboard, room workspace)                   |
| `apps/api`           | 4000 | Fastify REST + Socket.IO: auth bridge, rooms/policy, chat, execution/review queues |
| `apps/collab`        | 4001 | Hocuspocus/Yjs sync service, ticket-authorized, DB-persisted documents             |
| `apps/worker`        | —    | BullMQ worker: Piston execution + Groq reviews                                     |
| `packages/contracts` | —    | Shared Zod schemas/types (browser-safe root; node-only ticket/hash subpaths)       |
| `packages/db`        | —    | Prisma schema/client (PostgreSQL)                                                  |

Key design rules:

- Authorization is **server-side membership everywhere** — API, sockets, collab tickets and worker
  jobs all derive access from the database, never from client-sent roles.
- Private rooms are invite-only (owner rotates the 24-char invite code); public rooms are
  self-join as EDITOR. Missing rooms and "not a member" both return `404`.
- Sockets/Hocuspocus/workers never go through Next.js — no serverless proxies.
- Collab tickets are HMAC-signed, 120s TTL, and membership is rechecked in the DB on connect;
  VIEWERs get a read-only Yjs connection (`connectionConfig.readOnly`).

## Local development

Prerequisites: Node ≥ 22, pnpm 12 (`corepack enable`), Docker.

```bash
cp .env.example .env   # fill in secrets (BETTER_AUTH_SECRET, COLLAB_TICKET_SECRET ≥ 32 chars)

# 1. Postgres + Redis + Piston
docker compose -f infra/docker-compose.yml up -d

# 2. Install Piston language runtimes (once per piston_packages volume)
for spec in "javascript 20.11.1" "python 3.9.4" "typescript 5.0.3" "c++ 10.2.0" "java 15.0.2" "go 1.16.2" "rust 1.68.2" "c 10.2.0"; do
  set -- $spec
  curl -s -X POST http://localhost:2000/api/v2/packages -H 'Content-Type: application/json' \
    -d "{\"language\": \"$1\", \"version\": \"$2\"}"
done

# 3. Install, migrate, run
corepack pnpm install
corepack pnpm db:generate
corepack pnpm db:migrate        # creates codehive DB schema (dev)
# test DB (optional, used by the API test suite):
psql postgresql://codehive:codehive@localhost:5432/postgres -c "CREATE DATABASE codehive_test"
DATABASE_URL=postgresql://codehive:codehive@localhost:5432/codehive_test?schema=public corepack pnpm db:migrate

corepack pnpm dev               # contracts build + all apps (web :3000, api :4000, collab :4001)
```

Optional: set `GROQ_API_KEY` to enable AI reviews, and `GITHUB_CLIENT_ID` /
`GITHUB_CLIENT_SECRET` + `NEXT_PUBLIC_GITHUB_AUTH_ENABLED=true` for GitHub sign-in
(the button stays hidden until both are configured).

### Scripts

| Command                   | What                                                        |
| ------------------------- | ----------------------------------------------------------- |
| `corepack pnpm dev`       | Build packages, then run every app in parallel              |
| `corepack pnpm build`     | Build packages + apps                                       |
| `corepack pnpm typecheck` | Typecheck the whole workspace                               |
| `corepack pnpm test`      | Run all test suites (API + collab integration, worker unit) |
| `corepack pnpm db:studio` | Prisma Studio                                               |

## Production (single host)

```bash
cp .env.example .env   # set APP_DOMAIN, ACME_EMAIL, secrets, POSTGRES_PASSWORD…
docker compose -f infra/docker-compose.prod.yml up -d --build
```

Caddy terminates TLS and routes one public origin: `/api/*` and `/socket.io/*` → API,
`/collab*` → Hocuspocus, everything else → web. Only ports 80/443 are published; Postgres, Redis
and Piston stay on the internal network. After the first boot, install Piston runtimes (same loop
as above, port 2000 is not published — run it via `docker compose -f infra/docker-compose.prod.yml exec piston …` network or temporarily publish the port).

`NEXT_PUBLIC_*` URLs are baked into the web image at build time, so rebuild `web` after changing
`APP_DOMAIN`.

## Environment

See [`.env.example`](.env.example) for the full contract. Highlights:

- `BETTER_AUTH_SECRET`, `COLLAB_TICKET_SECRET` — required, ≥ 32 chars.
- `GROQ_API_KEY` — optional; reviews fail with a clear "not configured" message when absent.
- `EXECUTION_RUN_TIMEOUT_MS` / `EXECUTION_COMPILE_TIMEOUT_MS` — must not exceed Piston's
  `PISTON_RUN_TIMEOUT` / `PISTON_COMPILE_TIMEOUT` (5000 / 10000 in compose).
- `NEXT_PUBLIC_GITHUB_AUTH_ENABLED` — must match whether GitHub OAuth credentials are set.

## Testing

```bash
corepack pnpm test   # api integration (auth, room authz matrix, realtime+chat history, queued workflows),
                     # collab integration (ticket auth, read-only viewers, persistence), worker unit tests
corepack pnpm --filter @codehive/web typecheck
corepack pnpm --filter @codehive/web build
```

CI (`.github/workflows/ci.yml`) runs install → migrate (dev + test DBs) → typecheck → tests →
web build against Postgres/Redis services.

## Project structure

```
apps/web        Next.js app (App Router, Tailwind v4, Monaco+Yjs client)
apps/api        Fastify + Socket.IO (Better Auth bridge, rooms, queues)
apps/collab     Hocuspocus/Yjs service
apps/worker     BullMQ processors (Piston executor, Groq reviewer)
packages/db     Prisma schema/migrations
packages/contracts  Shared schemas, DTOs, ticket signing, code hashing
infra           Dev compose, prod compose, Caddyfile
```

## License

MIT
