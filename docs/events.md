# ParikshaHub — Event & Queue Catalogue

## 1. Messaging Infrastructure

* **Domain Event Bus:** Redis Streams key `stream:domain-events` (`MAXLEN ~ 500000`)
* **Dead-Letter Stream:** Redis Streams key `stream:domain-events-dlq` (routed after `5` failed deliveries or malformed/un-upcastable envelopes)
* **Transactional Outbox:** Each service writes to `<schema>.outbox_events` inside the domain transaction; `OutboxRelay` claims with `FOR UPDATE SKIP LOCKED` and publishes to Redis Streams.
* **Consumer Idempotency:** Each `RedisStreamConsumer` inserts `(event_id, consumer_group)` into `<schema>.processed_events` (`ON CONFLICT DO NOTHING`) inside the target transaction before executing handlers.
* **Stalled Delivery Recovery:** `XAUTOCLAIM` reclaims messages idle `> 15,000ms` (`DISPATCH_STALE_MS`).
* **Durable Job Dispatch:** Each service writes background job intents to `<schema>.job_dispatches` (`UNIQUE(job_id)`) in the same DB transaction; `JobDispatchRelay` enqueues onto BullMQ idempotently.

### Standard Event Envelope (`DomainEventEnvelopeSchema`)

```json
{
  "eventId": "0193a8b2-4c10-7def-9123-456789abcdef",
  "eventType": "AnswerKeyVersionPublished",
  "schemaVersion": 2,
  "aggregateType": "AnswerKey",
  "aggregateId": "shift-1-v2",
  "aggregateSeq": 2,
  "correlationId": "corr-998811",
  "causationId": "evt-998800",
  "occurredAt": "2026-12-06T14:30:00.000Z",
  "payload": {}
}
```

## 2. Active BullMQ Queues

| Queue Name | Owner Service | Rate Limit / Priority | Job ID Pattern |
|---|---|---|---|
| `q.payment-reconcile` | `app-payment` | Exponential backoff | `pay-reconcile_<attemptId>` |
| `q.allocation` | `alloc-admit` | Serialized run | `alloc_<runId>` |
| `q.admit-card` | `alloc-admit` | Priority (`1` urgent photo/cancel, `10` bulk) | `admit_<applicantId>_v<ver>` |
| `q.scan-ingest` / `q.scan-dlq` | `scan-score` | DLQ isolation | `scan_<sheetId>` |
| `q.scoring` | `scan-score` | Chunked batch | `score_s<shift>_k<key>_c<chunk>` |
| `q.results-build` | `results` | Concurrency `1` | `results-build_rev<rev>` |
| `q.notif-sms` | `notification` | `SMS_TPS_LIMIT` (`100/s`) | `notif-sms_<intentId>` |
| `q.notif-whatsapp` | `notification` | `WA_TPS_LIMIT` (`450/s`) | `notif-wa_<intentId>` |
| `q.dept-webhook` | `notification` | `25` attempts exponential backoff | `dept-wh_<deliveryId>` |

## 3. Wired Domain Event Contracts

| Event | Version | Producer | Active Consumer Groups | Idempotency Key |
|---|---|---|---|---|
| `ApplicationSubmitted` | `v1` | `app-payment` | `cg:alloc-admit`, `cg:results`, `cg:notif`, `cg:event-archive` | `eventId` |
| `ExamFeePaid` | `v1` | `app-payment` | `cg:alloc-admit`, `cg:event-archive` | `eventId` |
| `CandidatePhotoUpdated` | `v1` | `app-payment` | `cg:alloc-admit`, `cg:event-archive` | `eventId` |
| `SeatAllocated` / `SeatReallocated` | `v1` | `alloc-admit` | `cg:scan-score`, `cg:notif`, `cg:event-archive` | `eventId` |
| `AdmitCardIssued` | `v1` | `alloc-admit` | `cg:notif`, `cg:event-archive` | `eventId` |
| `ObjectionResolved` | `v1` | `scan-score` | `cg:app-pay`, `cg:event-archive` | `eventId` |
| `AnswerKeyVersionPublished` | `v1 / v2` | `scan-score` | `cg:event-archive` (upcasted v1→v2 cleanly) | `(shiftId, versionNo)` |
| `NormalisationComputed` | `v1` | `scan-score` | `cg:results`, `cg:event-archive` | `(normVersionId, shiftId)` |
| `ResultScheduled` | `v1` | `results` | `cg:event-archive` (zero candidate notifications) | `(revisionNumber)` |
| `ResultPublished` | `v1` | `results` | `cg:notif`, `cg:event-archive` | `(revisionNumber)` |
| `ResultRevisionPublished` | `v1` | `results` | `cg:notif`, `cg:event-archive` | `(revisionNumber)` |

## 4. Department Webhook HMAC Signing

Notification Service signs webhook bodies with `X-Pariksha-Timestamp` (epoch seconds) and `X-Pariksha-Signature: sha256=<hex>`, where `<hex> = HMAC-SHA256(DEPT_WEBHOOK_HMAC_SECRET, "${timestamp}.${rawBody}")`. Departments verify using constant-time comparison (`verifyDepartmentWebhook`).
