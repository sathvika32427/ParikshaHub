# ParikshaHub — Operations & Incident Runbook

## 1. Independent Worker Scaling & Crash Recovery

Each domain service separates its HTTP API from its asynchronous worker container (`*-worker`), sharing only its dedicated PostgreSQL schema and Redis:

```powershell
# Scale Admit Card & Allocation workers during peak window
docker compose up -d --scale alloc-admit-worker=3 --scale notification-worker=2

# Simulate sudden crash and verify outbox / job_dispatch / XAUTOCLAIM recovery
docker compose kill -s SIGKILL alloc-admit-worker
docker compose start alloc-admit-worker
```

## 2. Fault Handling Procedures

### Payment Gateway Timeouts / Duplicate Callbacks
1. `q.payment-reconcile` automatically polls `/sim/payment/orders/:orderId/status` for stuck `INITIATED` or `PENDING_RECONCILE` attempts.
2. Finance Officers can trigger batch sweep via `POST /api/payments/finance/reconcile-pending` or the `/finance` console.
3. Delayed duplicate callbacks arriving after `fee_obligations.status = 'PAID'` are logged as `LATE_CAPTURED_DUPLICATE` and trigger an automatic idempotent refund (`refund_dup_<attemptId>`).

### Emergency Exam Centre Cancellation (Scenario 3)
1. Administrator navigates to `/admin/centres` and clicks **Cancel & Reallocate** (`POST /api/admin/centres/:centreId/cancel`).
2. Active seat assignments for unaffected centres are locked untouched (`FOR UPDATE`); only displaced applicants are reassigned into open slots across shifts and queued with `priority: 1`.
3. Displaced admit card versions and old QR tokens are atomically marked `REVOKED`.

### SMS Silent Drop Fallback (Scenario 17)
* `notification-worker` polls SMS vendor receipt statuses past `SMS_RECEIPT_TIMEOUT_MS` (`120000` default).
* Unconfirmed/silent-dropped SMS messages automatically enqueue a single deduplicated WhatsApp fallback job (`WA_<intentId>`).
* Manual trigger available via `POST /api/admin/notifications/reconcile-receipts` or `/admin/clock-faults`.

### Department Webhook Outages
* Failed department webhooks (`503`) retry up to `25` times with exponential backoff on `q.dept-webhook`.
* Once the department endpoint recovers (`departmentEndpointDown = false`), pending/retrying deliveries complete with valid `X-Pariksha-Signature` HMAC headers. Manual trigger: `POST /api/admin/notifications/retry-dept-webhooks`.

### Disaster Recovery — Rebuild Merit From Durable Archive (Scenario 18)
* `results_schema.event_archive` retains every `stream:domain-events` record ordered by `stream_seq`.
* `POST /api/admin/results/delete-and-rebuild` clears derived `merit_entries` & `department_selections`, resets projections from archived events, and recomputes identical checksums across every revision.
