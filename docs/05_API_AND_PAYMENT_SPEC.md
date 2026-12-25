# Exit_Pass — API & Payment Integration Specification

**Status:** APPROVED  
**Protocol:** REST / JSON over HTTPS (`application/json`; AI Tutor uses `text/event-stream` SSE)  
**Timezone:** All request/response timestamps are ISO-8601 UTC (`Z`).  
**Currency:** All monetary amounts are integer minor units (`Int`, santim) in `ETB`.

---

## 1. API Endpoint Specification

### 1.1 Auth & Profile
> *Note for v1.0 MVP:* `GET /v1/me/export`, `POST /v1/me/erasure-request`, `/.well-known/assetlinks.json`, and `/delete-account` are **deferred to v2.0** (Play Store TWA launch). Implement the auth, profile, and verification endpoints listed below in v1.0 MVP.

| Method | Path | Auth | Request | Response | Error Codes | Idempotency | Rate Limit | DB Tables |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `POST` | `/v1/auth/otp/request` | Public | `{ phone: string, email?: string, purpose?: "signup"\|"signup_phone"\|"recover"\|"delete", consentAccepted: boolean }` | `202 { challengeId, expiresAt, resendAfterSec, channel, destinationHint }` | `400`, `403`, `409`, `429` | Signup first emails a code; `signup_phone` sends SMS only after email verification. `recover` sends strictly to stored `User.email`. Cooldown is per phone and channel | 3/15m per phone, 10/15m per IP | `otp_challenges`, `users`, `phone_identities` |
| `POST` | `/v1/auth/otp/verify-email` | Public | `{ challengeId, code }` | `200 { verified: true }` | `400`, `401`, `423`, `429` | Single-use email signup challenge; does not create an account or session | 5 attempts/challenge | `otp_challenges` |
| `POST` | `/v1/auth/otp/verify` | Public | `{ challengeId, code, deviceFingerprint, platformLabel, password?, transferDevice? }` | `200 { accessToken, refreshToken, user }` | `400`, `401`, `403`, `423`, `429` | Signup account is created only after verified email and SMS challenges; learners enforce 1 active device + 30-day cooldown (`SUPER_ADMIN`/`OPS_ADMIN` exempt) | 5 attempts/challenge | `otp_challenges`, `users`, `phone_identities`, `devices`, `sessions`, `offline_pack_leases` |
| `POST` | `/v1/auth/login` | Public | `{ phone, password, deviceFingerprint, platformLabel }` | `200 { accessToken, refreshToken, user }` | `400`, `401`, `403`, `429` | Bound strictly to existing single active `Device` for `LEARNER` (`SUPER_ADMIN`/`OPS_ADMIN` exempt) | 5/15m per phone, 20/15m per IP | `users`, `phone_identities`, `devices`, `sessions` |
| `POST` | `/v1/auth/refresh` | Refresh Token | `{ refreshToken, deviceFingerprint }` | `200 { accessToken, refreshToken }` | `401`, `403` | Token rotation; replay revokes family | 20/min per IP | `sessions`, `devices` |
| `POST` | `/v1/auth/logout` | Bearer JWT | `{ refreshToken }` | `204` | `401` | Idempotent revoke | 20/min | `sessions` |
| `PATCH` | `/v1/me/profile` | Bearer JWT | `{ displayName?, email?, disciplineId?, institutionId?, dataSaverPref? }` | `200 { user }` | `400`, `401`, `404`, `409` | Idempotent PUT/PATCH | 30/min | `users`, `disciplines`, `institutions` |
| `GET` | `/v1/me/export` | Bearer JWT | Query: none | `200 { exportedAt, profile, attempts, orders }` | `401`, `429` | Safe GET | 2/day per user | `users`, `phone_identities`, `attempts`, `orders`, `entitlements` |
| `POST` | `/v1/me/erasure-request` | Bearer JWT | `{ confirmationPhone: string }` | `202 { ticketId, status }` | `400`, `401` | Open ticket deduplicated | 1/day per user | `users`, `phone_identities`, `support_tickets`, `audit_logs` |

