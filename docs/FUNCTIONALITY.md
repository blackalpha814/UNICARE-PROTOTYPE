# UniCare Functionality Audit

**Audit date:** 2026-11-20  
**Scope:** Read-only functionality and implementation review of the current FastAPI/MariaDB application, Docker setup, frontend, migrations, tests, and the supplied `PROJECT UNICARE.md` brief.  
**Change policy:** No application, Docker, database, or test files were changed during this audit. This report is the only file created.

## Executive summary

UniCare currently starts successfully in Docker and its core authentication, session handling, database persistence, training-module completion, assessment submission, incident reporting, and administrator user-management backend are present. The health endpoint returns `200 {"ok":true}`, MariaDB is healthy, all five existing Python tests pass, and all frontend JavaScript files pass syntax checking.

The application is not functionally complete. The frontend contains many screens and buttons for workflows whose backend API routes do not exist in the current Python port. Those controls will produce HTTP 404 responses or remain empty. The most important incomplete areas are MFA, password reset, assessment retakes, scenario submissions, module quiz attempts, module authoring/review, incident updates, training assignments, and audit-log display.

There is also documentation drift: the supplied project brief describes a Node.js architecture and capabilities that do not match the current FastAPI implementation. The repository README correctly identifies several porting gaps, but it is now stale for user administration because user-management routes have been added to the current code.

## Current runtime status

The Docker deployment was inspected without changing application files or database records:

| Component | Result | Evidence |
|---|---|---|
| FastAPI app container | Running | `unicare-app-1` was `Up` |
| MariaDB container | Running and healthy | `unicare-db-1` reported `healthy` |
| HTTP health check | Working | `GET /health` returned `200 {"ok":true}` |
| Application URL | Available | `http://localhost:8000` |
| Database extension port | Published | Host `127.0.0.1:3307` maps to MariaDB `3306` |
| Python tests | Passing | 5 passed, 1 deprecation warning |
| JavaScript syntax | Passing | All files under `public/` passed `node --check` |

The existing test suite is small and security-focused. Passing it does not prove that database-backed writes, browser workflows, or every role boundary work end-to-end.

## Functionality that is implemented

### Application and deployment

- Docker builds the Python 3.12 application image and installs the requirements in `requirements.txt`.
- Compose starts MariaDB first, waits for the database health check, then starts the app.
- Startup runs `migrate`, `seed`, and Uvicorn.
- MariaDB data is persisted in the `unicare-db` named volume.
- Static frontend files are served by FastAPI from `public/`.
- `GET /health` checks an actual database query rather than only returning a process-level response.

Relevant files: [Dockerfile](./Dockerfile), [compose.yaml](./compose.yaml), [backend/manage.py](./backend/manage.py), [backend/app.py](./backend/app.py).

### Authentication and sessions

The following behavior is implemented in [backend/app.py](./backend/app.py):

