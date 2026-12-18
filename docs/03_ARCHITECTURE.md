# Exit_Pass — System Architecture

**Status:** APPROVED  
**Residency Decision:** Option A default (`OQ-01` user-authorized; final host provisioning in `P0`/`P10`)

---

## 1. System Context & Component Diagram

```mermaid
flowchart TB
  subgraph Client["Learner & Admin Clients (Browser / Low-End Android / Play Store TWA)"]
    PWA["PWA Shell\nReact + TypeScript + Vite\nTailwind + KaTeX"]
    TWA["Android TWA Wrapper\nBubblewrap (.aab) + assetlinks.json\n(Google Play Store)"]
    SW["Service Worker\nWorkbox (Prompted Reload)"]
    IDB["IndexedDB (Dexie.js)\nEncrypted Packs + Sync Outbox"]
    ADMIN["Admin Console\n(Content, Pricing, Refunds, Support)"]
  end

  subgraph Edge["Edge / Gateway"]
    CDN["TLS Termination + Static CDN\nCSP / CORS / Rate Limiting"]
  end

  subgraph Backend["Backend Services (Node.js + TypeScript)"]
    API["Fastify REST/JSON API\nAuth, Exams, Orders, Sync, Tutor SSE"]
    WORKER["pg-boss Background Worker\nChapa Reconcile, Pack Builder, OTP Cleanup"]
  end

  subgraph Data["Data & Storage"]
    PG["PostgreSQL 16 (Prisma)\nTransactional + pg-boss Queues + Audit Logs"]
    OBJ["S3-Compatible Object Storage\nEncrypted Offline Packs + Question Media"]
  end

  subgraph External["External Providers"]
    CHAPA["Chapa Gateway\nCheckout, Verify, Webhook, Refund (OQ-08)"]
    SMS["SMS OTP Provider\nEthiopian E.164 Delivery (OQ-05)"]
    SMTP["SMTP Email Provider\nSignup & Recovery OTP"]
    LLM["LLM Gateway\nAI Tutor + Amharic Glosses (OQ-06)"]
  end

  subgraph Obs["Observability"]
    OBS["Structured Logs (PII-scrubbed)\nRUM Web Vitals + Error Tracking + Metrics"]
  end

  TWA -->|Hosts Web Origin| PWA
  PWA <--> SW
  PWA <--> IDB
  PWA -->|HTTPS JSON / SSE| CDN
  ADMIN -->|HTTPS JSON| CDN
  CDN --> API
  API <--> PG
  API <--> OBJ
  WORKER <--> PG
  WORKER <--> OBJ
  API -->|Initialize / Verify / Refund| CHAPA
  CHAPA -->|Signed Webhook POST| CDN
  WORKER -->|Pending Order Reconcile| CHAPA
  API -->|OTP Dispatch| SMS
  API -->|Email OTP Dispatch| SMTP
  API -->|Server-Side Grounded Stream| LLM
  API --> OBS
  WORKER --> OBS
  PWA -->|RUM + Scrubbed Errors| OBS
```

---

## 2. Technology Stack Justification

1. **Client (`React + TypeScript + Vite + vite-plugin-pwa / Workbox + Tailwind CSS + KaTeX`):** Chosen for deterministic bundle splitting, minimal runtime overhead (<250 KB gzipped initial-route target), and mature Workbox service-worker lifecycle hooks so updates never reload mid-exam. Public, payment, account, readiness, and admin routes load on demand. Exam/review screens and Dexie storage are separate chunks retained in the offline cache, so they do not execute in the initial route but remain available for offline study. Workbox caches other deferred route chunks and fonts on first use. *Rejected:* Next.js SSR (adds server/hydration weight unneeded for an offline-first exam PWA on 3G) and MathJax (significantly heavier runtime and layout-shift risk compared to pre-rendered KaTeX).
2. **Offline Storage (`IndexedDB via Dexie.js`):** Provides structured, transactional client persistence for encrypted study packs, attempt-event sync outboxes, and lease metadata across ~15 MB per discipline without hitting the 5–10 MB `localStorage` limit. *Rejected:* Raw `localStorage` (synchronous, tiny quota, blocks main thread) and SQLite WASM/OPFS (heavier initial WASM download on 3G and inconsistent support on older Android WebViews).
3. **API (`Node.js + TypeScript + Fastify`):** Fastify provides high throughput, low memory footprint, first-class JSON Schema validation, and clean raw-body plugin hooks for Chapa HMAC signature verification while sharing TypeScript schemas with `apps/web`. *Rejected:* Express (slower, unopinionated validation) and NestJS (excessive boilerplate and DI runtime overhead for a small team).
4. **Database & Job Queue (`PostgreSQL 16 + Prisma + pg-boss`):** PostgreSQL 16 provides ACID transactions for atomic `Order`/`Payment`/`Entitlement` updates, `SELECT ... FOR UPDATE` seat redemption locking, and reliable `pg-boss` durable queues—eliminating Redis operational overhead in v1. *Rejected:* Adding Redis/BullMQ in v1 (extra stateful service, memory cost, and backup complexity without a demonstrated throughput bottleneck; can be revisited later only for distributed rate-limit counters if multi-region scales).
5. **Object Storage (`S3-Compatible`):** Separates immutable media diagrams and AES-GCM-encrypted offline pack blobs from transactional PostgreSQL storage, enabling pre-signed downloads and CDN caching. *Rejected:* Storing 15 MB binary packs inside PostgreSQL `bytea` columns (bloats WAL backups and slows PITR restores).

