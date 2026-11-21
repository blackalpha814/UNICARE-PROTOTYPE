# UniCare fundamentals feature port

## 1. Process followed

I read `backend/app.py`, `backend/manage.py`, every existing SQL migration, `backend/content.json`, and the request/response call sites in `public/js`, including the incident, shell, security, assessment, administration, module, scenario, and retake views. The existing pattern is session lookup, same-origin/Origin validation, database-backed role validation, server-side validation, parameterized SQL, an audit event, and a JSON response. The additions preserve that pattern and leave `public/` unchanged.

## 2. Files changed or added

| file | change | why this file | what it achieves for UniCare's architecture |
|---|---|---|---|
| `backend/app.py` | Completed MFA encryption/challenge lockout, password changes, account controls, retake accounting, review/status rules, server scoring, incident transitions, and completion checks; added module review route and pure validation helpers. | Existing API boundary and shared security helpers. | Makes the existing frontend contracts operational while keeping authorization and answer keys server-side. |
| `backend/migrations/008_mfa_attempts.sql` | Added an idempotent MFA challenge-attempt table. | Schema changes belong in a new migration. | Supports per-challenge brute-force lockout without changing existing columns. |
| `.env.example` | Added `UNICARE_MFA_ENCRYPTION_KEY`. | Documents required deployment configuration. | Makes MFA fail closed when AES-256-GCM cannot be configured. |
| `requirements.txt` | Added `cryptography`. | AES-GCM is not in the standard library. | Provides an audited implementation of authenticated secret encryption. |
| `tests/test_ported_rules.py` | Added database-free tests for AES-GCM/TOTP, transitions, scoring, retakes, and validation. | The requested suite needs no database. | Protects the highest-risk pure rules independently of MariaDB. |
| `README.md` | Updated only the Not yet ported section. | Keeps the route inventory current. | Records completion and the intentional frontend mismatch. |
| `docs/FUNDAMENTALS_FEATURES.md` | Added this implementation and verification record. | Requested deliverable. | Provides an architecture/security handoff. |

## 3. Per-route table

| route | role | rules enforced | tables written | audit event name |
|---|---|---|---|---|
| `POST /api/auth/mfa/enroll` | Signed-in user | Origin, encrypted secret, fail closed without 32-byte key | `user_mfa`, `audit_events` | `auth.mfa.enroll` |
| `POST /api/auth/mfa/enable` | Signed-in user | Decrypt and constant-time TOTP validation | `user_mfa`, `audit_events` | `auth.mfa.enable` |
| `POST /api/auth/mfa` | Challenge holder | Expiry, single use, TOTP window, five-failure lockout | `mfa_login_attempts`, `mfa_challenges`, `sessions`, `audit_events` | `auth.login` |
| `POST /api/users/password` | User for self; Administrator for another user | Current password for self, Argon2id, revoke other sessions | `users`, `sessions`, `audit_events` | `user.password` |
| `POST /api/users` | Administrator | Email/role/password validation and duplicate rejection | `users`, `audit_events` | `user.create` |
| `POST /api/users/update` | Administrator | Valid identity fields and duplicate email rejection | `users`, `audit_events` | `user.update` |
| `POST /api/users/status` | Administrator | No self-deactivation; no last active Administrator; revoke sessions | `users`, `sessions`, `audit_events` | `user.status` |
| `POST /api/assessments/retake-request` | Employee/Administrator UI; approval is Investigator-only | Two attempts used, one pending request | `retake_requests`, `audit_events` | `assessment.retake.request` |
| `POST /api/assessments/retake-approve` / `-deny` | Incident Investigator | Pending request only; preserves prior attempts | `retake_requests`, `audit_events` | `assessment.retake.approved/denied` |
| `POST /api/assessments/retake-grant` | Incident Investigator | Active employee; grants a new set | `retake_requests`, `audit_events` | `assessment.retake.grant` |
| `POST /api/modules` | Incident Investigator; Administrator may own draft edits | Valid bounded JSON module; version row | `training_modules`, `module_versions`, `audit_events` | `module.save` |
| `POST /api/modules/status` | Investigator publishes; authorized admin archives | Only draft→published→archived; publish content checks | `training_modules`, `module_review_requests`, `audit_events` | `module.published/archived` |
| `POST /api/modules/review` | Incident Investigator | Pending review and approve/reject decision | `module_review_requests`, `audit_events` | `module.review.approved/rejected` |
| `POST /api/assignments` | Administrator/Investigator | Published module and active employee only; idempotent upsert | `training_assignments`, `audit_events` | `training.assign` |
| `POST /api/modules/attempt` | Employee/Administrator | Published module; answers scored from stored module content | `module_attempts`, `audit_events` | `module.attempt` |
| `POST /api/modules/complete` | Employee/Administrator | Requires a passing stored attempt for the current version | `training_assignments`, `audit_events` | `training.complete` |
| `POST /api/scenarios` | Employee/Administrator | Scenario and index validated; safe choice comes from server content/rule | `scenario_results`, `audit_events` | `scenario.submit` |
| `POST /api/incidents/update` | Assigned Investigator/Administrator | Assignment check and Open→In Progress→Resolved equivalent legacy labels | `incidents`, `incident_events`, `audit_events` | `incident.update` |

