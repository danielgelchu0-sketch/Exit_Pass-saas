---
name: verify-gate
description: Runs the full Exit_Pass CI, test, bundle budget, and anti-hallucination/security audit before marking a P#-## ticket complete or shipping changes.
---

# Exit_Pass Verification Gate

Run every check below in `/home/neo-kernel/Development/saas_project` after completing code edits and before marking any `P#-##` item `[x]`.

## 1. Automated CI Gate

Run the workspace checks:

```bash
npm run lint && npm run format && npm run typecheck && npm test --workspaces --if-present
```

If `apps/web`, `packages/shared`, or `packages/content-schema` changed (or before phase completion), also run:

```bash
npm run build && npm run budget
```

## 2. Manual Diff & Security Checklist

Verify the changed files against these hard invariants before reporting success:

- **No `any` or untyped escapes:** Confirm `npm run lint` and `npm run typecheck` passed cleanly.
- **No PII or secret leaks:** Confirm no `.env` changes, no hardcoded API keys/tokens, and no unmasked phone numbers (`+2519****1234`), OTPs, JWTs, or AES keys in logs.
- **No `v2.0` scope creep:** Confirm no `[v2.0]` features or routes were introduced.
- **No leaked answer keys:** Confirm `isCorrect` / `Explanation` are omitted during active `TIMED` exams and for unpaid users.
- **Plain-English learner UI (if `apps/web` touched):** Confirm zero raw error codes (`403 ENTITLEMENT_REQUIRED`, `tx_ref`, `Dorm Mode`, `UNVERIFIED_OFFLINE`) appear in learner-facing JSX.

## 3. Reporting Rule

Report **only** commands actually run after the final edit and their exact observed results. If any check fails or could not be run (for example, `DATABASE_URL` not provisioned for Postgres migration), state it explicitly.
