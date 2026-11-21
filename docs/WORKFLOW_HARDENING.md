# UniCare Workflow Hardening

## Before/after loophole table

| Loophole | Before | After | Severity |
|---|---|---|---|
| Employee audit/data disclosure | `/api/state` returned all audit events and broad staff data | Audit log and user records are restricted; employees receive no audit log or other-user list | High |
| Password-reset token disclosure | Reset request JSON could contain a usable token | Reset JSON is generic; no token is returned | High |
| Reset session persistence | Password reset did not revoke sessions | Password reset revokes all sessions and resets MFA enrollment | High |
| Investigator reassignment | Shared incident update could change assignment | Same-assignment updates are allowed; assignment changes require Administrator role | High |
| Incident reversals | Legacy-compatible transitions were not consistently separated from reassignment | Existing incident transition helper plus reassignment-only Administrator rule | High |
| Module review ignored state | Approved/rejected review did not change module state | Approved archived review remains archived; rejected review restores published | High |
| Retake grants lacked entitlements | Approved requests and standalone grants only incremented request count | Approved requests/grants create two-attempt entitlements; submissions consume an entitlement slot | High |
| Direct module completion | Completion did not require assignment | Completion requires an assignment to the published module/version | High |
| Module quiz bypass | Quiz attempt did not require assignment | Quiz attempt requires an assignment to the published module/version | High |
| Post-assessment bypass | Employee-only eight-module gate allowed Administrator bypass | Eight completed modules are required for Employee and Administrator post-assessment | Medium |
| Audit provenance | Audit rows lacked request source fields | `audit_events` supports source IP and user-agent columns | Medium |
| Assessment UI mismatch | UI described three attempts | UI and copy describe two initial attempts | Medium |
| Migration startup shortcut | Migration `001` could be skipped when `users` existed | Migration startup now requires `schema_log` records and no longer uses a table-existence shortcut | Medium |

## Files changed

- `backend/app.py`: reset/session/MFA behavior, role and owner filtering, reassignment restriction, module/incident/retake state rules, audit provenance.
- `backend/manage.py`: removed migration `001` users-table shortcut.
- `backend/migrations/009_workflow_hardening.sql`: retake entitlements, audit source columns, reset-request rate-limit table.
- `public/js/views/assessment.js`: two-attempt frontend copy.
- `tests/test_ported_rules.py`: state-machine and workflow tests.
- `README.md`: separate newly implemented hardening section.

## Migration

`009_workflow_hardening.sql` is new and idempotent for repeated startup.

Rollback note: no destructive rollback is applied automatically. Revert application code and reverse the migration in a new migration: drop `password_reset_requests` and `retake_entitlements`, and drop `source_ip`/`user_agent` from `audit_events`. Do not edit migrations `001` through `008`.

## Tests

Added database-free tests for:

- Module review allowed transitions.
- Investigator reassignment denial and Administrator reassignment.
- Eight-module post-assessment gate.

Existing tests continue to cover incident transitions, MFA/TOTP, scoring, retakes, module validation, cross-origin protection, and protected routes.

## Reproduction

Run:

```powershell
.\.venv\Scripts\Activate.ps1
pytest tests -q
node --check public/js/views/assessment.js
```

Use the existing application startup path only:

```powershell
docker compose up --build -d
Invoke-WebRequest -Uri http://localhost:8000/health -UseBasicParsing
docker compose down
docker compose up --build -d
Invoke-WebRequest -Uri http://localhost:8000/health -UseBasicParsing
```

For role/API checks, authenticate as each role and verify direct cross-role calls return `403`, employee `/api/state` omits `auditLog` and `users`, reset request omits `token`, and reassignment by an Investigator is `403`.

## Known limitations

- No mail/recovery provider is configured, so password reset delivery is unavailable and reset tokens are never disclosed.
- A pre-existing reset token may only be delivered by a future external recovery channel.
- Browser tests are not a replacement for database-backed integration tests.
- The migration runner is idempotent at startup but still has limited checksum/rollback infrastructure.
- Scheduled module deletion remains a UI/status limitation and is not implemented automatically.

## VERIFIED

- Baseline: `.\.venv\Scripts\python.exe -m pytest tests -q` -> `11 passed, 1 warning`.
- Final: `.\.venv\Scripts\python.exe -m pytest tests -q` -> `14 passed, 1 warning`.
- Frontend: Node syntax check completed successfully for all `public/js/**/*.js` files.
- Migration: `docker compose up --build --pull always -d` applied `009_workflow_hardening.sql` and showed `applied 009_workflow_hardening.sql`.
- Live health: `Invoke-WebRequest -Uri http://localhost:8000/health -UseBasicParsing` -> `200 {"ok":true}`.
- Live stop/start: `docker compose down` then `docker compose up --build --pull always -d` restarted both containers and health returned `200`.
- Live database: app-container database queries after restart returned users `3`, incidents `1`, modules `8`, entitlements `0`; `audit_events` exposed `source_ip` and `user_agent` columns.
- Live HTTP: seeded Administrator login -> `200`; known and unknown password-reset requests -> `200` and neither response contained `token`.

## UNVERIFIED

- Live Employee `/api/state` audit omission because no Employee credentials were available in the running Compose environment.
- Live retake, reassignment, reset-session revocation, and module-review database integration flows beyond migration and unit-rule coverage.
- Full button-by-button browser stop/start journey.