*Public Web Routes Required for Google Play TWA (`FR-028`, `FR-029`):*
- `GET /.well-known/assetlinks.json` (static CDN/web): Digital Asset Links JSON mapping Play App Signing SHA-256 fingerprint for full-screen TWA verification.
- `GET /delete-account` (standalone web route in `apps/web`): Uninstalled-user account & data deletion flow backed by OTP auth + `POST /v1/me/erasure-request`.
- *Play Store Companion Mode (`OQ-15` Option A):* When running inside the Play Store TWA, in-app digital pass checkout (`POST /v1/orders`, `POST /v1/payments/chapa/initialize`) and external purchase links are hidden/suppressed; TWA users can try one timed mock and one full mock in Practice Mode for free, redeem Seat Codes (`POST /v1/seats/redeem`), or use passes purchased via Chapa on the standalone mobile web browser.

### 1.2 Catalog
| Method | Path | Auth | Request | Response | Error Codes | Idempotency | Rate Limit | DB Tables |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `GET` | `/v1/catalog/disciplines` | Public | Query: `launchedOnly=true` | `200 { disciplines[] }` | `400` | Safe GET | 60/min | `disciplines` |
| `GET` | `/v1/catalog/institutions` | Public | Query: `type?` | `200 { institutions[] }` | `400` | Safe GET | 60/min | `institutions` |
| `GET` | `/v1/catalog/products` | Public | Query: `disciplineId?` | `200 { products[], sittings[] }` (server ETB minor price) | `400` | Safe GET | 60/min | `products`, `price_versions`, `exam_sittings` |

### 1.3 Orders & Payments
| Method | Path | Auth | Request | Response | Error Codes | Idempotency | Rate Limit | DB Tables |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `POST` | `/v1/orders` | Bearer JWT | Header: `Idempotency-Key`; Body: `{ productId, quantity=1 }` | `201 { orderId, status: "PENDING", totalAmountMinor, currency: "ETB", expiresAt }` | `400`, `401`, `403` (`NO_EXAMS_AVAILABLE`), `404`, `409` | Unique `idempotency_key` returns original order; no order is created if the user's department has no published mock exams | 10/hr per user | `users`, `products`, `price_versions`, `orders`, `mock_exams` |
| `GET` | `/v1/orders/:orderId` | Bearer JWT (Owner) | Path: `orderId` | `200 { orderId, status, totalAmountMinor, entitlementStatus?, paidAt? }` | `401`, `403`, `404` | Safe GET (used for polling) | 60/min per user | `orders`, `payments`, `entitlements` |
| `GET` | `/v1/orders/me` | Bearer JWT | Query: `limit, cursor` | `200 { orders[] }` | `401` | Safe GET | 30/min | `orders`, `payments` |
| `POST` | `/v1/payments/chapa/initialize` | Bearer JWT (Owner) | `{ orderId, returnUrl }` | `200 { txRef, checkoutUrl, paymentStatus }` | `400`, `401`, `403`, `409`, `504` | Reuses active `INITIATED` payment for same `orderId` if valid | 10/hr per user | `orders`, `payments`, `users`, `phone_identities` |
| `POST` | `/v1/payments/chapa/webhook` | Chapa HMAC Header | Raw JSON webhook payload | `200 { received: true }` (only after raw DB insert) | `400`, `401`, `500` | Persists raw `PaymentEvent`; unique `tx_ref` + guarded `PENDING` transition | 120/min | `payment_events`, `payments`, `orders`, `entitlements`, `group_purchases`, `seat_codes` |

### 1.4 Entitlements
| Method | Path | Auth | Request | Response | Error Codes | Idempotency | Rate Limit | DB Tables |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `GET` | `/v1/entitlements/me` | Bearer JWT | Query: none | `200 { active[], expired[], freeMocksRemaining, freeTutorRemaining }` | `401` | Evaluates expiry vs `NOW()` before response | 60/min | `entitlements`, `exam_sittings`, `users` |

