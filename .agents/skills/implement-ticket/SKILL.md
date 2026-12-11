---
name: implement-ticket
description: Implements one active P#-## ticket from IMPLEMENTATION_PLAN.md with strict Explore -> Plan -> Code -> Verify discipline, anti-hallucination checks, and zero v2.0 scope drift. Use whenever building or modifying any Exit_Pass feature.
---

# Implement One Exit_Pass Ticket (`P#-##`)

Follow these exact steps in order. Do not skip steps or batch multiple unrelated tickets together.

## Step 1: Targeted Explore

1. Read `IMPLEMENTATION_PLAN.md` and locate the single target `P#-##` item.
   - Verify its phase prerequisites are marked `[x]`. If a prerequisite is incomplete, tell the user before proceeding.
   - Confirm the item is in Phases `P0`–`P8` (never implement anything under `Version 2 (v2.0) Backlog`).
2. Read **only** the matching specifications for this ticket:
   - Relevant endpoint/payload contracts in `docs/05_API_AND_PAYMENT_SPEC.md`
   - Relevant models in `infra/db/schema.prisma`
   - Open vendor/legal constraints in `docs/00_OPEN_QUESTIONS.md` (if the ticket touches Chapa, SMS OTP, hosting, pricing, or data residency)
   - UI & plain-English copy rules in `docs/02_DESIGN_SYSTEM.md` (if touching `apps/web`)
   - Existing files in the target workspace (`apps/api`, `apps/worker`, `apps/web`, `packages/shared`, `packages/content-schema`)
3. If anything in code or vendor docs conflicts with `docs/05` or relies on an `UNVERIFIED` credential/endpoint (`OQ-01`, `OQ-04`, `OQ-05`, `OQ-08`), **stop immediately** and report the gap to the user.

## Step 2: Concise Plan & Approval Gate

Output a short plan containing:

- **Files to create/edit** (maximum 8 bullet points, exact paths and purpose)
- **Co-located tests to add** (`*.test.ts` edge cases)
- **Specs & acceptance criteria covered**

**Stop and wait for user approval** before editing code (skip waiting only for trivial 1-file fixes).

## Step 3: Implement Strictly Within MVP Scope

1. Write strict TypeScript (`no any`, explicit return types on exports, `Int` minor units for ETB money, UTC `TIMESTAMPTZ` for DB timestamps).
2. Add co-located `*.test.ts` unit/integration tests covering every failure, mismatch, boundary, and idempotency case required by the ticket.
3. Never hardcode secrets, mock live vendor responses as verified production behavior, or expose internal error codes in learner-facing `apps/web` UI.

## Step 4: Verify & Close Out

1. Run the `verify-gate` checks (`lint`, `format`, `typecheck`, `test`, plus `build` + `budget` if `apps/web` or shared web deps changed).
2. Only after **all checks pass with zero errors**:
   - Mark `- [x]` on the completed `P#-##` item in `IMPLEMENTATION_PLAN.md`.
   - Summarize exact files changed and exact observed command outputs.
   - Remind the user to review the diff and make an atomic `git commit` before starting a fresh session for the next ticket.
