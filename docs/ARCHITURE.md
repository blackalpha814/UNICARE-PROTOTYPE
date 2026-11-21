# UniCare Architecture

## System shape

UniCare is a **three-tier, monolithic web application** for cybersecurity-awareness training of healthcare billing staff. It is not a microservice system.

```text
Browser (single-page application)
          | HTTPS/HTTP :8000, same-origin fetch + session cookie
          v
FastAPI application container / process
  |- serves HTML, CSS and JavaScript
  |- authenticates, authorizes and validates API requests
  |- calculates assessment/module results
  `- reads and writes operational records
          | MySQL protocol :3306
          v
MariaDB or MySQL database
```

The browser never connects to the database. It calls `/api/*`; FastAPI is the only component that uses database credentials.

## Application layers

| Layer | Implementation | Responsibility |
| --- | --- | --- |
| Presentation | `public/` vanilla ES modules, CSS, and HTML | Login, role-specific screens, forms, progress, dashboards, and client-side navigation. |
| API and business logic | `backend/app.py` using FastAPI | Static-file delivery, protected API endpoints, role checks, validation, workflow rules, session handling, scoring, and audit logging. |
| Persistence | MariaDB/MySQL through PyMySQL | Stores users, sessions, training, assessments, incidents, MFA/reset records, and audit history. |
| Database lifecycle | `backend/manage.py` and `backend/migrations/` | Applies idempotent schema migrations and seeds configured accounts/modules at startup. |

The frontend first calls `/api/auth/session`. If authenticated, it loads `/api/state`, which returns the data required for the user’s permitted screens. Write actions call specific POST endpoints; the browser does not persist business records in local storage.

## Network architecture

### Docker-managed database mode

```text
Browser --> http://localhost:8000 --> app container
                                      | db:3306 (private Compose network)
                                      v
                                  MariaDB container
                                      |
                         host access: localhost:3307
```

`compose.yaml` exposes the application on port 8000 and maps the database’s internal port 3306 to host port 3307. MariaDB data is held in the `unicare-db` Docker volume. The application waits for the database health check before it starts.

### XAMPP database mode

```text
Browser --> http://localhost:8000 --> app container
                                      | host.docker.internal:3306
                                      v
                                XAMPP MySQL/MariaDB
                                      |
                            phpMyAdmin: localhost/phpmyadmin
```

`compose.xampp.yaml` starts only the application container. It connects through Docker Desktop to XAMPP MySQL on its default port, 3306. phpMyAdmin is an administration tool for this same XAMPP database; it is not part of the UniCare application. Docker MariaDB and XAMPP MySQL are separate databases and do not replicate data to one another.

## Core functionality

| Area | What UniCare does |
| --- | --- |
| Identity | Login/logout, database-backed sessions, password reset workflow, TOTP MFA enrollment and verification. |
| Roles | Enforces `Administrator`, `Employee`, and `Incident Investigator` permissions on the server and limits navigation in the browser. |
| Training | Creates, versions, publishes, archives, assigns, attempts, and completes training modules. |
| Assessments | Records pre/post assessment attempts, scores them server-side, requires 80% to pass, and restricts the employee post-assessment until eight modules are completed. |
| Retakes | Lets employees request a pre-assessment retake; investigators or administrators approve, deny, or grant it. |
| Scenarios | Records a user’s selected response and safety feedback for each scenario. |
| Incidents | Lets employees/admins report incidents, automatically selects the least-loaded active investigator, and tracks investigation updates and status history. |
| Administration | Manages users, assignments, modules, incident records, compliance information, and audit history. |

## Data model

`users` is the central entity. It relates to `sessions`, `user_mfa`, `password_reset_tokens`, `training_assignments`, `assessment_attempts`, `scenario_results`, `incidents`, and `audit_events`.

Training content is held in `training_modules`; immutable content snapshots are in `module_versions`; employee work is recorded in `training_assignments` and `module_attempts`. Incident reporting uses `incidents` plus `incident_events`. `audit_events` records security- and workflow-significant actions. JSON columns store variable training content and answer/detail payloads while the relational tables retain identities, permissions, timestamps, and queryable workflow state.

## Security controls

- Passwords use Argon2 hashes; browser sessions store only a random token, while the database stores its SHA-256 hash.
- Session cookies are `HttpOnly`, `SameSite=Strict`, and marked `Secure` when the request is HTTPS (or trusted proxy HTTPS is configured).
- Every protected endpoint resolves the user from the session and checks role permissions on the server.
- All write requests apply an Origin-to-host check; parameterized SQL is used for database values.
- Login failures are stored and rate-limited per email and IP: five failures within 15 minutes block further attempts for that window.
- Responses add CSP, `X-Frame-Options: DENY`, `nosniff`, and `no-referrer` headers. API responses are marked `no-store`.

## Deployment boundary

For local development, expose port 8000 only to the local machine and keep database credentials in `.env`. In production, place the application behind HTTPS, configure `TRUST_PROXY=1` only when the reverse proxy supplies trustworthy forwarded headers, and use a managed/isolated database rather than exposing a development database port.