---

## 3. Data Classification & Residency Architecture (`OQ-01`)

### 3.1 Classification Matrix

| Class | Examples | Primary Store | Access & Encryption Rules |
| --- | --- | --- | --- |
| **Personal Data** | Phone number (E.164), institution, discipline, device ID, support notes | PostgreSQL 16 (`users`, `phone_identities`, `devices`, `support_tickets`) | Encrypted at rest (disk/volume AES-256) + TLS 1.2+ in transit; never logged raw; RBAC restricted to Auth/Support scopes. |
| **Payment & Fiscal Data** | `Order`, `Payment` (`tx_ref`), `PaymentEvent` (raw webhook), `Refund`, `PriceVersion` | PostgreSQL 16 | Append-only auditability; no card/PIN secrets stored; admin-only write on refunds with mandatory `AuditLog`. |
| **Learning Activity** | `Attempt`, `AttemptResponse`, `AttemptEvent`, `MasterySnapshot`, `ReadinessReport`, `TutorSession` | PostgreSQL 16 + temporary local Dexie outbox | Scoped strictly by `user_id`; anonymized/aggregated only after removing PII; offline attempts flagged `UNVERIFIED_OFFLINE`. |
| **Exam Content & Media** | `Blueprint`, `Question`, `QuestionOption`, `Explanation`, pre-rendered KaTeX, diagrams, encrypted packs | PostgreSQL 16 + S3-compatible bucket | Free accounts get one trial-eligible timed mock and one full mock in Practice Mode; other exams, Topic Practice, and encrypted packs require a pass; drafts restricted to SME/Reviewer RBAC. |

### 3.2 Data Residency Options (Pending `OQ-01`)

- **Option A — In-Country Hosting (Recommended Default):** Host PostgreSQL 16, Fastify API, pg-boss worker, and S3-compatible object storage inside Ethiopia (e.g., Ethio Telecom Cloud or local Tier-III provider) so all personal and payment data remains strictly within Ethiopian borders as anticipated by Personal Data Protection Proclamation No. 1321/2024. *Trade-off:* Requires verifying managed Postgres PITR/WAL backup reliability and S3 availability locally (`OQ-01`).
- **Option B — Offshore Hosting with Written Counsel Opinion:** Host in a nearby Tier-1 region (e.g., AWS `me-south-1` Bahrain or `eu-central-1` / `af-south-1`) **only if** Ethiopian legal counsel issues a written opinion confirming statutory cross-border transfer compliance (adequacy/contractual safeguards + ECA notification/approval under Proclamation No. 1321/2024) and local hosting fails RPO/RTO requirements.
- **Third-Party AI Tutor Subprocessor Note:** Because the AI Tutor (`OQ-06`) calls an external LLM API, prompts sent to the LLM gateway must be **strictly stripped of all personal identifiers** (no phone numbers, user IDs, names, or institution labels—only anonymized question text and requested Amharic concept explanation).

---

## 4. Offline Design (Dorm Mode)

