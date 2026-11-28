# UniCare Secure Billing Awareness Framework

**UniCare** is a cybersecurity-awareness training prototype for healthcare
billing teams. It provides short training modules, assessments, realistic
decision scenarios, and incident-reporting workflows.

> **Prototype notice:** Use fictional data only. This project has not been
> assessed or approved for handling real patient information or production
> healthcare operations.

![UniCare sign-in page](docs/Screen%20shots/applications%20landing%20page.png)

## Features

- Role-based screens for Employees, Administrators, and Incident Investigators.
- Eight seed training modules about billing-related security risks.
- Pre- and post-training assessments, with server-side answer scoring.
- Module quizzes and completion tracking; quiz modules require a score of at
  least 80% to complete.
- Three interactive billing decision scenarios.
- Incident reporting and investigator workflow.
- Module authoring, publishing, archiving, and review workflows.
- Account management with a maximum of 60 registered accounts.
- Session authentication, Argon2 password hashing, optional TOTP multi-factor
  authentication, login throttling, and security headers.

Employees complete the pre-training assessment before accessing modules.
Completing eight modules unlocks the post-training assessment; completing three
modules unlocks incident reporting. Published modules can be taken without a
separate administrator assignment.

## User roles

| Role | Main capabilities |
| --- | --- |
| **Employee** | Complete assessments and published training, practice scenarios, track progress, report incidents, and manage account security. |
| **Administrator** | Manage accounts, assign training, review system summaries, manage incident records, and manage module drafts/archiving. |
| **Incident Investigator** | Manage and publish training content, review retake requests, review compliance information, and update assigned incidents. |

## Technology

- **Frontend:** HTML, CSS, and vanilla JavaScript ES modules.
- **Backend:** Python 3.12, FastAPI, and Uvicorn.
- **Database:** MariaDB 11.4 (or a compatible MySQL/MariaDB server).
- **Deployment:** Docker and Docker Compose.

The browser is served by FastAPI and communicates with it through same-origin
`/api/*` requests. The browser does not connect directly to the database.
MariaDB is the source of truth for accounts, assessments, module results, and
incident records.

## Run locally

The recommended development setup uses Docker Compose with a local MariaDB
container. You need Docker with the Compose plugin. Create a private `.env`
from `.env.example`, set unique strong values for `DB_PASSWORD`,
`DB_ROOT_PASSWORD`, and `UNICARE_ADMIN_PASSWORD`, and set the Administrator
account values before starting the project. Compose refuses to start if a
required password is blank. Operating-system-specific
environment setup, XAMPP, direct Python runs, database clients, and
troubleshooting instructions are in
[`Configurations .md`](<Configurations .md>).

Start the application and database with:

```sh
docker compose up --build
```

Open <http://localhost:8000>. The app applies migrations and seeds the
configured Administrator and training modules at startup. Stop with `Ctrl+C`
or `docker compose down`; the latter retains the database volume. Removing the
database volume also deletes its data.

The Docker MariaDB and XAMPP modes use separate databases and do not share
records.

## Tests

Install the development dependencies and run the test suite:

```sh
python -m pip install -r requirements-dev.txt
python -m pytest tests
```

The tests cover security behavior, backend workflow rules, account registration,
and training module quiz/completion endpoints. They do not replace end-to-end
testing against a configured database and browser.

## Deployment notes

The Docker image runs database migrations and seed setup before starting
Uvicorn. For a hosted deployment, provide a managed MySQL/MariaDB database and
set the `DB_*` and `UNICARE_*` values through the hosting platform's secret
environment-variable settings. Configure HTTPS and set `TRUST_PROXY=1` only
when the app is behind a trusted reverse proxy that supplies correct forwarded
headers. Set `FORWARDED_ALLOW_IPS` to the proxy's exact IP address(es) or
CIDR(s); never use `*`. Do not deploy the example passwords or expose a
development database as a public service.

## Project layout

```text
backend/
  app.py                 FastAPI routes, authentication, business rules, DB access
  content.json           Assessment questions/answer keys and scenario content
  manage.py              Database migration and seed commands
  modules_seed.json      Initial training module content
  migrations/            Ordered MariaDB/MySQL schema changes
public/
  index.html             Browser document shell
  css/styles.css         Layout and visual styles
  js/
    main.js              Frontend startup and session check
    core/                Application state, routing, and rendering
    components/          Shared navigation shell and page heading
    services/            API, authentication, modules, and progress helpers
    views/               Login and role-specific application screens
    data/                Browser-side reference content
docs/                    Architecture, feature, workflow, and file guides
tests/                   Python automated tests
Dockerfile               Application image and container startup
compose.yaml             App plus Docker-managed MariaDB
compose.xampp.yaml       App connected to host XAMPP MySQL/MariaDB
```

For a guided explanation of the landing page, frontend rendering flow, backend
routes, and important code sections, see
[`docs/FILES_EXPLAINED.md`](docs/FILES_EXPLAINED.md). The higher-level system
overview is in [`docs/ARCHITECTURE.md`](docs/ARCHITURE.md).

## Prototype limitations and publishing notes

- Password reset sends one-time links to `UNICARE_RECOVERY_EMAIL` through the
  configured SMTP server. For Gmail, create an App Password and set it as
  `UNICARE_SMTP_PASSWORD` in the local `.env`; do not commit that secret.
- The 60-account limit applies to total registered accounts.
- Local Compose defaults are for development. Configure strong secrets and a
  trusted HTTPS deployment before exposing the app beyond a local machine.
- Password reset responses do not disclose reset tokens. Configure
  `UNICARE_PUBLIC_URL` to the app's HTTPS URL when deploying beyond localhost.
- Do not commit `.env`, credentials, MFA keys, database dumps, or real personal
  information. Review all files being staged before publishing the repository.
- No `LICENSE` file is currently included. Add a license if you intend to grant
  others permission to reuse or redistribute this project.