### 1.5 Exams & Attempts
| Method | Path | Auth | Request | Response | Error Codes | Idempotency | Rate Limit | DB Tables |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `GET` | `/v1/exams/mocks` | Bearer JWT | Query: `disciplineId` | `200 { mocks[], freeMocksRemaining }` | `401`, `404` | Safe GET | 30/min | `mock_exams`, `users`, `entitlements` |
| `POST` | `/v1/exams/attempts` | Bearer JWT | `{ mockExamId?, mode: "TIMED"|"TUTOR", blueprintModuleId?, questionLimit? }` *(topic practice uses `TUTOR` + `blueprintModuleId`)* | `201 { attemptId, startedAt, expiresAt, mode }` | `401`, `403 ENTITLEMENT_REQUIRED`, `404` | Active attempt guard or new attempt | 15/hr per user | `attempts`, `mock_exams`, `users`, `entitlements` |
| `GET` | `/v1/exams/attempts/:attemptId/items` | Bearer JWT (Owner) | Query: `offset, limit` | `200 { items[] }` (no `isCorrect`, no `Explanation` if `TIMED`) | `401`, `403`, `404` | Safe GET | 60/min | `attempts`, `mock_exam_items`, `questions`, `question_options` |
| `PUT` | `/v1/exams/attempts/:attemptId/responses` | Bearer JWT (Owner) | `{ responses: [{ questionId, selectedOptionId, isFlagged, timeSpentSeconds }] }` | `200 { savedCount, serverTime }` | `401`, `403`, `409 ATTEMPT_LOCKED` | Upsert on `(attempt_id, question_id)` | 60/min | `attempts`, `attempt_responses`, `question_options` |
| `POST` | `/v1/exams/attempts/:attemptId/submit` | Bearer JWT (Owner) | `{}` | `200 { attemptId, status, scoreCorrect, scoreTotal, scorePercent, passMarkPercent, passed }` | `401`, `403`, `404` | Guarded `WHERE status = 'IN_PROGRESS'`; repeat returns `200` | 10/min | `attempts`, `attempt_responses`, `question_options`, `mastery_snapshots`, `users` |
| `GET` | `/v1/exams/attempts/:attemptId/result` | Bearer JWT (Owner) | Path: `attemptId` | `200 { attempt, passed, passMarkPercent, moduleBreakdown[], itemsWithRationales[] }` *(includes `isCorrect`, `selectedOptionId`, `correctOptionId` per item)* | `401`, `403`, `409 NOT_SUBMITTED` | Safe GET | 30/min | `attempts`, `attempt_responses`, `questions`, `explanations`, `blueprint_modules` |

### 1.6 Offline Sync & Dorm Mode Packs
| Method | Path | Auth | Request | Response | Error Codes | Idempotency | Rate Limit | DB Tables |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `GET` | `/v1/offline/packs` | Bearer JWT (Active Pass) | Query: `disciplineId` | `200 { packs: [{ packId, packVersion, sizeBytes, sha256Checksum, downloadUrl }] }` | `401`, `403 ENTITLEMENT_REQUIRED` | Safe GET | 10/hr | `offline_packs`, `entitlements` |
| `POST` | `/v1/offline/packs/:packId/lease` | Bearer JWT (Active Pass) | `{ deviceId }` | `200 { leaseId, wrappedCek, expiresAt, serverUtc, entitlementValidUntil }` | `401`, `403 ENTITLEMENT_REQUIRED`, `404` | Bounded lease per device | 5/24h per user | `offline_packs`, `offline_pack_leases`, `entitlements`, `devices` |
| `POST` | `/v1/sync/attempts` | Bearer JWT | `{ deviceId, events: [{ clientEventId, attemptId, eventType, payload, clientOccurredAt }] }` | `200 { ackedIds[], rejected: [{ id, reason }] }` | `400`, `401`, `403` | Unique `(device_id, client_event_id)` deduplication | 30/hr per device | `attempt_events`, `attempts`, `attempt_responses`, `mastery_snapshots`, `entitlements`, `devices` |

### 1.7 Readiness & AI Tutor *(AI Tutor Deferred to v2.0)*
> *Note for v1.0 MVP:* Implement `GET /v1/readiness/me` ONLY. `GET /v1/tutor/quota` and `POST /v1/tutor/sessions/:questionId/messages` are **deferred to v2.0** (do not implement in MVP).