1. **Entitlement Gating:** Only users with `Entitlement.status === 'ACTIVE'` can request pack manifests (`GET /v1/offline/packs`) or encryption leases (`POST /v1/offline/packs/:packId/lease`). Free-tier accounts never receive packs or keys (`BR-004`).
2. **Pack Packaging & Encryption:**
   - The `pg-boss` Pack Builder groups `PUBLISHED` questions, options, pre-rendered KaTeX HTML, rationales, and compressed media per `(discipline_id, pack_version)`.
   - Each pack is encrypted server-side using **AES-GCM-256** with a pack content encryption key (CEK) or per-device wrapped key.
   - Upon lease request, the server verifies `Entitlement.status === 'ACTIVE'` and `Device` ownership, then issues a **short-lived (max 7 days) per-device decryption key** bound to `(user_id, device_id, pack_id, valid_until)`—capped never to exceed `Entitlement.valid_until`.
   - Answer keys and explanations remain inside the encrypted pack payload; plaintext answers are never written unencrypted into IndexedDB stores (decrypted in volatile JS memory only when evaluating/reviewing an item).
3. **Honest Threat Model:**
   - **What this stops:** Casual copying of IndexedDB files across devices, bulk scraping of raw JSON from browser storage, and indefinite unpaid offline reuse after pass expiry.
   - **What this does NOT stop:** A determined attacker with root/DevTools access on an authorized paid device capturing decrypted question strings from runtime memory while rendering them. Mitigated via per-user/device forensic watermarking inside packs and rate-limited lease issuance.
4. **Entitlement & Clock-Tamper Verification:**
   - Every offline open checks `lease.expires_at` and `entitlement.valid_until` against `max(Date.now(), last_known_server_utc + monotonic_elapsed_ms)`.
   - If the device system clock is rolled backward (`device_now < last_known_server_utc - 300_000 ms`) or monotonic time diverges beyond tolerance, Dorm Mode locks offline attempts and prompts online re-sync.
5. **Idempotent Sync & Analytics Flagging:**
   - Offline attempts emit immutable `AttemptEvent` records keyed by client-generated UUID (`event_id`).
   - On reconnect, `POST /v1/sync/attempts` processes events idempotently (`ON CONFLICT (device_id, event_id) DO NOTHING`), validates that `client_started_at <= entitlement.valid_until` (allowing a 24h post-expiry upload grace), and marks resulting `Attempt` rows `verification_status = UNVERIFIED_OFFLINE` so analytics and support distinguish offline scores from server-timed attempts.

---

## 5. Anti-Scraping & Content Protection

- **Online Per-Session Delivery:** `GET /v1/exams/attempts/:attemptId/items` returns only the items belonging to that active attempt (paginated or session-scoped), never the full discipline question bank.
- **No Bank in Client Bundle:** Zero questions or answer keys exist in Vite build artifacts.
- **Forensic Watermarking:** Text stems/options delivered via API and offline packs embed deterministic non-printing/formatting metadata watermarks tied to `(user_id, device_id)` so leaked screenshots/exports can be traced.
- **Rate Limits & Anomaly Detection:** Strict per-user/IP rate limits on attempt creation, item fetches, and pack leases (max 3 registered active devices per user; max 5 pack leases per 24h) plus bot-header/headless anomaly scoring at the edge/API layer.
- **Honest Limits:** Determined human scraping via screenshots/OCR on a valid paid account cannot be technically eliminated without breaking accessibility; watermarking + device caps + account revocation (`REVOKED` + `AuditLog`) provide deterrence and attribution.

---

## 6. Security Architecture

- **Authentication & Sessions:** Phone OTP hashed with Argon2id/SHA-256 + per-app pepper (`OtpChallenge`), max 5 attempts, 5-min TTL, progressive cooldown (60s → 5m → 30m) + IP/phone throttling. Short-lived access JWT (15 min, HS256/EdDSA) + opaque rotating refresh tokens stored SHA-256 hashed in `sessions` with reuse detection (revoking entire family on replay).
- **Web Hardening:** Strict Content-Security-Policy (`default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'` if needed for KaTeX or pre-bundled CSS; `connect-src 'self' <api-origin>`), strict CORS origin allowlist, `Helmet`/security headers, JSON Schema validation on every Fastify route.
- **Payment Webhook Hardening:** Raw body preserved on `POST /v1/payments/chapa/webhook`, constant-time HMAC-SHA256 verification (`crypto.timingSafeEqual`), immediate raw persistence to `payment_events`, and mandatory server-to-server Chapa `/transaction/verify/<tx_ref>` call before any state mutation (`docs/05`).
- **Secrets Management & Audit Logs:** All secrets (`CHAPA_SECRET_KEY`, `CHAPA_WEBHOOK_SECRET`, `SMS_API_KEY`, `LLM_API_KEY`, JWT signing keys, pack KEK) injected via environment secret manager, never committed (`.env.example` only). All admin mutations (refunds, revocations, price updates, content publishing) write immutable `audit_logs`.

