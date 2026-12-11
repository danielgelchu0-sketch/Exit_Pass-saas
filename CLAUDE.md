APPROVED

# CLAUDE.md — Exit_Pass Implementation Agent Operating Rules

> **v1.0 MVP Focus (Token-Budget Rule):** The owner scoped v1.0 to a **lean, monetizable, offline-capable MVP** runnable by a **single solo operator** (`SUPER_ADMIN` / `OPS_ADMIN`).
> - **BUILD ONLY MVP Phases `P0`–`P8`** in `IMPLEMENTATION_PLAN.md`: Phone OTP Auth & Profile, Single-Owner Content Store & KaTeX, Timed CBT Exam Engine (2 free mocks paywall), Chapa Checkout + Server Verify + `pg-boss` Reconciliation, **Lean Offline Dorm Mode** (AES-GCM-256 encrypted packs + Dexie + sync + Data-Saver), Pass Readiness, and Single-Owner Admin Dashboard.
> - **DO NOT BUILD `v2.0` features** (even though unused Prisma tables exist in `infra/db/schema.prisma`): **AI Tutor / LLM Gateway**, **Group Purchases / Seat Codes**, **Google Play Store TWA / Companion Mode / `/delete-account`**, **Multi-role `CONTENT_AUTHOR`/`CONTENT_REVIEWER` peer-review gates**, **Support Tickets UI**, **Programmatic Chapa Refunds UI**, or **k6 / Playwright / OTel enterprise tooling**.
> - **v1.0 Support & Onboarding:** Include a static, concise **"How to Use / FAQ"** page (`/help`, works offline, accessible from login & nav, hidden during `TIMED` exams) and direct Telegram DM (`https://t.me/<VITE_SUPPORT_TELEGRAM_HANDLE>`, default `Exit_pass`) in app navigation/footer, `/help`, OTP login, and `/checkout/status` (with 1-tap copy Order ID/Payment Reference, no fixed support hours, hidden during `TIMED` exams).
> - **Plain-English Learner UI Rule:** Never show raw HTTP/API error codes or technical jargon (`403 ENTITLEMENT_REQUIRED`, `tx_ref`, `Dorm Mode`, `UNVERIFIED_OFFLINE`, `Blueprint Module`) to learners. Always translate states/errors into simple everyday English per `docs/02_DESIGN_SYSTEM.md §8`.
> - **Exam Modes & Result Rule:** Support **Exam Mode** (`TIMED`, answers hidden until submit/timeout) and **Practice Mode** (`TUTOR`, paid pass, untimed, immediate `Correct`/`Wrong` + explanation, optionally filtered by topic). After `TIMED` submit or timer expiry, show total score + **`Passed`** (`>= 50%` / `passMarkPercent`) or **`Failed`** (`< 50%`), **`Correct` / `Wrong`** below each question, and **`All | Wrong Only | Flagged`** filter tabs.
> - External live vendor keys/contracts (`OQ-01`, `OQ-04`, `OQ-05`, `OQ-08`) remain `UNVERIFIED` until provisioned in staging/production; never invent credentials or vendor endpoints.

---

## 0. Execution Workflow (Explore → Plan → Code → Verify)
1. **Explore (Targeted):** Before editing any code, read only the active `P#-##` item in `IMPLEMENTATION_PLAN.md`, its matching endpoint/schema definitions in `docs/05` / `infra/db/schema.prisma`, and the target workspace files. Never re-read unrelated docs.
2. **Plan (Concise):** Output a short file-by-file plan (max 8 bullets) + tests to add, and wait for user confirmation before writing code (skip confirmation only for 1-file trivial fixes).
3. **Code:** Implement strictly the approved MVP scope (`CLAUDE.md` rules, no unrequested abstractions, co-located unit tests).
4. **Verify:** Run `npm run lint && npm run typecheck && npm test --workspaces --if-present` (plus `npm run build && npm run budget` when touching `apps/web`), update `[x]` in `IMPLEMENTATION_PLAN.md`, and stop for user review, `git commit`, and `/clear`.

---

## 1. Source of Truth
- Authoritative specifications live in `docs/01_SRS.md` through `docs/05_API_AND_PAYMENT_SPEC.md`, scoped to **v1.0 MVP** as defined in `IMPLEMENTATION_PLAN.md`.
- Do not build anything marked `[v2.0]` in `IMPLEMENTATION_PLAN.md` or `docs/`.
- If code or an implementation assumption conflicts with the active MVP specs in `docs/01`–`docs/05`, **stop and ask**. Never silently edit the specifications to match code.
- Unverified operational, legal, tax, or vendor details must be checked against [docs/00_OPEN_QUESTIONS.md](docs/00_OPEN_QUESTIONS.md) before proceeding.

---

## 2. Fixed Stack (Section 3 Baseline)
- **Client (`apps/web`):** React, TypeScript, Vite, PWA via `vite-plugin-pwa` (Workbox), Tailwind CSS, KaTeX (pre-rendered where possible), IndexedDB via Dexie.js.
- **API (`apps/api`):** Node.js, TypeScript, Fastify, REST/JSON.
- **Database & Schema (`infra/db/schema.prisma`):** PostgreSQL 16 via Prisma (unused v2 tables remain untouched in schema).
- **Background Jobs (`apps/worker`):** `pg-boss` (PostgreSQL-backed; no Redis in v1).
- **Object Storage:** S3-compatible object storage (optional in MVP if encrypted pack JSON is served via API/CDN).
- **Payments:** Chapa hosted/inline checkout (ETB integer minor units, server-side verified).
- **Auth:** Phone OTP via configured SMS provider adapter (`OQ-05`); *(AI Tutor LLM gateway deferred to v2.0)*.
- **Version Pins:** Locked in Phase `P0` (`package.json` / lockfile).