| Method | Path | Auth | Request | Response | Error Codes | Idempotency | Rate Limit | DB Tables |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `GET` | `/v1/readiness/me` | Bearer JWT | Query: `disciplineId` | `200 { band, topWeakModules[3], methodSummary, includesOffline, computedAt }` (no numeric pass probability per `BR-008`) | `401`, `404` | Safe GET | 30/min | `readiness_reports`, `mastery_snapshots`, `blueprints`, `blueprint_modules` |
| `GET` | `/v1/tutor/quota` | Bearer JWT | Query: none | `200 { remainingTodayOrLifetime, dailyLimit, isPaidPass }` | `401` | Safe GET | 60/min | `users`, `entitlements`, `tutor_usage_ledger`, `products` |
| `POST` | `/v1/tutor/sessions/:questionId/messages` | Bearer JWT | `{ prompt?: string, includeAmharic: boolean }` | `200` SSE stream (`token`, `done`, `error`) | `401`, `403 QUOTA_EXCEEDED`, `404`, `504` | Creates `TutorSession` + `TutorUsageLedger` row per request | 15/hr free, 30/day paid | `questions`, `explanations`, `tutor_sessions`, `tutor_usage_ledger`, `users`, `entitlements` |

### 1.8 Seats & Group Purchases *(Deferred to v2.0 — Do Not Implement in MVP)*
| Method | Path | Auth | Request | Response | Error Codes | Idempotency | Rate Limit | DB Tables |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `POST` | `/v1/seats/group-orders` | Bearer JWT | Header: `Idempotency-Key`; Body: `{ productId, disciplineId, organizationName, seatCount, labels?[] }` | `201 { orderId, groupPurchaseId, totalAmountMinor, currency: "ETB" }` | `400 MAX_SEATS_EXCEEDED`, `401`, `404` | Unique `idempotency_key` | 5/hr per user | `orders`, `group_purchases`, `products`, `price_versions` |
| `GET` | `/v1/seats/group-orders/:groupPurchaseId` | Bearer JWT (Buyer) | Path: `groupPurchaseId` | `200 { groupPurchase, seats: [{ id, codeHint, status, assignedLabel, redeemedAt }] }` | `401`, `403`, `404` | Safe GET | 30/min | `group_purchases`, `seat_codes`, `seat_redemptions` |
| `POST` | `/v1/seats/redeem` | Bearer JWT | `{ code: string }` | `200 { entitlementId, validFrom, validUntil, examSittingId }` | `400`, `401`, `403 SEAT_REVOKED`, `404`, `409 SEAT_ALREADY_REDEEMED` | `SELECT ... FOR UPDATE` on `seat_codes` | 5/hr per user | `seat_codes`, `seat_redemptions`, `entitlements`, `exam_sittings` |

### 1.9 Support Tickets *(Deferred to v2.0 — Do Not Implement in MVP)*
| Method | Path | Auth | Request | Response | Error Codes | Idempotency | Rate Limit | DB Tables |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `POST` | `/v1/support/tickets` | Bearer JWT | `{ orderId?, category, subject, description }` | `201 { ticketId, status: "OPEN" }` | `400`, `401` | Standard POST | 5/hr per user | `support_tickets`, `orders` |
| `GET` | `/v1/support/tickets/me` | Bearer JWT | Query: none | `200 { tickets[] }` | `401` | Safe GET | 30/min | `support_tickets` |

### 1.10 Admin Console *(Single-Operator MVP: `SUPER_ADMIN` / `OPS_ADMIN`)*
> *Note for v1.0 MVP:* The founder operates the platform solo. All active v1.0 admin routes require `OPS_ADMIN` or `SUPER_ADMIN` (no separate `CONTENT_AUTHOR` / `CONTENT_REVIEWER` / `SELF_REVIEW_FORBIDDEN` gate in MVP). Routes `reviews`, `refunds`, `seats/revoke`, and `support/tickets` are **deferred to v2.0**.

