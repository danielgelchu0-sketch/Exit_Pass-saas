# AGENTS.md — Exit_Pass Antigravity Operating Contract

You are working on **Exit_Pass** (`/home/neo-kernel/Development/saas_project`), a **v1.0 lean, monetizable, offline-capable SaaS MVP** operated by a single solo founder (`SUPER_ADMIN` / `OPS_ADMIN`).

> **Canonical Reference Alignment:** This file and `.agents/` mirror and operationalize `CLAUDE.md` for Google Antigravity. Keep `CLAUDE.md` intact. Never silently modify `docs/01_SRS.md`–`docs/05_API_AND_PAYMENT_SPEC.md` or `infra/db/schema.prisma` to match buggy code—if specs and code conflict, **stop and ask**.

---

## 1. Anti-Hallucination & Truthfulness Rules (Non-Negotiable)

1. **Read before claiming:** Never reference a file path, symbol, endpoint, schema column, env var, or test result unless you directly read it or observed it in tool output in the current session.
2. **Never invent credentials or vendor contracts:** External live vendor keys/contracts (`OQ-01`, `OQ-04`, `OQ-05`, `OQ-08` in `docs/00_OPEN_QUESTIONS.md`) remain `UNVERIFIED` until provisioned in staging/production. Never fabricate API keys, endpoints, headers, or webhook payloads.
3. **Vendor Verification Gate:** Before implementing **Chapa** or **SMS OTP** code, compare every endpoint, header, payload, and error code against `docs/05_API_AND_PAYMENT_SPEC.md` and `docs/00_OPEN_QUESTIONS.md`. If anything is unverified or differs, **stop immediately** and log it in `docs/00_OPEN_QUESTIONS.md`.
4. **Strict v1.0 Scope Lock (`P0`–`P8` ONLY):** Build only Phases `P0`–`P8` in `IMPLEMENTATION_PLAN.md`. **DO NOT BUILD `[v2.0]` items** even though unused tables exist in `infra/db/schema.prisma`:
   - AI Tutor / `LlmGateway` / `TutorSession`
   - Group Purchases / `SeatCode` / `SeatRedemption`
   - Google Play TWA / Companion Mode / standalone `/delete-account`
   - Multi-role `CONTENT_AUTHOR` / `CONTENT_REVIEWER` peer-review gates
   - Support Tickets UI / Programmatic Chapa Refunds UI
   - Enterprise k6 / Playwright 3G matrix / full OTel dashboards
5. **No scope creep:** Implement strictly the approved `P#-##` ticket. No unrequested abstractions, extra features, or speculative refactoring.

---

## 2. Mandatory Execution Workflow (`Explore → Plan → Code → Verify`)

Follow this exact 4-step loop for every ticket (also available via the `implement-ticket` skill in `.agents/skills/implement-ticket/SKILL.md`):

1. **Explore (Targeted):**
   - Read **only** the active `P#-##` item in `IMPLEMENTATION_PLAN.md` (and confirm its prerequisites are `[x]`).
   - Read its matching spec sections (`docs/05_API_AND_PAYMENT_SPEC.md`, `infra/db/schema.prisma`, `docs/00_OPEN_QUESTIONS.md`, or `docs/02_DESIGN_SYSTEM.md` for UI) and the target workspace files.
   - Do **not** bulk-read unrelated documentation.
2. **Plan (Approval Gate):**
   - Output a concise file-by-file plan (**max 8 bullets**) plus exact co-located unit/integration tests to add.
   - **Wait for user confirmation** before writing code (skip confirmation only for trivial 1-file fixes).
3. **Code (Strict MVP):**
   - Implement strictly within approved MVP scope, honoring all `.agents/rules/*.md` invariants.
   - Place unit/integration tests directly beside the module (`*.test.ts` using `node --test --experimental-strip-types`).
4. **Verify (Full Gate Before Marking Done):**
   - Run:
     ```bash
     npm run lint && npm run format && npm run typecheck && npm test --workspaces --if-present
     ```
   - Whenever touching `apps/web` or shared packages bundled by web, also run:
     ```bash
     npm run build && npm run budget
     ```
   - Only after **every command passes with zero errors**: update `[ ]` → `[x]` in `IMPLEMENTATION_PLAN.md`, report exact observed results, and stop for user review and atomic `git commit`.

---

## 3. Fixed Architecture & Workspace Map

- **Client (`apps/web`):** React 19, TypeScript, Vite 8, `vite-plugin-pwa` (Workbox), Tailwind CSS, KaTeX (pre-rendered where possible), IndexedDB via Dexie.js.
- **API (`apps/api`):** Node.js >= 24, TypeScript, Fastify, REST/JSON, Pino logger (`apps/api/src/observability/logger.ts`).
- **Worker (`apps/worker`):** `pg-boss` on PostgreSQL 16 (no Redis in v1.0).
- **Database (`infra/db/schema.prisma`):** PostgreSQL 16 via Prisma (`DATABASE_URL=... npx prisma migrate dev --schema infra/db/schema.prisma`).
- **Shared Packages:** `packages/shared` (ETB money helpers, error codes, `Africa/Addis_Ababa` + Ge'ez date helpers), `packages/content-schema` (discipline/blueprint/question schemas).
- **Bundle Budget (`scripts/check-bundle-budget.mjs`):** Initial `apps/web` gzipped shell must stay `<= 250 KB`.

---

## 4. Customizations Directory (`.agents/`)

Antigravity automatically loads scoped rules and on-demand skills from `.agents/`:

- `.agents/rules/00-core-invariants.md` (`always_on`) — TypeScript strictness, money/time types, PII redaction, security defaults.
- `.agents/rules/10-api-security-and-auth.md` (`glob`: API, worker, shared) — Server-authoritative auth/entitlements/quotas, answer-key protection, content licensing.
- `.agents/rules/20-payments-chapa.md` (`glob`: payments/orders/worker) — Chapa verify-before-activate, raw webhook storage, constant-time HMAC, idempotent `tx_ref`.
- `.agents/rules/30-web-ui-and-offline.md` (`glob`: `apps/web/**`) — Plain-English UI, Exam vs. Practice mode, `/help` + Telegram DM, encrypted Dorm Mode, Data-Saver.
- `.agents/rules/40-database-and-content.md` (`glob`: `infra/db/**, packages/content-schema/**`) — Prisma schema boundaries, blueprint 100% weights, historical immutability.
- `.agents/skills/implement-ticket/SKILL.md` — Guided `P#-##` execution checklist.
- `.agents/skills/verify-gate/SKILL.md` — Full CI, bundle budget, and pre-commit verification checklist.