## 4. Security notes

- Session cookies are still HttpOnly, SameSite=Strict, short-lived, and backed by hashed tokens; password changes, deactivation, and MFA login revoke or issue sessions to limit session theft impact.
- `check_origin()` runs for every state-changing request to address CSRF; browser cookies alone are not treated as sufficient protection.
- AES-256-GCM authenticates encrypted TOTP secrets, with a deployment key supplied only through the environment. Missing or malformed key material fails closed.
- TOTP codes use constant-time comparison. MFA challenges expire, become single-use, and are locked after five failures in the existing 15-minute window.
- Roles are loaded from the session's joined database user row, never from request JSON. Last-admin and self-deactivation rules limit privilege loss and lockout.
- Argon2id remains the password hashing method. SQL values are passed as parameters, and audit details exclude passwords, secrets, and tokens.

## 5. Interpretation decisions

“A new user gets 2 pre-training attempts” is interpreted as two attempts in the initial entitlement. Each Investigator approval grants one additional set of two attempts; earlier attempt rows and scores remain immutable. The existing frontend still says three attempts, so that mismatch is documented rather than changing `public/`.

The existing incident schema uses `New`, `Acknowledged`, `Under investigation`, `Action required`, `Resolved`, and `Closed`, not the brief's `Open`, `In Progress`, `Resolved`. The backend enforces the requested three-state progression through equivalent legacy labels so no existing column or frontend contract is rewritten.

## 6. Verified vs UNVERIFIED

Verified locally: `pytest tests` passed with 11 tests and one existing Starlette deprecation warning; `python -m py_compile backend/app.py backend/manage.py` passed. The tests cover AES-GCM/TOTP round trip, missing-key fail-closed behavior, transition rules, quiz scoring, retake entitlement, and module input validation. The declared `cryptography` dependency was installed into the local virtual environment.

Verified against the live local MariaDB (`10.4.32-MariaDB`): migration `008_mfa_attempts.sql` applied successfully; seeded state exposed 3 initial users, 8 modules, and 3 scenarios; MFA enrollment returned an otpauth URI, MFA enable succeeded, and a fresh MFA challenge completed normal session login; duplicate user creation returned 409; assignment, scenario submission, incident creation/update, module quiz scoring/completion, password reset, and retake request/approval all returned successful responses. The retake test also verified the required 409 message after two used attempts and successful attempt three after Investigator approval. Browser smoke verification reached the login screen, authenticated as Administrator, loaded the system overview, and rendered module management. Full button-by-button browser coverage was not completed because the browser page was not initially shared and the visible navigation click references became stale after rerender; API coverage was completed with the same live database. Existing frontend files were read only and not modified.

## 7. Known frontend mismatches left unchanged

`public/js/views/assessment.js` line 26 checks for three failed pre-training attempts and line 40 says “all three”; the backend now correctly uses two initial attempts and returns the required Investigator-contact message after both are used. No frontend edit was made because `public/` is explicitly read-only for this task.