| Method | Path | Auth | Request | Response | Error Codes | Idempotency | Rate Limit | DB Tables |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `POST` | `/v1/admin/questions` | `OPS_ADMIN`+ | `{ disciplineId, blueprintModuleId, stemMarkdown, options[], explanation, provenanceNote, licenceStatus, publishNow? }` | `201 { questionId, reviewStatus }` | `400`, `401`, `403` | Standard POST | 60/min | `questions`, `question_options`, `explanations`, `audit_logs` |
| `PATCH` | `/v1/admin/questions/:questionId` | `OPS_ADMIN`+ | Partial question/explanation update | `200 { question }` | `400`, `403`, `404` | Standard PATCH | 60/min | `questions`, `question_options`, `explanations`, `audit_logs` |
| `POST` | `/v1/admin/questions/:questionId/reviews` *(v2.0)* | `CONTENT_REVIEWER`+ | `{ decision: "APPROVED"|"CHANGES_REQUESTED"|"REJECTED", notes? }` | `201 { reviewId, questionStatus }` | `400`, `403 SELF_REVIEW_FORBIDDEN`, `404` | Standard POST | 60/min | `content_reviews`, `questions`, `audit_logs` |
| `POST` | `/v1/admin/questions/:questionId/publish` | `OPS_ADMIN`+ | `{}` | `200 { questionId, reviewStatus: "PUBLISHED", publishedAt }` | `403`, `400` | Idempotent if published | 30/min | `questions`, `explanations`, `audit_logs` |
| `POST` | `/v1/admin/offline-packs/build` | `OPS_ADMIN`+ | `{ disciplineId }` | `202 { jobId, disciplineId }` | `403`, `404` | Enqueues `pg-boss` job or builds pack | 10/hr | `offline_packs`, `questions`, `audit_logs` |
| `POST` | `/v1/admin/pricing` | `OPS_ADMIN`+ | `{ productId, amountMinor, taxMinor, isTaxInclusive, effectiveFrom }` | `201 { priceVersionId }` | `400`, `403`, `404` | Standard POST | 20/min | `price_versions`, `products`, `audit_logs` |
| `POST` | `/v1/admin/sittings` | `OPS_ADMIN`+ | `{ code, label, examWindowStart, examWindowEnd, passValidFrom, passValidUntil, passMarkPercent }` | `201 { sittingId }` | `400`, `403`, `409` | Unique `code` | 20/min | `exam_sittings`, `audit_logs` |
| `GET` | `/v1/admin/orders/:orderId` | `OPS_ADMIN`+ | Path: `orderId` | `200 { order, payments[], paymentEvents[], entitlements[], refunds[] }` | `403`, `404` | Safe GET | 60/min | `orders`, `payments`, `payment_events`, `entitlements`, `refunds` |
| `POST` | `/v1/admin/orders/:orderId/reverify` | `OPS_ADMIN`+ | `{}` | `200 { orderStatus, paymentStatus, verifiedAt }` | `403`, `404`, `504` | Calls Chapa verify idempotently | 20/min | `orders`, `payments`, `entitlements`, `audit_logs` |
| `POST` | `/v1/admin/refunds` *(v2.0)* | `OPS_ADMIN`+ | `{ orderId, refundAmountMinor, reason }` | `200 { refundId, status, orderStatus: "REFUNDED" }` | `400`, `403`, `404`, `409` | Checks existing completed refund | 10/min | `refunds`, `orders`, `payments`, `entitlements`, `offline_pack_leases`, `audit_logs` |
| `POST` | `/v1/admin/seats/:seatCodeId/revoke` *(v2.0)* | `OPS_ADMIN`+ | `{ reason }` | `200 { seatCodeId, status: "REVOKED" }` | `403`, `404` | Idempotent revoke | 30/min | `seat_codes`, `seat_redemptions`, `entitlements`, `audit_logs` |
| `PATCH` | `/v1/admin/support/tickets/:ticketId` *(v2.0)* | `OPS_ADMIN`+ | `{ status, resolution? }` | `200 { ticket }` | `400`, `403`, `404` | Standard PATCH | 60/min | `support_tickets`, `audit_logs` |

