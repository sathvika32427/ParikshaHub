# ParikshaHub — Solution & Architecture Document

**Implementation Scope:** **Complete Platform (Phases 1–4 Implemented)**

## 1. Architecture Overview

ParikshaHub is structured as **5 isolated logical services**, a stateless **API Gateway**, a fault-injectable **Simulators** host, and a role-based **React + Vite + TypeScript** web application:

1. **Application & Payment Service (`app_payment_schema`)** — Candidate registration & role auth (`scrypt` + HMAC JWT), 3 district preferences, accessibility accommodations, MinIO photo upload + Priority-1 photo updates, controllable `SystemClock`, ₹500 examination fee & waivers, ₹100 objection fee, `SELECT FOR UPDATE` payment initiation, timeout reconciliation (`q.payment-reconcile`), duplicate/delayed callback refunding (`LATE_CAPTURED_DUPLICATE`), and idempotent `ObjectionResolved(UPHELD)` refunds.
2. **Allocation & Admit Card Service (`alloc_admit_schema`)** — Centre/shift capacity counters, pure deterministic two-pass seat allocator (`q.allocation` — Pass 1 accessibility before Pass 2 `(applied_at ASC, applicant_id ASC)`), `NO_OP_IDENTICAL` zero-mutation reruns, zero-disturbance centre cancellation reallocation, `pdf-lib` + `qrcode` MinIO PDF rendering (`q.admit-card` Priority 1 urgent vs Priority 10 bulk), and public QR HMAC verifier (`/api/admit-cards/verify`).
3. **Scanning & Scoring Service (`scan_score_schema`)** — Resumable chunked hub batch uploads, MinIO OMR object storage, corrupt sheet DLQ quarantine (`q.scan-dlq`), unreadable OMR manual transcription queue, out-of-order attendance sync (`FLAGGED_ABSENT`), versioned answer keys (`PROVISIONAL`/`REVISED`/`FINAL`, dropped `+1`, multi-correct, v1→v2 schema upcasting), chunked scoring (`q.scoring`), and exact Page 3 `Decimal.js` z-score normalisation.
4. **Results Service (`results_schema`)** — Completeness-gated merit computation (`normalisedScore DESC, wrongCount ASC, dob ASC, applicantId ASC`), atomic `DRAFT -> PREPARED -> SCHEDULED -> PUBLISHED` clock-gated state machine, isolated read-only Redis-backed `/api/results/me` & `/api/results/merit`, numbered revisions with department `WITHDRAWN_REVISION` diffs, durable `event_archive` (`cg:event-archive`) rebuilds, and cross-service `correlationId` trace explorer.
5. **Notification Service (`notification_schema`)** — Rate-limited SMS (`100/s`) + WhatsApp (`450/s`) delivery workers, `FOR UPDATE` per-channel dedup, 2-minute receipt-timeout silent-drop single WhatsApp fallback, and HMAC-signed department webhooks (`q.dept-webhook`, 25 attempts exponential backoff).

```text
[Web UI :5173] -> [Gateway :8080] -> [5 Service APIs :4001..4005] + [Simulators :4006]
                                              │
          PostgreSQL 16 (5 isolated schemas + roles, outbox_events, job_dispatches)
                                              │ OutboxRelay
                                              ▼
                       Redis 7 (AOF + noeviction)
          ┌── stream:domain-events (Redis Streams Pub/Sub) ──┐
          │                                                  │
          ▼                                                  ▼
[Service Stream Consumers]                       [Results cg:event-archive]
  (processed_events dedup)                        (durable replay log)
          │ JobDispatchRelay
          ▼
    BullMQ Queues (q.*) -> [5 Independent Worker Containers] <-> [MinIO Private Buckets]
```

## 2. Key Architectural Decision Records (ADRs)

* **ADR-001 — Separate Redis Streams vs. BullMQ + Durable `job_dispatches`:** Redis Streams carries cross-service domain facts; BullMQ executes intra-service async jobs. Every service writes domain mutations, `outbox_events`, `processed_events`, and `job_dispatches` inside one PostgreSQL transaction so crashes never lose events or background jobs.
* **ADR-002 — Database-Enforced Schema Isolation:** PostgreSQL initializes 5 schemas and 5 dedicated `svc_*` roles (`init-schemas.sh`, `grant-service-roles.sql`), revoking cross-schema access at the SQL engine level.
* **ADR-003 — Payment Reconciliation Ownership:** Kept inside `app-payment` (`app_payment_schema`) so `fee_obligations`, `payment_attempts`, and `refund_records` lock atomically via `SELECT ... FOR UPDATE`.
* **ADR-004 — Deterministic Two-Pass Allocation & Seat Numbering:** Pass 1 places eligible accessibility-flagged applicants `(applied_at ASC, applicant_id ASC)`; Pass 2 places remaining eligible applicants, preferring upper seats `[(ground_floor_capacity+1)..total_capacity]` first before claiming unused ground-floor seats. Partial unique indexes enforce single active seat per applicant and shift seat uniqueness.
* **ADR-005 — Exact Page 3 Normalisation Formula:** `round_2(((raw - shift_mean) / shift_sd) * overall_sd + overall_mean)` via `Decimal.js` half-up rounding, with `shift_sd == 0` guarded to `round_2(overall_mean)`.
* **ADR-006 — Notification Throughput Reconciliation:** 900,000 notifications in 30 minutes require `500/s` sustained. At `100/s` SMS + `450/s` WhatsApp (`162,000` SMS in `0..1,620s`, `738,000` primary WA + `3,240` 2%-drop fallbacks after `120s` timeout), combined delivery finishes at `t = 1,740.53s` (`29m 0.53s`). Any configuration with `R_sms + R_wa < 502/s` fails validation or SLAs cleanly.

## 3. Implementation & Honest Verification Matrix

| Component / Scenarios | Code Status | Offline Verified (Sandbox) | Live Docker Verification (Host Required) |
|---|---|---|---|
| Monorepo, Docker Compose, 5 Prisma Schemas + `0002_*` Migrations | **Implemented** | Prisma validate & generate, Config consistency tests | `docker compose up --build -d`, `npm run prisma:migrate` |
| Shared SDK (Outbox, JobDispatch, StreamConsumer, Upcaster, Clock, HMAC, Auth, Normalisation) | **Implemented** | Unit & contract tests (`unit-shared-core`, `messaging-relays`) | `npm run test:infra` |
| Scenarios 1–6 (Payments, Waivers, Two-Pass Allocation, Centre Cancel, Photo Priority-1, PDF/QR) | **Implemented** | Pure domain + 60-trial randomized fuzz tests (`tests/domain/`) | `npm run scenario -- --seed=20260401` |
| Scenarios 7–18 (Chunked OMR, DLQ, Attendance Sync, Objections/Refunds, Z-Score, Clock Gate, Revisions, Fallback, Rebuild) | **Implemented** | Pure scoring/merit/upcaster unit & fuzz tests | `npm run scenario -- --seed=20260401`, `npm run load-test` |
| Multi-Role Web Portal (7 Roles + Public Merit + QR Verifier + `/admin/system-health`) | **Implemented** | `tsc --noEmit` + `vite build` | Open `http://localhost:5173` against live Gateway |
