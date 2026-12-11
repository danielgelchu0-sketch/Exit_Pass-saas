---
trigger: glob
globs: 'infra/db/**, packages/content-schema/**'
description: 'Protects Prisma schema v2 tables, migration discipline, blueprint weight sums, and historical attempt immutability.'
---

# Database & Content Schema Rules

1. **Preserve Unused `v2.0` Schema Tables:**
   - `infra/db/schema.prisma` intentionally contains unused `v2.0` tables. Leave them untouched; do **not** delete them or build services/routes/UI for them during `P0`–`P8`.
2. **Schema & Spec Alignment:**
   - Before modifying `infra/db/schema.prisma`, verify compatibility with `docs/04_DATABASE_SCHEMA.prisma` and `docs/05_API_AND_PAYMENT_SPEC.md`. If a structural mismatch exists, stop and ask the user.
   - Verify migrations against Postgres 16 with `DATABASE_URL=... npx prisma migrate dev --schema infra/db/schema.prisma` when `DATABASE_URL` is configured.
3. **Blueprint & Snapshot Integrity (`P2`):**
   - `BlueprintModule` weights within a `Blueprint` must sum strictly to `100%`.
   - Question edits must increment `versionNumber` and **never** mutate historical `AttemptResponse` snapshots.
4. **Auditability:**
   - Admin mutations (`Discipline`, `Blueprint`, `ExamSitting`, `PriceVersion`, `Question`, `Mock`, manual Chapa re-verify) must write immutable `audit_logs` records.
