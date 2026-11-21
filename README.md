# UniCare (FastAPI + MariaDB)
Educational cybersecurity-awareness training for healthcare billing staff. Fictional data only.

## Start and restore access to the application

Run commands from the project folder containing `compose.yaml`. In PowerShell, go there with:

```powershell
cd C:\Users\Blackalpha\Downloads\unicare\unicare
```

Choose **one** database mode. Both options serve UniCare at http://localhost:8000. Keep Docker Desktop open while using either option.

### Option A: XAMPP MySQL

Use this mode if you want the app connected to XAMPP's database and want to view its records in phpMyAdmin.

1. Start **MySQL** in the XAMPP Control Panel; it must listen on port `3306`.
2. Make sure the XAMPP MySQL server has the `unicare` database and a user matching `DB_USER` and `DB_PASSWORD` in `.env`.
3. Start/rebuild the app container:

   ```powershell
   docker compose -f compose.xampp.yaml up --build
   ```

4. Open http://localhost:8000. To stop the foreground process, press `Ctrl+C`; then remove its container with:

   ```powershell
   docker compose -f compose.xampp.yaml down
   ```

5. To start it in the background instead, use:

   ```powershell
   docker compose -f compose.xampp.yaml up --build --pull always -d
   ```

   Check status and app health with:

   ```powershell
   docker compose -f compose.xampp.yaml ps
   Invoke-WebRequest -Uri http://localhost:8000/health -UseBasicParsing
   ```

   Stop the background container with `docker compose -f compose.xampp.yaml down`.

### Option B: Docker MariaDB

Use this mode if you want Compose to run both UniCare and its own MariaDB database. This database is separate from XAMPP.

1. Start/rebuild both containers in the foreground:

   ```powershell
   docker compose up --build
   ```

   Or start them in the background and always pull service images first:

   ```powershell
   docker compose up --build --pull always -d
   ```

2. Open http://localhost:8000. Check container state and health with:

   ```powershell
   docker compose ps
   Invoke-WebRequest -Uri http://localhost:8000/health -UseBasicParsing
   ```

   The health response should be `{"ok":true}`. Stop foreground mode with `Ctrl+C`; stop/remove the containers with:

   ```powershell
   docker compose down
   ```

   `docker compose down` retains the database volume. To also erase the database and all its records, use `docker compose down -v`.

### If the application does not open

The most common cause of losing access is that Docker Desktop or the UniCare containers were stopped. Docker Desktop must be running, and both containers must be healthy before opening the application.

From the project folder, restore the Docker MariaDB stack:

```powershell
docker compose up --build --pull always -d
```

Then check the containers and recent app logs:

```powershell
docker compose ps
docker compose logs --tail 100 app
docker compose logs --tail 100 db
```

Verify the application:

```powershell
Invoke-WebRequest -Uri http://localhost:8000/health -UseBasicParsing
```

The response must contain `{"ok":true}`. Open http://localhost:8000 and sign in using `UNICARE_ADMIN_EMAIL` and `UNICARE_ADMIN_PASSWORD` from `.env`.

For Docker MariaDB mode, `restart: unless-stopped` restores the containers after Docker Desktop restarts. Docker Desktop itself must be started after a complete operating-system shutdown or when it has been quit manually.

For XAMPP mode, start XAMPP MySQL and verify it listens on port `3306`, then restore the app with:

```powershell
docker compose -f compose.xampp.yaml up --build --pull always -d
```

The app container must be running and publish host port `8000`.

### Restore access with changed seed credentials

Seeded accounts are configured by `UNICARE_ADMIN_*`, and startup now synchronizes the configured administrator name, email, role, password, and active state.

After changing `UNICARE_ADMIN_EMAIL` or `UNICARE_ADMIN_PASSWORD` in `.env`, rebuild or recreate the app container so the new values are seeded:

```powershell
docker compose up --build --pull always -d
```

If login is locked after repeated failures, wait 15 minutes for the email-and-IP login window to expire. Then sign in with the values in `.env`.

### Run without Docker

Use this only when a local MySQL/MariaDB server is already running and `.env` has its connection settings.

```powershell
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
Get-Content .env | ForEach-Object { if ($_ -match '^([^#=]+)=(.*)$') { Set-Item -Path "Env:$($matches[1])" -Value $matches[2] } }
python -m backend.manage migrate
python -m backend.manage seed
python -m uvicorn backend.app:app --port 8000
```

Use `Ctrl+C` to stop the local server. Tests can run with `pytest tests`.

## Docker database details

For Option B, install and start Docker Desktop, then set non-default `DB_PASSWORD`, `DB_ROOT_PASSWORD`, and `UNICARE_ADMIN_PASSWORD` values in `.env`. Sign in with `UNICARE_ADMIN_EMAIL` and `UNICARE_ADMIN_PASSWORD` from `.env`.

The Compose setup starts MariaDB, waits for its health check, then runs the idempotent migrations and seed before starting FastAPI. Database data is stored in the `unicare-db` named volume. Stop it with `Ctrl+C`; use `docker compose down` to remove the containers while keeping data, or `docker compose down -v` to remove the database volume as well.

To connect to MariaDB from a local database extension, use host `127.0.0.1`, port `3307`, username `unicare`, password `DB_PASSWORD` from `.env`, and database `unicare`. The port is mapped to the container's internal port 3306 by Compose.

## Deploy (Railway or any Docker host)
Add a MariaDB/MySQL service, set the `DB_*` and `UNICARE_*` variables on the app service, set `TRUST_PROXY=1`, deploy the Dockerfile. Open the site over HTTPS and confirm in dev tools that the `unicare_session` cookie shows Secure + HttpOnly before the presentation.

## Layout
- `backend/app.py` routes, session auth, CSRF origin check, login lockout, security headers
- `backend/manage.py` idempotent migrate/seed; `backend/migrations/` SQL; `backend/content.json` server-side answer keys
- `public/` original frontend, unchanged

## Security changes vs the Node version
argon2id hashes; session tokens stored as SHA-256; session 2h (was 8h); SameSite=Strict; login lockout (5 failures / 15 min per email+IP); Origin check on every write; CSP, X-Frame-Options, nosniff; Secure cookie follows X-Forwarded-Proto when TRUST_PROXY=1.

## Not yet ported from the Node server
Ported in the FastAPI backend: MFA enrollment/enable/login, password reset and self-service password change, user create/edit/deactivate/reset, assessment retake request/approve/deny/grant, module authoring/status/review, incident status updates, `/api/assignments`, module quiz attempts, module completion, and scenario submission.

Known frontend mismatch left unchanged: `public/js/views/assessment.js` still describes three pre-training attempts and its exhausted-state copy, while the backend now grants two initial attempts as required. The backend response tells the user to contact an Investigator after both attempts; the visual copy must be updated in a future frontend change.

## Newly implemented workflow hardening

- Password-reset responses no longer disclose reset tokens; successful resets revoke sessions and reset MFA enrollment.
- Employee `/api/state` responses no longer include the audit log or other users' records.
- Post-training assessments require eight completed modules for Employees and Administrators.
- Investigators cannot reassign incidents through the shared incident update route.
- Module rejection restores archived modules to published; approval keeps them archived.
- Retake approvals/grants create consumed entitlements for exactly two additional attempts.
- Module attempt and completion routes require an assignment for the published module version.
- Sensitive workflow audits include source IP and user-agent metadata when available.