### 1.11 Candidate v1.1 Routes *(Excluded from v1 Implementation Unless Approved)*
- `POST /v1/v1_1/sponsor-orders` (`J-14`, `OQ-14`): Diaspora sponsor-a-student checkout using Chapa international/FX channel (`v1.1 unless approved`).

---

## 2. Chapa Payment & Verification Sequence

```mermaid
sequenceDiagram
  autonumber
  actor Student
  participant Web as PWA Client
  participant API as Fastify API
  participant DB as PostgreSQL 16
  participant Chapa as Chapa API (api.chapa.co/v1)

  Student->>Web: Tap "Buy Season Pass"
  Web->>API: POST /v1/orders (Idempotency-Key)
  API->>DB: Lookup PriceVersion.amount_minor (server-side) & insert Order (PENDING)
  API-->>Web: 201 { orderId, totalAmountMinor }

  Web->>API: POST /v1/payments/chapa/initialize { orderId }
  API->>DB: Generate unique tx_ref & insert Payment (INITIATED)
  API->>Chapa: POST /v1/transaction/initialize (tx_ref, amount, ETB)
  Chapa-->>API: { checkout_url }
  API-->>Web: 200 { txRef, checkoutUrl }
  Web->>Chapa: Redirect / inline checkout (Telebirr / CBE Birr)
  Student->>Chapa: Authorizes ETB payment

  Chapa-->>Web: Redirect to /checkout/status (untrusted)
  Web->>API: Poll GET /v1/orders/:orderId (UI shows pending-payment)

  Chapa->>API: POST /v1/payments/chapa/webhook (x-chapa-signature / Chapa-Signature)
  API->>DB: Persist raw PaymentEvent (headers, body, signature_valid)
  API-->>Chapa: 200 OK (after raw event stored & signature valid)

  API->>Chapa: GET /v1/transaction/verify/{tx_ref}
  Chapa-->>API: 200 { status: "success", tx_ref, amount, currency: "ETB" }
  API->>API: Assert tx_ref match, amount === expected_amount_minor, currency === "ETB"
  API->>DB: BEGIN TX -> Payment=VERIFIED_PAID, Order=PAID, Entitlement=ACTIVE (valid_until from ExamSitting) -> COMMIT

  Web->>API: Poll GET /v1/orders/:orderId
  API-->>Web: 200 { status: "PAID", entitlementStatus: "ACTIVE" }
```

---

## 3. Chapa Host & Webhook Verification Specification

### 3.1 Live API Host Confirmation
- **Target v1 Base URL:** `https://api.chapa.co/v1` (confirmed in official `developer.chapa.co` documentation for `POST /v1/transaction/initialize`, `GET /v1/transaction/verify/<tx_ref>`, and `POST /v1/refund/<tx_ref>`).
- **Alternate Host Observed:** Community and newer Chapa v2 guides reference `https://api.chapa.global/v2` (e.g., v2 refunds/payments). Exit_Pass standardizes on `https://api.chapa.co/v1` for v1 and logs final live-merchant host confirmation + fee schedule in **`OQ-08`** prior to production credentials cutover.

### 3.2 Webhook Signature Headers & Algorithm (`developer.chapa.co`)
Per Chapa's official developer webhook documentation:
- **Headers:** Chapa sends `x-chapa-signature` and/or `Chapa-Signature` (case-insensitive HTTP headers).
- **Algorithm:** `HMAC-SHA256`, hex-encoded lowercase digest, keyed with the merchant's Chapa Webhook Secret Hash (`CHAPA_WEBHOOK_SECRET`).
- **Signed Payload Notes (`OQ-08` live check):**
  - `x-chapa-signature` is documented by Chapa as the HMAC-SHA256 of the event JSON payload (`JSON.stringify(req.body)` or raw UTF-8 request body) signed with the secret key.
  - `Chapa-Signature` appears in Chapa documentation alongside `x-chapa-signature` (historically either HMAC of the payload or HMAC of the secret hash itself depending on Chapa dashboard version).
  - **Exit_Pass Hardening Rule:**
    1. Capture the **exact raw request bytes** (`rawBody`) via Fastify before JSON parsing.
    2. Validate presence of `x-chapa-signature` or `Chapa-Signature`; reject `401` if absent.
    3. Compute `expectedRaw = HMAC_SHA256(CHAPA_WEBHOOK_SECRET, rawBody)` (and fallback compare against `JSON.stringify(parsedBody)` only if raw whitespace differs, logging a warning) using **`crypto.timingSafeEqual`** on fixed-length Buffers.
    4. Persist the raw `PaymentEvent` row (`raw_headers_json`, `raw_body_text`, `signature_valid`) **before** returning `200`. Return `200` only after persistence succeeds.
    5. **Defense in Depth (`BR-002`):** Even when the webhook signature is valid, Exit_Pass **never** marks an order paid from the webhook body alone—it immediately executes `GET https://api.chapa.co/v1/transaction/verify/<tx_ref>` over TLS with `Authorization: Bearer <CHAPA_SECRET_KEY>` before mutating `Order` or `Entitlement`.