---

## 3. Workspace Commands (Replaced in Phase P0)
> Do not invent or run build/test commands before Phase P0 populates these.

- Install dependencies: `npm install` (verified P0)
- Start local dev servers: `npm run dev --workspace=@exit-pass/web` (command defined; not yet started in P0; API/worker dev servers `TBD` until P1)
- Run unit & integration tests: `npm run test --workspaces --if-present` (verified P0: logger redaction tests)
- Run E2E tests (throttled mobile profile): *(Deferred to v2.0; MVP uses unit/integration + bundle gate + manual `360×800` smoke test in `P8-02`)*
- Lint: `npm run lint` (verified P0)
- Format check: `npm run format` (verified P0)
- Typecheck: `npm run typecheck` (verified P0)
- Build: `npm run build` (verified P0)
- Bundle budget gate (≤ 250 KB gzipped shell): `npm run build && npm run budget` (verified P0)
- Database migrate (dev / deploy): `DATABASE_URL=... npx prisma migrate dev --schema infra/db/schema.prisma` (verified P0 against Postgres 16; deploy command `TBD`)

---

## 4. Coding Conventions
- **TypeScript Strict Mode:** `"strict": true`, `"noUncheckedIndexedAccess": true`; **no `any`** anywhere (use `unknown` + schema/type guards).
- **Explicit Return Types:** All exported functions, route handlers, and service methods must declare explicit return types.
- **Formatting & Linting:** ESLint + Prettier enforced in CI.
- **Co-located Tests:** Place unit/integration test files directly beside the modules they cover (e.g., `pricing.service.ts` + `pricing.service.test.ts`).
- **Money:** Always integer ETB minor units (`Int` santim); never `Float` or decimal floating arithmetic.
- **Time:** Always store UTC `TIMESTAMPTZ`; format user-facing dates in `Africa/Addis_Ababa`.

---

## 5. Security Rules
- Never log secrets, API keys, JWTs, refresh tokens, OTP codes, decryption keys, or unmasked phone numbers (mask as `+2519****1234`).
- Commit only `.env.example`; never commit `.env` or sandbox/live keys.
- Never trust client-sent prices, discounts, user roles, or entitlement/quota flags; compute authoritatively on the server.
- Never send full question banks or answer keys (`is_correct`, `Explanation`) to free, unpaid, or `TIMED`-mode active exam clients.
- Enforce strict CSP, CORS allowlist, schema validation on every Fastify route, and immutable `audit_logs` on admin actions.

---

## 6. Payments Rules (Chapa)
- Grant access (`Entitlement.status = 'ACTIVE'`) **only** after server-side verification against Chapa's `/transaction/verify/<tx_ref>` endpoint confirms matching `tx_ref`, `amount`, `currency === "ETB"`, and `status === "success"`.
- Never trust client redirect parameters or unverified webhooks.
- Always store raw webhook payloads in `payment_events` before returning `200 OK`, and compare HMAC signatures in constant time (`crypto.timingSafeEqual`).
- Process webhooks, polling, and reconciliation idempotently using unique `tx_ref` and guarded `PENDING` → `PAID` atomic DB transactions.
- Never reuse a `tx_ref`.

---

## 7. Offline Rules (Dorm Mode)
- Cache offline study packs **only** for users with an `ACTIVE` paid entitlement (never free tier).
- Encrypt packs with AES-GCM-256 using per-device, short-lived keys issued/leased by the server (max 7 days, capped at `Entitlement.valid_until`).
- Never store plaintext answer keys or unencrypted exam banks in IndexedDB.
- Service worker updates must prompt the user to reload and **never** reload silently during an active exam attempt.
- Sync offline attempts idempotently by `(device_id, client_event_id)` / `clientAttemptId` and flag synced offline attempts as `UNVERIFIED_OFFLINE`.

---

## 8. Content Rules
- Never hardcode exam questions, options, or blueprints in application code or client bundles.
- Never copy, paraphrase, or reference competitor questions or leaked/live EAES exam questions.
- Content flows strictly through the content store with version, provenance, and `licence_status` (`ORIGINAL_OWNED` or `LICENSED_PARTNER`) before reaching `PUBLISHED` status. *(In v1.0 MVP single-operator mode, `SUPER_ADMIN` / `OPS_ADMIN` may create and publish directly without a separate peer reviewer; multi-role `ContentReview` separation returns in v2.0.)*

---

## 9. Vendor Verification Rule
- Before implementing **Chapa** or **SMS OTP** integrations (or **LLM** in v2.0), read the selected vendor's current official API documentation and compare every endpoint, header, payload, and error code against `docs/05_API_AND_PAYMENT_SPEC.md`.
- If anything differs from `docs/05`, **stop immediately** and log the discrepancy in `docs/00_OPEN_QUESTIONS.md` before writing integration code.

---

## 10. Required Testing Standards
- **Payments:** Signed-fixture unit/integration tests for every webhook/verify/mismatch/failure path + reconciliation worker tests.
- **Scoring & Readiness:** Unit tests for every scoring rule, blueprint weight edge case, free-quota gate, and qualitative readiness band boundary (`BR-008`).
- **Offline Sync:** Tests for duplicate, partial, clock-tampered, and out-of-order offline attempt sync submissions.
- **Mobile & Bundle Budget:** Automated bundle budget check (≤ 250 KB gzipped shell) + mobile viewport (`360×800`) verification *(full Playwright 3G CI & k6 load matrix deferred to v2.0)*.

---

## 11. Git Discipline
- Keep commits small, focused, and atomic per plan item (`P#-##`).
- Never commit `.env`, secret dumps, or generated build artifacts.