---

## 7. Observability

- **Error Tracking:** Exception capture on `apps/web`, `apps/api`, and `apps/worker` with strict PII scrubbing (stripping phone numbers, OTPs, auth headers, and Chapa secrets prior to emission).
- **Real-Device Performance (RUM):** Anonymous Web Vitals (`FCP`, `LCP`, `CLS`, `INP`) tagged by `navigator.connection.effectiveType` (`3g`, `4g`, `saveData`) to monitor `NFR-001`/`NFR-002` in production.
- **Payment Reconciliation Metrics:** Gauges and alerts for `pending_orders_age_seconds`, `chapa_verify_failures_total`, `reconciliation_recovered_total`, and `payment_amount_mismatch_total` (zero tolerance alert).
- **Log Hygiene:** Structured JSON logs (`pino`) with `request_id` correlation and automated redaction of E.164 phone numbers (`+2519****1234`), tokens, and bodies.

---

## 8. Environments & CI/CD Specification

| Environment | Purpose | Data & Integrations |
| --- | --- | --- |
| `local` | Developer workstation (Docker Postgres 16 + MinIO S3) | Synthetic seed fixtures; Chapa/Email/SMS/LLM mocked locally |
| `staging` | Pre-release QA, throttled 3G E2E, Chapa sandbox | Chapa test keys (`CHASECK_TEST-*`), sandbox test numbers, synthetic content only |
| `production` | Live Ethiopian learners & Ops | Live Chapa keys, configured SMTP and approved SMS & LLM providers (`OQ-05`, `OQ-06`), PITR WAL backups |

**CI/CD Pipeline Gates (Spec Only):**
1. Static checks: `eslint`, `prettier --check`, `tsc --noEmit`, `prisma validate`.
2. Unit & Integration tests: scoring engine, BR state transitions, Chapa signed webhook fixtures, reconciliation logic, sync deduplication.
3. Build & Bundle Budget check: verify `apps/web` initial gzipped shell ≤ 250 KB (`NFR-002`).
4. E2E suite (Playwright): run critical journeys on throttled 3G + 360×800 mobile profile + `axe-core` WCAG 2.2 AA check.
5. Artifact deploy: immutable container images (`api`, `worker`) + static CDN assets (`web`) with zero-downtime Prisma migration step.

- **Monorepo & Play Store TWA Packaging (`infra/`):** Google Play Store distribution packages the production PWA via a Bubblewrap Trusted Web Activity (`.aab`), served full-screen via `https://<domain>/.well-known/assetlinks.json` bound to the Google Play App Signing SHA-256 fingerprint. Purchase UI inside the TWA adheres to the Play Payments policy mode chosen in `OQ-15`, and both in-app deletion and standalone `/delete-account` satisfy Google Play Data Safety requirements (`FR-028`, `FR-029`).

---

## 9. Monorepo Layout & Responsibilities

```text
/
├── apps/
│   ├── web/                    # Learner PWA + Admin Console SPA (React, Vite, Workbox, Dexie, Tailwind, KaTeX)
│   ├── api/                    # Fastify REST/JSON API + Chapa webhook receiver + AI Tutor SSE gateway
│   └── worker/                 # pg-boss background jobs (Chapa reconciliation, offline pack builder, cleanup)
├── packages/
│   ├── shared/                 # Pure TypeScript domain types, money minor-unit helpers, error codes, date/TZ helpers
│   └── content-schema/         # Question/blueprint JSON schemas, KaTeX pre-render contract, pack encryption manifest spec
├── docs/                       # Authoritative requirements, design system, architecture, Prisma schema, API spec
├── infra/                      # IaC specs, container definitions, backup/restore runbooks, reverse-proxy CSP templates, Play TWA config
├── CLAUDE.md                   # Implementation agent operating contract
└── IMPLEMENTATION_PLAN.md      # Phased P0–P10 execution checklist
```