### 3.3 Deterministic HMAC-SHA256 Test Vector (Verified)
- **Secret (`CHAPA_WEBHOOK_SECRET`):** `test_chapa_webhook_secret_key`
- **Raw UTF-8 Body:** `{"event":"charge.success","tx_ref":"EXITPASS-ORD-0001","status":"success","amount":"500.00","currency":"ETB"}`
- **Expected `x-chapa-signature` (HMAC-SHA256 hex):**  
  `21ec7b7d3bb68d15d237da53c13efbb4228887c7c0fad9ec224d09d17e4b89f2`

---

## 4. Idempotency & Reconciliation Job

### 4.1 Idempotency Controls
- **Order Creation:** Client supplies `Idempotency-Key` header (`UUID`). `orders.idempotency_key` unique constraint ensures retries return the original `PENDING` order without double-charging.
- **Unique `tx_ref`:** `payments.tx_ref` has a strict database `UNIQUE` constraint (`EXITPASS-<short-order-id>-<attempt-seq>`). A `tx_ref` is **never** reused across orders or retry attempts after failure.
- **Guarded Atomic Activation:** Verification runs inside `prisma.$transaction`:
  - `UPDATE payments SET status = 'VERIFIED_PAID' WHERE tx_ref = $1 AND status = 'INITIATED'`
  - `UPDATE orders SET status = 'PAID', paid_at = NOW() WHERE id = $2 AND status = 'PENDING'`
  - `INSERT INTO entitlements (...) VALUES (..., status = 'ACTIVE')` (or activate `SeatCode`s for `GroupPurchase`).
  - Concurrent webhook + polling/reconcile calls hitting `WHERE status = 'INITIATED'` find `0` rows updated and safely no-op without double-granting.

### 4.2 Scheduled Reconciliation Job (`pg-boss`)
- **Schedule:** Runs every **2 minutes** via `pg-boss` worker.
- **Pass 1 (Verify Stale Pending):** Query `orders` with `status = 'PENDING'` and `created_at < NOW() - INTERVAL '5 minutes'` and `expires_at > NOW()`. For each linked `Payment` (`INITIATED`), call `GET /v1/transaction/verify/<tx_ref>`:
  - If Chapa reports `success` and `amount`/`currency` match → execute atomic activation (`BR-002`).
  - If Chapa reports `failed`/`cancelled` → transition `Payment` → `FAILED`, `Order` → `FAILED`.
  - If `amount` or `currency` mismatches → **do not grant access**, flag `Order` → `DISPUTED`, emit critical Ops alert (`payment_amount_mismatch_total`).
- **Pass 2 (Expire Abandoned):** Query `orders` with `status = 'PENDING'` and `expires_at <= NOW()` (24 hours old). Run one final Chapa verify check; if still unpaid/not-found, transition `Order` → `EXPIRED`, `Payment` → `EXPIRED`.

---

## 5. Payment Failure Modes