- Login normalizes the email address and verifies the password with Argon2.
- Login creates a random session token and stores only its SHA-256 hash.
- Sessions have an expiry and can be revoked at logout.
- Session validation joins the session to the user and requires an active account.
- The session cookie is HttpOnly and SameSite=Strict.
- Login failures are counted per email and IP and are blocked after five failures within 15 minutes.
- State-changing requests receive an origin/host consistency check when an `Origin` header is present.
- Security response headers include `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, and a restrictive Content Security Policy.
- The frontend checks `/api/auth/session` on startup and loads authoritative state from `/api/state`.
- Logout revokes the session server-side and clears the browser cookie.

The existing tests verify cross-origin blocking, security headers, protected-route authentication, proxy HTTPS detection, and assessment-key consistency.

### Training content and assessments

- Training modules are seeded from [backend/modules_seed.json](./backend/modules_seed.json).
- Published modules are returned to employees; administrators and investigators can see broader module state through the current state query.
- Employees are blocked in the frontend from progressing to modules/scenarios before pre-training completion.
- The backend allows module completion only for authenticated administrators or employees and stores a completed assignment at 100%.
- Assessment answers are compared with server-side keys from [backend/content.json](./backend/content.json), not trusted from the browser.
- Assessment scores and attempt numbers are persisted.
- Post-training assessment access requires all eight modules to be completed for an employee.
- A pre-training assessment cannot simply be submitted repeatedly; the backend blocks subsequent attempts unless a future retake workflow is implemented.

### Incidents

- Employees and administrators can submit incidents.
- The reporter is taken from the authenticated session rather than accepted from the form.
- Category, severity, and summary are validated.
- A suitable active investigator is selected using current open-incident workload ordering.
- Incident records are persisted and an audit event is written.
- Employees can see incidents they reported; administrators can see all incidents; investigators see incidents assigned to them through the current query.

### Administrator user management

The current Python backend now contains routes matching the existing administrator frontend forms:

| Operation | Route | Status |
|---|---|---|
| Create user | `POST /api/users` | Implemented |
| Edit name, email, role | `POST /api/users/update` | Implemented |
| Activate/deactivate account | `POST /api/users/status` | Implemented |
| Reset password | `POST /api/users/password` | Implemented |

These operations require the Administrator role, validate input, hash passwords with Argon2, prevent duplicate email addresses, write audit events, and prevent an administrator from deactivating their own account. `/api/state` now supplies user records to administrators so the user-management screen can display them.

These write routes were not exercised with real data during this read-only audit. They passed Python syntax validation and the application started successfully, but a true create/update integration test should be added later.

## Functionality that is partially working

### Frontend navigation and role guards

The router and navigation menus are implemented in [public/js/core/router.js](./public/js/core/router.js) and [public/js/components/shell.js](./public/js/components/shell.js). They provide useful UI-level role and progression guards. However, the frontend guard is not a security boundary; every protected backend operation must also exist and enforce the same rule. Several screens are reachable but call missing APIs.

### Administrator and investigator state

- Administrators receive a user list from `/api/state`.
- Investigators receive an empty `users` list because the backend only returns users when `user["role"] == "Administrator"`.
- The investigator retake-approval view expects users and assessment-attempt data, so its exhausted-user section cannot work correctly for investigators.
- `auditLog`, `retakeRequests`, `incidentEvents`, `moduleVersions`, and `moduleReviewRequests` are returned as empty arrays even though corresponding database tables exist.

### Database migrations

The migration runner applies numbered SQL files and records applied versions in `schema_log`. It is adequate for the current single-container startup, but it is less robust than the migration guarantees described in the supplied project brief:

- The brief describes checksums, outcomes, and a database lock; the current runner does not implement those protections.
- SQL is split using `split(";\\n")`, which is brittle for SQL containing semicolons, different line endings, or more complex statements.
- The first migration has a special `users` table shortcut that can mark `001_initial_schema.sql` applied without validating every object in that migration.
- There is no rollback mechanism.

### Seed behavior

Seeding is idempotent for module inserts and user identity rows, but duplicate users only update the name. Changing a seeded administrator password in `.env` after the first startup will not update the existing password hash because the duplicate-user clause does not update `password_hash`.

## Functionality that is not working or not implemented

The frontend references the following API routes, but they are not defined in [backend/app.py](./backend/app.py). These are confirmed by comparing every frontend `fetch` path with the backend route inventory.

### Authentication and account security gaps

- `POST /api/auth/password-reset-request`
- `POST /api/auth/password-reset`
- `GET /api/auth/mfa/status`
- `POST /api/auth/mfa/enroll`
- `POST /api/auth/mfa/enable`
- `POST /api/auth/mfa`

The database contains tables for MFA challenges, MFA secrets, and password-reset tokens, but the current FastAPI application has no routes implementing them. The login frontend contains MFA handling that cannot complete against this backend.

### Assessments and scenarios

- `POST /api/assessments/retake-request`
- `POST /api/assessments/retake-approve`
- `POST /api/assessments/retake-deny`
- `POST /api/assessments/retake-grant`
- `POST /api/scenarios`
- `POST /api/modules/attempt`

The current backend can submit the main assessment and complete a module, but it cannot persist scenario choices, module quiz attempts, or retake requests/decisions. The UI for those actions will fail or refresh without a stored result.

### Module administration

The training administration frontend calls:

- `POST /api/modules`
- `POST /api/modules/status`

There are no matching backend routes. Module authoring, publication/status changes, review requests, and version management are therefore not operational even though the schema contains related tables.

### Assignments and incidents administration

- `POST /api/assignments` is called by the administrator training-assignment form but is missing.
- `POST /api/incidents/update` is called by incident management forms but is missing.

New incident reporting works, but investigators and administrators cannot update incident status, notes, actions, or resolution through the current API.

### Audit and reporting data

Audit events are written for several backend actions, but `/api/state` returns `auditLog: []` and does not query `audit_events`. The administrator Access Log screen therefore displays no real audit history.

Likewise, incident events, module versions, review requests, and retake requests are not loaded into state even when their tables contain records.

## Security and operational findings

### Positive controls

- Argon2 password hashing is appropriate for the current implementation.
- Session bearer tokens are random and only their hashes are stored.
- Session expiration, revocation, and active-user checks are server-side.
- The application does not trust the browser to select the incident reporter.
- Assessment answer keys remain server-side.
- User-facing dynamic text is generally passed through `escapeHtml` in the frontend.
- Role checks exist on implemented protected routes.
- The database is not exposed publicly by Compose; it is exposed only on the local host for development tooling.

### Risks and limitations

- `.env` contains development credentials and default-looking passwords. These must not be reused outside local development.
- Compose publishes MariaDB on `127.0.0.1`/all host interfaces according to the Docker port binding. Local exposure is suitable for development but should not be published on a shared or production host.
- Dependencies are unpinned in [requirements.txt](./requirements.txt), reducing reproducibility and making supply-chain review harder.
- The database application user appears to have broad initialization access; production should separate migration privileges from runtime privileges.
- The unauthenticated `/health` endpoint reveals whether the database is available. This is usually acceptable for local deployment but should be assessed behind production monitoring.
- Origin checking allows requests with no `Origin` header. That may be acceptable for non-browser clients, but sensitive deployments should define an explicit CSRF strategy and test proxy behavior.
- The Docker command trusts `X-Forwarded-Proto` when `TRUST_PROXY=1`; this must only be enabled behind a trusted proxy that overwrites forwarded headers.
- There is no demonstrated backup, restore, migration rollback, monitoring, rate-limit observability, or log retention process.

## Documentation consistency

The supplied [PROJECT UNICARE.md](C:/Users/Blackalpha/OneDrive/Desktop/PROJECT%20UNICARE.md) describes the earlier Node.js architecture (`server.js`, `Server/api.js`, Node `scrypt`, optional TOTP). The current repository is a Python/FastAPI port using [backend/app.py](./backend/app.py), Argon2, and a smaller implemented route set. The brief is useful as a product and security intent document, but it should not be treated as an accurate current implementation inventory.

The repository [README.md](./README.md) is closer to the current implementation, but its “Not yet ported” list is stale regarding user management because the four user-management routes now exist. It is still accurate that most MFA, reset, retake, module administration, incident update, assignment, quiz, and scenario routes remain absent.

## Recommended priority order

1. Add integration tests for login, session expiry/revocation, administrator user creation, duplicate email rejection, account deactivation, and password reset by an administrator.
2. Complete the endpoints already called by the frontend, starting with incident updates, assignments, scenarios, module attempts, and retake persistence.
3. Implement state loading for audit events, incident events, retake requests, module versions, and review requests so existing screens show authoritative records.
4. Implement MFA and password-reset flows only with complete token/challenge expiry, single-use enforcement, rate limits, and recovery testing.
5. Add browser-level tests for each role and for blocked direct API calls, not only router navigation.
6. Pin dependencies, replace development secrets, document backup/restore, and review database privileges before any non-local deployment.
7. Update the README and project brief so they distinguish implemented Python functionality from the previous Node design.

## Final assessment

**Overall status: functional prototype with a working core, not a complete system.**

The deployed core is sufficient for login, role-aware navigation, training content, server-scored assessments, module completion, incident creation, and administrator account creation/maintenance. The visible frontend substantially overstates the current backend feature set because many navigation items and forms are present without corresponding routes. The application should be treated as an educational prototype using fictional data only until the missing API workflows, integration tests, operational controls, and documentation alignment are completed.
