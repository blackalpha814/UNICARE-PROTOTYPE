# UniCare (FastAPI + MariaDB)
Educational cybersecurity-awareness training for healthcare billing staff. Fictional data only.

## Start and restore access to the application

Run commands from the project folder containing `package.json` and `compose.yaml`:

```powershell
cd C:\Users\Blackalpha\Downloads\unicare\unicare
```

Choose **one** database mode. Both options serve UniCare at http://localhost:8000. Keep Docker Desktop open while using either option.

### Option A: XAMPP MySQL

Use this mode if you want the app connected to XAMPP's database and want to view its records in phpMyAdmin.

1. Start **MySQL** in the XAMPP Control Panel; it must listen on port `3306`.
2. Ensure the XAMPP `unicare` database exists and its `unicare` user has privileges on it. The app's `.env` supplies the username/password.
3. From this project folder, start and stop the app with:

   ```powershell
   npm start
   npm stop
   ```

   `npm start` runs `docker compose -f compose.xampp.yaml up --build --pull always -d`; it builds and starts the app in the background. `npm stop` runs `docker compose -f compose.xampp.yaml down` and removes the app container. It does not remove XAMPP database files.

4. Open http://localhost:8000. To check the container and app health:

   ```powershell
   docker compose -f compose.xampp.yaml ps
   Invoke-WebRequest -Uri http://localhost:8000/health -UseBasicParsing
   ```

5. To view the XAMPP records in phpMyAdmin, open http://localhost/phpmyadmin and select the `unicare` database.

**Current XAMPP note:** The local XAMPP MySQL system privilege table `mysql.db` is corrupt, and the configured `unicare` database user currently has no database grants. A targeted repair was attempted and the original table data file was restored from a backup at `C:\xampp\mysql\data\mysql\db.MAD.unicare.bak`. XAMPP MySQL is not a verified working database for the app until an administrator repairs the Aria system table and grants the `.env` `unicare` account access to the `unicare` database. Do not delete the database directory or reset XAMPP data to fix this.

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

`UNICARE_ADMIN_*` values are used when the seeded administrator is first
created. On later starts, the seed updates the seeded account's name and role;
it does not change the stored email, password, or active state. Changing
`UNICARE_ADMIN_EMAIL` or `UNICARE_ADMIN_PASSWORD` in `.env` therefore does not
rotate an existing account's credentials. Change an existing password through
the application's account-security flow, and verify the account's active
state in account management.

Recreating the app container reruns the seed process, but changing
`UNICARE_ADMIN_EMAIL` or `UNICARE_ADMIN_PASSWORD` does not replace those
values on an existing account. Use the application's account-security flow
for an existing account; configure the variables before the first seed when
setting up a fresh database.

```powershell
docker compose up --build --pull always -d
```

If login is locked after repeated failures, wait 15 minutes for the email-and-IP login window to expire. Then sign in using the account's current email and password.

### Run without Docker

Use this only when a local MySQL/MariaDB server is running and `.env` has its connection settings.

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

For Option B, install and start Docker Desktop, then set unique, strong
`DB_PASSWORD`, `DB_ROOT_PASSWORD`, and `UNICARE_ADMIN_PASSWORD` values in
`.env`. Compose will fail if any required password is blank. Sign in with the
seeded administrator's configured email and password.

The Compose setup starts MariaDB, waits for its health check, then runs the idempotent migrations and seed before starting FastAPI. Database data is stored in the `unicare-db` named volume. Use `docker compose down` to remove the containers while keeping data, or `docker compose down -v` to remove the database volume as well.

To connect to Docker MariaDB from Database Client, use host `127.0.0.1`, port `3307`, username `unicare`, password `DB_PASSWORD` from `.env`, and database `unicare`. This differs from the XAMPP connection.

## XAMPP Database Client connection

The workspace configuration is in `.vscode/database-client-config.json`. Database Client loads it for this workspace and lists a connection named **UniCare XAMPP**. The connection uses MariaDB at `127.0.0.1:3306`, database `unicare`, and username `unicare`; enter the `DB_PASSWORD` from `.env` in the extension when prompted. The password is intentionally not stored in the workspace config.

Connect only after XAMPP MySQL is running and the `unicare` account has privileges on the database. The current `mysql.db` Aria system table corruption described under Option A prevents confirming the account connection; the extension configuration itself is ready.

## Deploy (Railway or any Docker host)
Add a MariaDB/MySQL service and set the `DB_*` and `UNICARE_*` variables on
the app service. Keep `TRUST_PROXY=0` unless the app is behind a trusted
reverse proxy. If enabling proxy trust, set `TRUST_PROXY=1` and configure
`FORWARDED_ALLOW_IPS` to the proxy's exact IP address(es) or CIDR(s); never
use `*`. Open the site over HTTPS and confirm in dev tools that the
`unicare_session` cookie shows Secure + HttpOnly before the presentation.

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
- Employees and Administrators can take published modules without prior assignment; quiz-based modules require a passing score (80%) before completion.
- Account creation is limited to 60 registered users.
- Sensitive workflow audits include source IP and user-agent metadata when available.

## MFA encryption key (local configuration)

MFA secret encryption requires `UNICARE_MFA_ENCRYPTION_KEY`, a URL-safe
Base64-encoded value containing exactly 32 random bytes. Generate one with
Python:

```powershell
python -c "import base64,secrets; print(base64.urlsafe_b64encode(secrets.token_bytes(32)).decode())"
```

Add the generated value to `.env`. The PowerShell environment-loading command
in the "Run without Docker" section makes it available to a directly run
backend. Keep the key secret and backed up; losing it prevents decrypting
enrolled MFA secrets.

The current Docker Compose files do not pass this variable from `.env` into the
app container. Setting the key in `.env` alone does not enable MFA for a
containerized app.