| Failure Mode | Detection | System Response | User / Ops Outcome |
| --- | --- | --- | --- |
| **Webhook never arrives** | Order stays `PENDING` > 5 min | Reconciliation worker calls Chapa `/transaction/verify/<tx_ref>` | Entitlement granted automatically within minutes; client poll updates to `ACTIVE`. |
| **Chapa verify times out** | HTTP timeout (> 8s) or `5xx` from `api.chapa.co` | Webhook handler logs error; `pg-boss` retries verification with exponential backoff (1m, 2m, 5m, 15m) | No premature failure; student sees `pending-payment` until verified. |
| **Amount or currency mismatch** | `verify.amount_minor !== expected_amount_minor` or `currency !== "ETB"` | Abort activation; mark `Order = DISPUTED`; create `AuditLog` + high-severity Ops alert | Zero unauthorized access; Ops investigates before manual resolution. |
| **Double payment** | User completes two separate orders/payments for the same `ExamSitting` | Second payment verified cleanly; system detects existing `ACTIVE` entitlement or duplicate order | Ops notified / self-service ticket triggers fast `BR-006` duplicate-payment refund. |
| **Provider reports failure after success** | Late webhook reports `failed` on an already `VERIFIED_PAID` payment | Guarded state transition rejects downgrade; logs `PaymentEvent` & alerts Ops for manual Chapa audit | Never silently revokes a paid student without Ops verification. |
| **Refund** | Ops executes `POST /v1/admin/refunds` | Calls Chapa refund API (`POST /v1/refund/<tx_ref>`, `OQ-08`); transitions `Order = REFUNDED`, `Entitlement = REFUNDED`, revokes offline pack leases | Writes `AuditLog`; client wipes cached pack on next sync. |
| **Reused `tx_ref`** | Attempted insert/init with duplicate `tx_ref` | Blocked by `payments.tx_ref` `UNIQUE` constraint + monotonic attempt suffix generator | Prevents Chapa duplicate-reference rejection and cross-order state collision. |
| **Chapa not live yet** | `CHAPA_SECRET_KEY` unset/placeholder, or `PAYMENTS_LAUNCHING_SOON="true"` | `POST /v1/payments/chapa/initialize` returns HTTP `503` with `code: PAYMENT_NOT_LIVE_YET` before reaching Chapa; no payment row is reserved | Web renders "Full Exam Access Opening Soon" notice; no payment is taken; flips to live checkout automatically when a valid `CHAPA_SECRET_KEY` is configured (restart service — no code deploy). |

---

## 6. Payment & Sync Test Plan (Sandbox Only — No Secrets Committed)

All tests use Chapa sandbox tokens (`CHASECK_TEST-*`) injected via CI/local environment variables (never committed) and Chapa's documented sandbox test credentials (card `4242...4242` / `4000...9995`, Telebirr/CBE Birr sandbox test numbers `0900123456`, `0900112233`, `0900881111` verified against live Chapa sandbox docs).

Required automated test suites:
1. **Webhook Signature Unit Tests:** Valid `x-chapa-signature` (using verified vector above), missing header (`401`), tampered body (`401`), timing-safe comparison behavior, raw `PaymentEvent` persisted before `200`.
2. **Idempotent Activation Tests:** Simulate 5 concurrent webhooks + reconciliation worker hitting the same `tx_ref`; assert exactly 1 `Entitlement` row created and `Order = PAID`.
3. **Amount/Currency Tamper Tests:** Mock Chapa verify returning `amount: "10.00"` for a `500.00` order or `currency: "USD"`; assert `Order = DISPUTED` and 0 entitlements created.
4. **Redirect Never Grants Access Test:** Simulate client hitting `/checkout/status?status=success` while DB order is `PENDING`; assert `GET /v1/entitlements/me` returns 0 active entitlements.
5. **Reconciliation Worker Tests:** Order stuck `PENDING` > 5 min recovers via mocked Chapa verify; abandoned order > 24h expires cleanly.
6. **Refund & Revocation Tests:** Refund transitions `Order` + `Entitlement` → `REFUNDED`, invalidates `OfflinePackLease`, and creates immutable `AuditLog`.
7. **Sync Deduplication Tests:** Duplicate and out-of-order `AttemptEvent` batches persist once and mark `UNVERIFIED_OFFLINE`.
