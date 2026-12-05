# ParikshaHub

Complete recruitment examination management platform for the **Saptagiri State Recruitment Board (SSRB-2026)**, built with 5 isolated event-driven services, PostgreSQL 16 (5 schemas & dedicated roles), Redis 7 (Streams + BullMQ, AOF + `noeviction`), MinIO private buckets, an API Gateway, fault-injectable external simulators, and a multi-role React + TypeScript portal.

---

## Quick Start on Windows (Docker Desktop + PowerShell)

### One-Command Bootstrap (Recommended)

Run from the repository root in **PowerShell 5.1+ or PowerShell 7+** (after starting Docker Desktop in Linux containers mode):

```powershell
powershell -ExecutionPolicy Bypass -File scripts/bootstrap-windows.ps1
```

The bootstrap script automatically:
1. Verifies `node >= 20`, `npm`, `docker`, `docker compose` v2, and an active Linux-mode Docker Desktop engine.
2. Verifies LF line endings on bind-mounted `.sh`/`.sql` files and preserves your existing `.env` (or generates a fresh untracked UTF-8 no-BOM `.env` with random secrets, without printing secret values).
3. Installs dependencies if needed, validates/generates all 5 Prisma clients, and starts the full Compose stack preserving existing volumes.
4. Waits for `pariksha-minio-init`, `pariksha-migrate`, `/health/ready` on all 6 upstreams, and the Web UI (`http://localhost:5173`).
5. Runs `npm run prisma:migrate`, `npm run seed`, offline domain/config tests, `npm run test:infra`, and `npm run scenario -- --seed=20260401`, printing a PASS/FAIL summary.

Optional flags:
- `-SkipBuild` — start containers without rebuilding Docker images.
- `-SkipTests` — bring up the healthy seeded stack and skip test execution.
- `-Reset` — **explicit destructive reset** (`docker compose down -v --remove-orphans`) before starting fresh; omitted by default so local data is preserved.

---

## Starting, Stopping, Inspecting & Resetting the Stack

```powershell
# Start or restart the stack (preserves PostgreSQL, Redis, and MinIO volumes)
docker compose up -d

# Rebuild images after local code/dependency edits (preserves volumes)
docker compose up --build -d

# Stop containers without deleting database, Redis, or MinIO data
docker compose down

# Inspect container health, gateway readiness, and logs
docker compose ps
Invoke-RestMethod http://localhost:8080/health/ready | ConvertTo-Json -Depth 5
docker compose logs --tail=100 gateway app-payment-api app-payment-worker

# Destructive clean reset (deletes .env state ONLY if you also remove .env manually; deletes Docker volumes)
docker compose down -v --remove-orphans
```

Open **`http://localhost:5173`** in your browser. Use **Development Role Quick-Sign-In** at `/login` to explore all 7 role workspaces (`Candidate`, `Administrator`, `Scanning Operator`, `Evaluator`, `Finance Officer`, `Department`, `Helpdesk`) or inspect `/admin/system-health` and `/verify-qr`.

---

## Manual Verification, Scenario Runner & Load Test Commands

If running host Node/Vitest commands manually in a fresh PowerShell session, load `.env` into the process environment first:

```powershell
Get-Content .env | Where-Object { $_ -and $_ -notmatch '^\s*#' } | ForEach-Object {
  $k, $v = $_ -split '=', 2
  [Environment]::SetEnvironmentVariable($k.Trim(), $v.Trim().Trim('"'), 'Process')
}

# Offline domain unit, invariant fuzz (60+ trials), and config consistency suites
npm run prisma:validate
npm run test:unit
npx vitest run tests/infra/config-consistency.test.ts tests/infra/unit-shared-core.test.ts tests/infra/messaging-relays.test.ts

# Live Docker infrastructure, migrations, seeding & end-to-end verification (requires running stack)
npm run prisma:migrate
npm run seed
npm run test:infra
npm run scenario -- --seed=20260401

# Scaled concurrent result lookup latency benchmark (10..150 concurrent workers)
npm run load-test
```

> **Verification Transparency:** Unit tests, randomized allocation/scoring/merit invariant fuzz tests, configuration consistency checks, TypeScript typechecking (`npm run lint`), and Vite production build (`npm run build`) run and pass directly in the local workspace. Live container integration (`npm run test:infra`), `npm run seed`, `npm run scenario`, and `npm run load-test` require a running Docker Desktop daemon with PostgreSQL 16, Redis 7, and MinIO.

---

## Documentation Index

| Document | Purpose |
|---|---|
| [`docs/solution.md`](docs/solution.md) | Requirements, ADRs (Page 3 normalisation, two-pass allocation, throughput math), and verification matrix |
| [`docs/events.md`](docs/events.md) | Event envelope, transactional outbox, Redis Streams, `job_dispatches`, BullMQ policies, webhook HMAC |
| [`docs/openapi.yaml`](docs/openapi.yaml) | Complete OpenAPI 3.1 API Gateway contract |
| [`docs/operations.md`](docs/operations.md) | Worker scaling, crash recovery, fault injection & incident runbook |
