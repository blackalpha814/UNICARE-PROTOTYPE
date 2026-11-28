"""UniCare API (FastAPI + MariaDB). Same /api contract as the original Node server."""
import asyncio, base64, hashlib, hmac, ipaddress, json, logging, os, secrets, smtplib, ssl, struct, time
from datetime import datetime, timedelta
from contextlib import contextmanager
from email.message import EmailMessage
from pathlib import Path
from urllib.parse import quote

import pymysql, pymysql.cursors
from argon2 import PasswordHasher
from argon2.exceptions import VerifyMismatchError
from fastapi import Depends, FastAPI, HTTPException, Request, Response
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

ROOT = Path(__file__).resolve().parent.parent
CONTENT = json.loads((ROOT / "backend/content.json").read_text())
ENV = os.environ.get
SESSION_HOURS = float(ENV("SESSION_HOURS", "2"))
MAX_FAILS, LOCK_SECONDS = 5, 900
MAX_REGISTERED_USERS = 60
USER_CAPACITY_LOCK = "unicare_user_capacity"
logger = logging.getLogger(__name__)
ph = PasswordHasher()
DUMMY_PASSWORD_HASH = ph.hash("unicare-dummy-password")
ADMIN, EMP, INV = "Administrator", "Employee", "Incident Investigator"


@contextmanager
def db():
    conn = pymysql.connect(host=ENV("DB_HOST", "127.0.0.1"), port=int(ENV("DB_PORT", "3306")),
                           user=ENV("DB_USER", "unicare"), password=ENV("DB_PASSWORD", ""),
                           database=ENV("DB_NAME", "unicare"), autocommit=True,
                           cursorclass=pymysql.cursors.DictCursor)
    try:
        yield conn.cursor()
    finally:
        conn.close()


def audit(c, actor, action, kind, ref=None, details=None, source_ip=None, user_agent=None):
    c.execute("""INSERT INTO audit_events
                 (actor_id,action,entity_type,entity_id,details_json,source_ip,user_agent)
                 VALUES (%s,%s,%s,%s,%s,%s,%s)""",
              (actor, action, kind, ref, json.dumps(details) if details else None,
               source_ip, str(user_agent or "")[:512] or None))


def trusted_proxy_ips():
    values = []
    for name in ("TRUSTED_PROXY_IPS", "TRUST_PROXY_IPS", "FORWARDED_ALLOW_IPS"):
        values.extend(v.strip() for v in ENV(name, "").split(",") if v.strip())
    if ENV("TRUST_PROXY", "") != "1":
        values.extend(v.strip() for v in ENV("TRUST_PROXY", "").split(",") if v.strip())
    return values


def request_audit_context(request):
    direct_ip = request.client.host if request.client else None
    ip = direct_ip
    trusted = False
    if direct_ip:
        try:
            direct_address = ipaddress.ip_address(direct_ip)
            for configured in trusted_proxy_ips():
                try:
                    if "/" in configured:
                        trusted = direct_address in ipaddress.ip_network(configured, strict=False)
                    else:
                        trusted = direct_address == ipaddress.ip_address(configured)
                except ValueError:
                    continue
                if trusted:
                    break
        except ValueError:
            pass
    if trusted:
        forwarded = request.headers.get("x-forwarded-for", "").split(",")[0].strip()
        if forwarded:
            try:
                ip = str(ipaddress.ip_address(forwarded))
            except ValueError:
                ip = direct_ip
    return ip, request.headers.get("user-agent")


def check_origin(request: Request):
    origin = request.headers.get("origin")
    if origin:
        host = request.headers.get("x-forwarded-host") or request.headers.get("host")
        if origin.split("://", 1)[-1].rstrip("/") != (host or "").rstrip("/"):
            raise HTTPException(403, "Cross-origin request blocked.")


def mfa_key():
    raw = ENV("UNICARE_MFA_ENCRYPTION_KEY", "")
    try:
        key = base64.urlsafe_b64decode(raw + "=" * (-len(raw) % 4))
    except (ValueError, TypeError):
        key = b""
    if len(key) != 32:
        raise HTTPException(503, "MFA is not configured securely.")
    return key


def encrypt_mfa_secret(secret):
    nonce = secrets.token_bytes(12)
    return nonce + AESGCM(mfa_key()).encrypt(nonce, secret.encode(), None)


def decrypt_mfa_secret(ciphertext):
    try:
        value = bytes(ciphertext)
        return AESGCM(mfa_key()).decrypt(value[:12], value[12:], None).decode()
    except (HTTPException, ValueError, TypeError, UnicodeDecodeError):
        return None


def score_answers(answers, key):
    if not isinstance(answers, list) or len(answers) != len(key):
        raise HTTPException(400, "Every question must be answered.")
    try:
        answers = [int(value) for value in answers]
    except (TypeError, ValueError):
        raise HTTPException(400, "Every answer must be a valid choice.")
    if any(value not in (0, 1, 2) for value in answers):
        raise HTTPException(400, "Every answer must be a valid choice.")
    return round(sum(answer == expected for answer, expected in zip(answers, key)) / len(key) * 100)


def pre_attempt_allowed(attempt_count, approved_retakes):
    return attempt_count < (2 + (approved_retakes * 2))


def valid_incident_transition(current, target):
    # The existing schema uses its legacy labels; these are the equivalent workflow states.
    aliases = {"New": "Open", "Acknowledged": "In Progress", "Under investigation": "In Progress",
               "Action required": "In Progress", "Closed": "Resolved"}
    current, target = aliases.get(current, current), aliases.get(target, target)
    return current == target or (current, target) in {
        ("Open", "In Progress"), ("In Progress", "Resolved")}


def valid_module_review_transition(module_status, decision):
    if module_status != "archived":
        return False
    return decision in ("approved", "rejected")


def valid_incident_reassignment(role, field_present, current_assignee, requested_assignee):
    if role != INV:
        return True
    if not field_present:
        return True
    return requested_assignee == current_assignee


def post_assessment_allowed(completed_module_count):
    return completed_module_count >= 8


app = FastAPI(title="UniCare", docs_url=None, redoc_url=None)


@app.middleware("http")
async def security(request: Request, call_next):
    # CSRF: state-changing requests must come from our own origin (SameSite is not enough).
    if request.method not in ("GET", "HEAD", "OPTIONS"):
        try:
            check_origin(request)
        except HTTPException as exc:
            return JSONResponse({"error": exc.detail}, exc.status_code)
    resp = await call_next(request)
    resp.headers.update({
        "X-Content-Type-Options": "nosniff", "X-Frame-Options": "DENY", "Referrer-Policy": "no-referrer",
        "Content-Security-Policy": "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'",
    })
    if request.url.path.startswith("/api/"):
        resp.headers["Cache-Control"] = "no-store"
    return resp


def is_https(request: Request) -> bool:
    # Behind Railway/any TLS proxy the socket is plain HTTP; trust X-Forwarded-Proto only if enabled.
    if ENV("TRUST_PROXY") == "1":
        return request.headers.get("x-forwarded-proto", "").split(",")[0].strip() == "https"
    return request.url.scheme == "https"


def current_user(request: Request):
    token = request.cookies.get("unicare_session")
    if not token:
        raise HTTPException(401, "Authentication required.")
    with db() as c:
        c.execute("""SELECT u.id,u.name,u.email,u.role FROM sessions s JOIN users u ON u.id=s.user_id
                     WHERE s.token_hash=%s AND s.revoked_at IS NULL AND s.expires_at>NOW(3) AND u.is_active=TRUE""",
                  (hashlib.sha256(token.encode()).hexdigest(),))
        user = c.fetchone()
    if not user:
        raise HTTPException(401, "Session expired.")
    return user


def need(user, *roles):
    if user["role"] not in roles:
        raise HTTPException(403, "You do not have permission for this action.")


@app.exception_handler(HTTPException)
async def http_error(_, exc):
    return JSONResponse({"error": exc.detail}, exc.status_code)


def public(u):
    return {"id": u["id"], "name": u["name"], "email": u["email"], "role": u["role"], "isAdmin": u["role"] == ADMIN}


VALID_ROLES = {ADMIN, EMP, INV}


def validate_user_payload(body, password_required=True):
    name = str(body.get("name", "")).strip()
    email = str(body.get("email", "")).strip().lower()
    role = str(body.get("role", "")).strip()
    password = str(body.get("password", ""))
    if not name or len(name) > 160:
        raise HTTPException(400, "A valid name is required.")
    if not email or len(email) > 254 or "@" not in email:
        raise HTTPException(400, "A valid email address is required.")
    if role not in VALID_ROLES:
        raise HTTPException(400, "A valid role is required.")
    if password_required and len(password) < 8:
        raise HTTPException(400, "The password must be at least 8 characters.")
    if password and len(password) < 8:
        raise HTTPException(400, "The password must be at least 8 characters.")
    return name, email, role, password


def json_object(value):
    try:
        return json.loads(value) if isinstance(value, str) else (value or {})
    except (TypeError, ValueError):
        return {}


def totp_code(secret, timestamp=None):
    secret = str(secret or "")
    secret += "=" * ((8 - len(secret) % 8) % 8)
    timestamp = int(timestamp or time.time()) // 30
    digest = hmac.new(base64.b32decode(secret), struct.pack(">Q", timestamp), hashlib.sha1).digest()
    offset = digest[-1] & 0x0F
    number = struct.unpack(">I", digest[offset:offset + 4])[0] & 0x7FFFFFFF
    return f"{number % 1000000:06d}"


def verify_totp(secret, code):
    try:
        return bool(secret and code and any(hmac.compare_digest(totp_code(secret, time.time() + (offset * 30)), str(code)) for offset in (-1, 0, 1)))
    except (TypeError, ValueError):
        return False


def issue_session(c, user_id):
    token = secrets.token_urlsafe(32)
    c.execute("INSERT INTO sessions (user_id,token_hash,expires_at) VALUES (%s,%s,DATE_ADD(NOW(3), INTERVAL %s SECOND))",
              (user_id, hashlib.sha256(token.encode()).hexdigest(), int(SESSION_HOURS * 3600)))
    return token


@app.get("/health")
def health():
    with db() as c:
        c.execute("SELECT 1")
    return {"ok": True}


@app.post("/api/auth/login")
async def login(request: Request, response: Response):
    body = await request.json()
    email, pw = str(body.get("email", "")).strip().lower(), str(body.get("password", ""))
    ip, _ = request_audit_context(request)
    with db() as c:
        # Rate limit per email+IP: lock after MAX_FAILS failures inside the window.
        c.execute("""SELECT COUNT(*) n FROM login_attempts WHERE email=%s AND ip=%s AND succeeded=FALSE
                     AND attempted_at>DATE_SUB(NOW(3), INTERVAL %s SECOND)""", (email, ip, LOCK_SECONDS))
        if c.fetchone()["n"] >= MAX_FAILS:
            raise HTTPException(429, "Too many attempts. Try again in 15 minutes.")
        c.execute("SELECT * FROM users WHERE email=%s AND is_active=TRUE", (email,))
        user, ok = c.fetchone(), False
        try:  # always hash-verify (dummy on unknown user) so timing doesn't reveal accounts
            password_hash = user["password_hash"] if user else DUMMY_PASSWORD_HASH
            ph.verify(password_hash, pw)
            ok = bool(user)
        except (VerifyMismatchError, Exception):
            ok = False
        c.execute("INSERT INTO login_attempts (email,ip,succeeded) VALUES (%s,%s,%s)", (email, ip, ok))
        if not ok:
            raise HTTPException(401, "Invalid email or password.")
        c.execute("SELECT secret_ciphertext,enabled FROM user_mfa WHERE user_id=%s", (user["id"],))
        mfa = c.fetchone()
        if mfa and mfa["enabled"]:
            challenge = secrets.token_urlsafe(32)
            c.execute("INSERT INTO mfa_challenges (id,user_id,challenge_hash,expires_at) VALUES (%s,%s,%s,DATE_ADD(NOW(3), INTERVAL 5 MINUTE))",
                      (hashlib.sha256(challenge.encode()).hexdigest(), user["id"], hashlib.sha256(challenge.encode()).hexdigest()))
            return JSONResponse({"error": "MFA verification required.", "code": "MFA_REQUIRED", "challengeId": challenge}, status_code=403)
        token = issue_session(c, user["id"])
        ip, user_agent = request_audit_context(request)
        audit(c, user["id"], "auth.login", "user", user["id"], source_ip=ip, user_agent=user_agent)
    response.set_cookie("unicare_session", token, httponly=True, samesite="strict",
                        secure=is_https(request), max_age=int(SESSION_HOURS * 3600), path="/")
    return {"user": public(user)}


@app.post("/api/auth/logout")
def logout(request: Request, response: Response):
    token = request.cookies.get("unicare_session")
    if token:
        with db() as c:
            c.execute("UPDATE sessions SET revoked_at=NOW(3) WHERE token_hash=%s", (hashlib.sha256(token.encode()).hexdigest(),))
    response.delete_cookie("unicare_session", path="/")
    return {"loggedOut": True}


def recovery_email_settings():
    recovery_email = ENV("UNICARE_RECOVERY_EMAIL", "").strip()
    smtp_user = ENV("UNICARE_SMTP_USER", "").strip()
    smtp_password = ENV("UNICARE_SMTP_PASSWORD", "")
    smtp_host = ENV("UNICARE_SMTP_HOST", "smtp.gmail.com").strip()
    if not recovery_email or not smtp_user or not smtp_password or not smtp_host:
        raise HTTPException(503, "Password recovery email is not configured.")

    try:
        smtp_port = int(ENV("UNICARE_SMTP_PORT", "587"))
    except ValueError as exc:
        raise HTTPException(503, "Password recovery email is not configured.") from exc
    if not 1 <= smtp_port <= 65535:
        raise HTTPException(503, "Password recovery email is not configured.")

    public_url = ENV("UNICARE_PUBLIC_URL", "http://localhost:8000").strip().rstrip("/")
    if not public_url.startswith(("https://", "http://")):
        raise HTTPException(503, "Password recovery email is not configured.")
    return recovery_email, smtp_host, smtp_port, smtp_user, smtp_password, public_url


def send_password_recovery_email(account_email, token, settings):
    recovery_email, smtp_host, smtp_port, smtp_user, smtp_password, public_url = settings
    message = EmailMessage()
    message["Subject"] = "UniCare password reset"
    message["From"] = smtp_user
    message["To"] = recovery_email
    message.set_content(
        f"A password reset was requested for {account_email}.\n\n"
        f"Use this one-time link within 30 minutes:\n"
        f"{public_url}/?reset={quote(token, safe='')}\n\n"
        "If you did not request this, you can ignore this message."
    )

    with smtplib.SMTP(smtp_host, smtp_port, timeout=10) as server:
        server.starttls(context=ssl.create_default_context())
        server.login(smtp_user, smtp_password)
        server.send_message(message)


@app.post("/api/auth/password-reset-request")
async def password_reset_request(request: Request):
    mail_settings = recovery_email_settings()
    email = str((await request.json()).get("email", "")).strip().lower()
    ip, user_agent = request_audit_context(request)
    with db() as c:
        c.execute("""SELECT COUNT(*) n FROM password_reset_requests
                     WHERE email=%s AND ip=%s
                     AND requested_at>DATE_SUB(NOW(3), INTERVAL %s SECOND)""",
                  (email, ip, LOCK_SECONDS))
        if c.fetchone()["n"] >= MAX_FAILS:
            raise HTTPException(429, "Too many reset requests. Try again in 15 minutes.")
        c.execute("INSERT INTO password_reset_requests (email,ip) VALUES (%s,%s)", (email, ip))
        c.execute("SELECT id FROM users WHERE email=%s AND is_active=TRUE", (email,))
        user = c.fetchone()
        if user:
            token = secrets.token_urlsafe(32)
            c.execute("UPDATE password_reset_tokens SET used_at=NOW(3) WHERE user_id=%s AND used_at IS NULL", (user["id"],))
            c.execute("INSERT INTO password_reset_tokens (user_id,token_hash,expires_at) VALUES (%s,%s,DATE_ADD(NOW(3), INTERVAL 30 MINUTE))", (user["id"], hashlib.sha256(token.encode()).hexdigest()))
            audit(c, user["id"], "auth.password.reset.request", "user", user["id"],
                  source_ip=ip, user_agent=user_agent)
            try:
                await asyncio.to_thread(send_password_recovery_email, email, token, mail_settings)
            except (smtplib.SMTPException, OSError) as exc:
                c.execute("UPDATE password_reset_tokens SET used_at=NOW(3) WHERE user_id=%s AND used_at IS NULL", (user["id"],))
                logger.error("Password recovery email delivery failed: %s", exc)
    return {"message": "If the account exists, password recovery instructions will be handled by the configured recovery channel."}


@app.post("/api/auth/password-reset")
async def password_reset(request: Request):
    body = await request.json()
    token, password = str(body.get("token", "")), str(body.get("password", ""))
    if len(password) < 12:
        raise HTTPException(400, "The password must be at least 12 characters.")
    with db() as c:
        token_hash = hashlib.sha256(token.encode()).hexdigest()
        c.execute("UPDATE password_reset_tokens SET used_at=NOW(3) WHERE token_hash=%s AND used_at IS NULL AND expires_at>NOW(3)", (token_hash,))
        if getattr(c, "rowcount", 1) != 1:
            raise HTTPException(400, "The reset token is invalid or expired.")
        c.execute("SELECT user_id FROM password_reset_tokens WHERE token_hash=%s", (token_hash,))
        row = c.fetchone()
        c.execute("UPDATE users SET password_hash=%s WHERE id=%s", (ph.hash(password), row["user_id"]))
        c.execute("UPDATE sessions SET revoked_at=NOW(3) WHERE user_id=%s AND revoked_at IS NULL", (row["user_id"],))
        c.execute("UPDATE user_mfa SET enabled=FALSE,secret_ciphertext=NULL WHERE user_id=%s", (row["user_id"],))
        ip, user_agent = request_audit_context(request)
        audit(c, row["user_id"], "auth.password.reset", "user", row["user_id"],
              {"sessions_revoked": True, "mfa_reset": True}, ip, user_agent)
    return {"message": "Password reset successfully. You can now sign in."}


@app.get("/api/auth/session")
def session(user=Depends(current_user)):
    return {"user": public(user)}


@app.get("/api/auth/mfa/status")
def mfa_status(user=Depends(current_user)):
    with db() as c:
        c.execute("SELECT enabled FROM user_mfa WHERE user_id=%s", (user["id"],))
        row = c.fetchone()
    return {"enabled": bool(row and row["enabled"])}


@app.post("/api/auth/mfa/enroll")
def mfa_enroll(request: Request, user=Depends(current_user)):
    secret = base64.b32encode(secrets.token_bytes(20)).decode().rstrip("=")
    ciphertext = encrypt_mfa_secret(secret)
    with db() as c:
        c.execute("INSERT INTO user_mfa (user_id,enabled,method,secret_ciphertext) VALUES (%s,FALSE,'totp',%s) ON DUPLICATE KEY UPDATE enabled=FALSE,method='totp',secret_ciphertext=VALUES(secret_ciphertext)",
                  (user["id"], ciphertext))
        ip, user_agent = request_audit_context(request)
        audit(c, user["id"], "auth.mfa.enroll", "user", user["id"], source_ip=ip, user_agent=user_agent)
    return {"secret": secret, "otpauthUri": f"otpauth://totp/UniCare:{user['email']}?secret={secret}&issuer=UniCare"}


@app.post("/api/auth/mfa/enable")
async def mfa_enable(request: Request, user=Depends(current_user)):
    code = str((await request.json()).get("code", "")).strip()
    with db() as c:
        c.execute("SELECT secret_ciphertext FROM user_mfa WHERE user_id=%s", (user["id"],))
        row = c.fetchone()
        secret = decrypt_mfa_secret((row or {}).get("secret_ciphertext")) if row else None
        if not secret or not verify_totp(secret, code):
            raise HTTPException(400, "The MFA code is invalid or the enrollment has expired.")
        c.execute("UPDATE user_mfa SET enabled=TRUE WHERE user_id=%s", (user["id"],))
        ip, user_agent = request_audit_context(request)
        audit(c, user["id"], "auth.mfa.enable", "user", user["id"], source_ip=ip, user_agent=user_agent)
    return {"enabled": True}


@app.post("/api/auth/mfa")
async def mfa_login(request: Request, response: Response):
    body = await request.json()
    challenge, code = str(body.get("challengeId", "")), str(body.get("code", ""))
    with db() as c:
        c.execute("SELECT u.*,m.secret_ciphertext FROM mfa_challenges ch JOIN users u ON u.id=ch.user_id JOIN user_mfa m ON m.user_id=u.id WHERE ch.challenge_hash=%s AND ch.used_at IS NULL AND ch.expires_at>NOW(3) AND u.is_active=TRUE",
                  (hashlib.sha256(challenge.encode()).hexdigest(),))
        user = c.fetchone()
        secret = decrypt_mfa_secret((user or {}).get("secret_ciphertext")) if user else None
        challenge_hash = hashlib.sha256(challenge.encode()).hexdigest()
        c.execute("SELECT COUNT(*) n FROM mfa_login_attempts WHERE challenge_hash=%s AND attempted_at>DATE_SUB(NOW(3), INTERVAL %s SECOND)", (challenge_hash, LOCK_SECONDS))
        if c.fetchone()["n"] >= MAX_FAILS:
            raise HTTPException(429, "Too many MFA attempts. Try again later.")
        if not user or not verify_totp(secret, code):
            c.execute("INSERT INTO mfa_login_attempts (challenge_hash,succeeded) VALUES (%s,FALSE)", (challenge_hash,))
            ip, user_agent = request_audit_context(request)
            audit(c, user["id"] if user else None, "auth.mfa.failure", "auth", None,
                  source_ip=ip, user_agent=user_agent)
            raise HTTPException(401, "Invalid MFA code.")
        c.execute("INSERT INTO mfa_login_attempts (challenge_hash,succeeded) VALUES (%s,TRUE)", (challenge_hash,))
        c.execute("UPDATE mfa_challenges SET used_at=NOW(3) WHERE challenge_hash=%s AND used_at IS NULL AND expires_at>NOW(3)", (challenge_hash,))
        if getattr(c, "rowcount", 1) != 1:
            raise HTTPException(401, "Invalid MFA code.")
        token = issue_session(c, user["id"])
        ip, user_agent = request_audit_context(request)
        audit(c, user["id"], "auth.login", "user", user["id"], {"mfa": True}, ip, user_agent)
    response.set_cookie("unicare_session", token, httponly=True, samesite="strict", secure=is_https(request), max_age=int(SESSION_HOURS * 3600), path="/")
    return {"user": public(user)}


@app.get("/api/state")
def state(user=Depends(current_user)):
    staff = user["role"] in (ADMIN, INV)
    with db() as c:
        if staff:
            c.execute("SELECT id,name,email,role,is_active FROM users ORDER BY name")
            users = [{**u, "isAdmin": u["role"] == ADMIN, "closelyMonitored": False, "assignments": [], "assessments": {"pre": None, "post": None}, "assessmentAttempts": {"pre": [], "post": []}, "retakeRequests": [], "scenarioResults": []} for u in c.fetchall()]
        else:
            users = []
        by_id = {u["id"]: u for u in users}
        if not staff:
            by_id[user["id"]] = {"id": user["id"], "name": user["name"], "email": user["email"],
                                 "role": user["role"], "assignments": [],
                                 "assessments": {"pre": None, "post": None},
                                 "assessmentAttempts": {"pre": [], "post": []},
                                 "retakeRequests": [], "scenarioResults": []}
        c.execute("SELECT user_id,module_id,status,progress,due_at FROM training_assignments ORDER BY id")
        for assignment in c.fetchall():
            if assignment["user_id"] in by_id:
                by_id[assignment["user_id"]]["assignments"].append(assignment)
        c.execute("SELECT user_id,assessment_type,score,passed,attempt_number,attempted_at FROM assessment_attempts ORDER BY id")
        for attempt in c.fetchall():
            if attempt["user_id"] in by_id:
                record = {"score": attempt["score"], "passed": bool(attempt["passed"]), "attemptNumber": attempt["attempt_number"], "attemptedAt": attempt["attempted_at"]}
                by_id[attempt["user_id"]]["assessments"][attempt["assessment_type"]] = record
                by_id[attempt["user_id"]]["assessmentAttempts"][attempt["assessment_type"]].append(record)
                if attempt["assessment_type"] == "pre" and attempt["score"] < 30:
                    by_id[attempt["user_id"]]["closelyMonitored"] = True
        c.execute("SELECT * FROM retake_requests WHERE status='pending' OR reviewed_by IS NOT NULL ORDER BY requested_at DESC")
        for request in c.fetchall():
            if request["user_id"] in by_id:
                by_id[request["user_id"]]["retakeRequests"].append(request)
        c.execute("SELECT user_id,scenario_id id,selected_index selectedIndex,safe,feedback FROM scenario_results")
        for result in c.fetchall():
            if result["user_id"] in by_id:
                by_id[result["user_id"]]["scenarioResults"].append({**result, "safe": bool(result["safe"])})
        c.execute("SELECT * FROM training_modules WHERE status='published' OR %s ORDER BY created_at", (staff,))
        mods = [{"id": m["id"], "title": m["title"], "summary": m["summary"], "risk": m["risk"], "minutes": m["minutes"],
                 "time": f'{m["minutes"]} min', "status": m["status"], "version": m["version"], "createdBy": m["created_by"],
                 "updatedBy": m["updated_by"], "createdAt": m["created_at"], "updatedAt": m["updated_at"],
                 "pending_deletion": bool(m.get("archived_at") and m["archived_at"] < datetime.now() - timedelta(days=30)),
                 **(lambda content: {
                     k: ([
                         {key: value for key, value in question.items() if key != "answer"}
                         for question in content.get("questions", [])
                     ] if k == "questions" and user["role"] == EMP else content.get(k, []))
                     for k in ("objectives", "lessons", "questions")
                 })(json_object(m["content_json"]))}
                for m in c.fetchall()]
        c.execute("SELECT module_id,status,progress FROM training_assignments WHERE user_id=%s", (user["id"],))
        asg = c.fetchall()
        c.execute("SELECT assessment_type t,answers_json a,score,passed,attempt_number n FROM assessment_attempts WHERE user_id=%s ORDER BY id", (user["id"],))
        att = c.fetchall()
        c.execute("SELECT module_id,module_version,answers_json,score,passed,attempt_number,created_at FROM module_attempts WHERE user_id=%s ORDER BY id", (user["id"],))
        module_att = c.fetchall()
        c.execute("SELECT scenario_id id,selected_index selectedIndex,safe,feedback FROM scenario_results WHERE user_id=%s", (user["id"],))
        scen = c.fetchall()
        c.execute("SELECT * FROM incidents WHERE reporter_id=%s OR %s=%s OR assigned_investigator=%s ORDER BY created_at DESC",
                  (user["id"], user["role"], ADMIN, user["id"]))
        inc = c.fetchall()
        if staff:
            c.execute("SELECT * FROM audit_events ORDER BY created_at DESC LIMIT 200")
            logs = c.fetchall()
        else:
            logs = []
        c.execute("""SELECT e.* FROM incident_events e
                     JOIN incidents i ON i.id=e.incident_id
                     WHERE i.reporter_id=%s OR %s=%s OR i.assigned_investigator=%s
                     ORDER BY e.created_at DESC""",
                  (user["id"], user["role"], ADMIN, user["id"]))
        incident_events = c.fetchall()
        c.execute("SELECT * FROM module_versions ORDER BY created_at DESC")
        module_versions = c.fetchall()
        c.execute("SELECT * FROM module_review_requests ORDER BY created_at DESC")
        module_reviews = c.fetchall()
    me = {**public(user), "progress": {a["module_id"]: a["progress"] for a in asg}, "assignments": asg,
          "assessments": {"pre": None, "post": None}, "assessmentScores": {"pre": None, "post": None},
          "assessmentAttempts": {"pre": [], "post": []}, "scenarioResults": [{**s, "safe": bool(s["safe"])} for s in scen],
          "moduleResults": [{"moduleId": a["module_id"], "version": a["module_version"], "answers": json.loads(a["answers_json"]), "score": a["score"], "passed": bool(a["passed"]), "attemptNumber": a["attempt_number"], "at": a["created_at"]} for a in module_att], "retakeRequests": by_id[user["id"]]["retakeRequests"]}
    for a in att:
        me["assessments"][a["t"]], me["assessmentScores"][a["t"]] = json.loads(a["a"]), a["score"]
        me["assessmentAttempts"][a["t"]].append({"attemptNumber": a["n"], "score": a["score"], "passed": bool(a["passed"]), "attemptedAt": a.get("attempted_at")})
    audit_log = [{**entry, "at": entry["created_at"], "details": json_object(entry.get("details_json"))} for entry in logs]
    return {"currentUser": me, "modules": mods, "incidents": inc, "users": users if staff else [],
            "auditLog": audit_log, "retakeRequests": [r for u in users for r in u["retakeRequests"]],
            "incidentEvents": incident_events if staff else [], "moduleVersions": module_versions if staff else [],
            "moduleReviewRequests": module_reviews if staff else [],
            "assessmentQuestions": CONTENT["questions"], "scenarios": CONTENT["scenarios"],
            "scenarioIds": [s["id"] for s in CONTENT["scenarios"]]}


@app.post("/api/users")
async def create_user(request: Request, actor=Depends(current_user)):
    need(actor, ADMIN)
    name, email, role, password = validate_user_payload(await request.json())
    user_id = f"user-{secrets.token_hex(8)}"
    with db() as c:
        c.execute("SELECT GET_LOCK(%s, 10) AS acquired", (USER_CAPACITY_LOCK,))
        lock_result = c.fetchone()
        if not lock_result or lock_result["acquired"] != 1:
            raise HTTPException(503, "Unable to check user capacity right now. Please try again.")
        try:
            c.execute("SELECT 1 FROM users WHERE email=%s", (email,))
            if c.fetchone():
                raise HTTPException(409, "A user with that email already exists.")
            c.execute("SELECT COUNT(*) AS user_count FROM users")
            if c.fetchone()["user_count"] >= MAX_REGISTERED_USERS:
                raise HTTPException(409, "The system supports up to 60 registered users.")
            c.execute("INSERT INTO users (id,name,email,role,password_hash) VALUES (%s,%s,%s,%s,%s)",
                      (user_id, name, email, role, ph.hash(password)))
            ip, user_agent = request_audit_context(request)
            audit(c, actor["id"], "user.create", "user", user_id, {"email": email, "role": role}, ip, user_agent)
        finally:
            c.execute("SELECT RELEASE_LOCK(%s)", (USER_CAPACITY_LOCK,))
    return {"id": user_id}


@app.post("/api/users/update")
async def update_user(request: Request, actor=Depends(current_user)):
    need(actor, ADMIN)
    body = await request.json()
    name, email, role, _ = validate_user_payload(body, password_required=False)
    user_id = str(body.get("id", "")).strip()
    if not user_id:
        raise HTTPException(400, "A user ID is required.")
    with db() as c:
        c.execute("SELECT id FROM users WHERE id=%s", (user_id,))
        if not c.fetchone():
            raise HTTPException(404, "User not found.")
        c.execute("SELECT id FROM users WHERE email=%s AND id<>%s", (email, user_id))
        if c.fetchone():
            raise HTTPException(409, "A user with that email already exists.")
        c.execute("UPDATE users SET name=%s,email=%s,role=%s WHERE id=%s", (name, email, role, user_id))
        ip, user_agent = request_audit_context(request)
        audit(c, actor["id"], "user.update", "user", user_id, {"email": email, "role": role}, ip, user_agent)
    return {"updated": True}


@app.post("/api/users/status")
async def update_user_status(request: Request, actor=Depends(current_user)):
    need(actor, ADMIN)
    body = await request.json()
    user_id, active = str(body.get("id", "")).strip(), body.get("active") is True
    if not user_id:
        raise HTTPException(400, "A user ID is required.")
    if user_id == actor["id"] and not active:
        raise HTTPException(400, "You cannot deactivate your own account.")
    with db() as c:
        c.execute("SELECT id,role FROM users WHERE id=%s", (user_id,))
        target = c.fetchone()
        if not target:
            raise HTTPException(404, "User not found.")
        if not active and target["role"] == ADMIN:
            c.execute("SELECT COUNT(*) n FROM users WHERE role=%s AND is_active=TRUE", (ADMIN,))
            if c.fetchone()["n"] <= 1:
                raise HTTPException(409, "The last active Administrator cannot be deactivated.")
        c.execute("UPDATE users SET is_active=%s,deactivated_at=%s WHERE id=%s", (active, None if active else time.strftime('%Y-%m-%d %H:%M:%S'), user_id))
        if not active:
            c.execute("UPDATE sessions SET revoked_at=NOW(3) WHERE user_id=%s AND revoked_at IS NULL", (user_id,))
        ip, user_agent = request_audit_context(request)
        audit(c, actor["id"], "user.status", "user", user_id, {"active": active}, ip, user_agent)
    return {"updated": True}


@app.post("/api/users/password")
async def update_user_password(request: Request, actor=Depends(current_user)):
    body = await request.json()
    user_id, password = str(body.get("userId") or actor["id"]).strip(), str(body.get("password", ""))
    if actor["role"] != ADMIN and user_id != actor["id"]:
        raise HTTPException(403, "You do not have permission for this action.")
    if len(password) < 8:
        raise HTTPException(400, "A user ID and a password of at least 8 characters are required.")
    with db() as c:
        c.execute("SELECT id,password_hash FROM users WHERE id=%s AND is_active=TRUE", (user_id,))
        target = c.fetchone()
        if not target:
            raise HTTPException(404, "User not found.")
        if actor["role"] != ADMIN:
            try:
                valid = ph.verify(target["password_hash"], str(body.get("currentPassword", "")))
            except Exception:
                valid = False
            if not valid:
                raise HTTPException(401, "The current password is incorrect.")
        c.execute("UPDATE users SET password_hash=%s WHERE id=%s", (ph.hash(password), user_id))
        current_token = request.cookies.get("unicare_session")
        current_hash = hashlib.sha256(current_token.encode()).hexdigest() if current_token else ""
        c.execute("UPDATE sessions SET revoked_at=NOW(3) WHERE user_id=%s AND token_hash<>%s AND revoked_at IS NULL", (user_id, current_hash))
        ip, user_agent = request_audit_context(request)
        audit(c, actor["id"], "user.password", "user", user_id, source_ip=ip, user_agent=user_agent)
    return {"updated": True}


@app.post("/api/assessments/submit")
async def submit_assessment(request: Request, user=Depends(current_user)):
    need(user, ADMIN, EMP)
    body, key = await request.json(), CONTENT["answers"]
    kind = "post" if body.get("assessmentId") == "post" or body.get("type") == "post" else "pre"
    try:
        answers = [int(x) for x in body.get("answers", [])]
    except (TypeError, ValueError):
        answers = []
    if len(answers) != len(key) or any(a not in (0, 1, 2) for a in answers):
        raise HTTPException(400, "Every assessment question must be answered.")
    with db() as c:
        lock_name = f"unicare_assessment_{user['id']}_{kind}"[:64]
        c.execute("SELECT GET_LOCK(%s, 10) AS acquired", (lock_name,))
        lock_result = c.fetchone()
        if not lock_result or lock_result["acquired"] != 1:
            raise HTTPException(503, "Unable to submit the assessment right now. Please try again.")
        try:
            c.execute("SELECT COUNT(*) n FROM assessment_attempts WHERE user_id=%s AND assessment_type=%s", (user["id"], kind))
            n = c.fetchone()["n"]
            if kind == "post":
                c.execute("SELECT COUNT(DISTINCT module_id) n FROM training_assignments WHERE user_id=%s AND status='completed' AND progress>=100", (user["id"],))
                if not post_assessment_allowed(c.fetchone()["n"]):
                    raise HTTPException(403, "Complete all eight training modules before the post-training assessment.")
            if kind == "pre":
                c.execute("""SELECT COUNT(*) n
                             FROM retake_entitlements
                             WHERE user_id=%s AND assessment_id='pre'""", (user["id"],))
                entitlement_row = c.fetchone()
                entitlement_count = entitlement_row["n"] if entitlement_row else 0
                if not pre_attempt_allowed(n, entitlement_count):
                    raise HTTPException(409, "You have used both pre-training attempts. Contact an Investigator for training before a new set of attempts.")
            score = round(sum(a == k for a, k in zip(answers, key)) / len(key) * 100)
            c.execute("""INSERT INTO assessment_attempts (user_id,assessment_id,assessment_type,attempt_number,answers_json,score,passed,attempted_at)
                         VALUES (%s,%s,%s,%s,%s,%s,%s,NOW(3))""", (user["id"], kind, kind, n + 1, json.dumps(answers), score, score >= 80))
            if kind == "pre" and n >= 2:
                c.execute("""SELECT id,attempts_remaining FROM retake_entitlements
                             WHERE user_id=%s AND assessment_id='pre' AND attempts_remaining>0
                             ORDER BY granted_at,id LIMIT 1""", (user["id"],))
                entitlement = c.fetchone()
                if entitlement:
                    c.execute("UPDATE retake_entitlements SET attempts_remaining=attempts_remaining-1 WHERE id=%s",
                              (entitlement["id"],))
            ip, user_agent = request_audit_context(request)
            audit(c, user["id"], "assessment.submit", "assessment", kind, {"score": score}, ip, user_agent)
        finally:
            c.execute("SELECT RELEASE_LOCK(%s)", (lock_name,))
    return {"score": score, "attemptNumber": n + 1, "passed": score >= 80, "answers": answers}


@app.post("/api/assessments/retake-request")
async def request_retake(request: Request, user=Depends(current_user)):
    need(user, EMP)
    assessment_id = str((await request.json()).get("assessmentId", "pre"))
    if assessment_id != "pre":
        raise HTTPException(400, "Only the pre-training assessment can be retaken.")
    with db() as c:
        c.execute("SELECT COUNT(*) n FROM assessment_attempts WHERE user_id=%s AND assessment_id=%s", (user["id"], assessment_id))
        attempt_count = c.fetchone()["n"]
        c.execute("SELECT COUNT(*) n FROM retake_entitlements WHERE user_id=%s AND assessment_id='pre'",
                  (user["id"],))
        entitlement_count = c.fetchone()["n"]
        if attempt_count < 2 + (entitlement_count * 2):
            raise HTTPException(409, "Use both pre-training attempts before requesting a new set.")
        c.execute("SELECT id FROM retake_requests WHERE user_id=%s AND assessment_id=%s AND status='pending'", (user["id"], assessment_id))
        if c.fetchone():
            raise HTTPException(409, "A retake request is already pending.")
        c.execute("INSERT INTO retake_requests (user_id,assessment_id) VALUES (%s,%s)", (user["id"], assessment_id))
        ip, user_agent = request_audit_context(request)
        audit(c, user["id"], "assessment.retake.request", "assessment", assessment_id,
              source_ip=ip, user_agent=user_agent)
    return {"requested": True}


async def review_retake(request: Request, actor, approved):
    need(actor, INV)
    request_id = int((await request.json()).get("requestId", 0))
    with db() as c:
        c.execute("SELECT * FROM retake_requests WHERE id=%s AND status='pending'", (request_id,))
        row = c.fetchone()
        if not row:
            raise HTTPException(404, "Pending retake request not found.")
        status = "approved" if approved else "denied"
        c.execute("UPDATE retake_requests SET status=%s,reviewed_at=NOW(3),reviewed_by=%s WHERE id=%s", (status, actor["id"], request_id))
        if approved:
            c.execute("""INSERT IGNORE INTO retake_entitlements
                         (user_id,assessment_id,source_request_id,attempts_remaining,granted_by)
                         VALUES (%s,%s,%s,2,%s)""",
                      (row["user_id"], row["assessment_id"], request_id, actor["id"]))
        ip, user_agent = request_audit_context(request)
        audit(c, actor["id"], f"assessment.retake.{status}", "assessment", row["assessment_id"],
              {"user": row["user_id"]}, ip, user_agent)
    return {"updated": True, "status": status}


@app.post("/api/assessments/retake-approve")
async def approve_retake(request: Request, actor=Depends(current_user)):
    return await review_retake(request, actor, True)


@app.post("/api/assessments/retake-deny")
async def deny_retake(request: Request, actor=Depends(current_user)):
    return await review_retake(request, actor, False)


@app.post("/api/assessments/retake-grant")
async def grant_retake(request: Request, actor=Depends(current_user)):
    need(actor, INV)
    user_id = str((await request.json()).get("userId", "")).strip()
    with db() as c:
        c.execute("SELECT id FROM users WHERE id=%s AND role=%s AND is_active=TRUE", (user_id, EMP))
        if not c.fetchone():
            raise HTTPException(404, "Employee not found.")
        c.execute("SELECT COUNT(*) n FROM assessment_attempts WHERE user_id=%s AND assessment_id='pre'", (user_id,))
        attempt_count = c.fetchone()["n"] # pyright: ignore[reportOptionalSubscript]
        c.execute("SELECT COUNT(*) n FROM retake_entitlements WHERE user_id=%s AND assessment_id='pre'",
                  (user_id,))
        entitlement_count = c.fetchone()["n"] # type: ignore
        if attempt_count < 2 + (entitlement_count * 2):
            raise HTTPException(409, "The employee has not exhausted the current pre-training attempt set.")
        c.execute("""INSERT INTO retake_entitlements
                     (user_id,assessment_id,source_request_id,attempts_remaining,granted_by)
                     VALUES (%s,'pre',NULL,2,%s)""", (user_id, actor["id"]))
        ip, user_agent = request_audit_context(request)
        audit(c, actor["id"], "assessment.retake.grant", "assessment", "pre",
              {"user": user_id}, ip, user_agent)
    return {"granted": True}


@app.post("/api/scenarios")
async def submit_scenario(request: Request, user=Depends(current_user)):
    need(user, EMP, ADMIN)
    body = await request.json()
    scenario = next((item for item in CONTENT["scenarios"] if item["id"] == body.get("scenarioId")), None)
    try:
        selected = int(body.get("selectedIndex"))
    except (TypeError, ValueError):
        selected = -1
    if not scenario or selected < 0 or selected >= len(scenario["choices"]):
        raise HTTPException(400, "Valid scenario and choice are required.")
    safe = selected == 1
    feedback = scenario["choices"][selected].get("feedback") or ("Good decision. Verify through the approved workflow." if safe else "This action bypasses a safety control. Stop and verify through the approved workflow.")
    with db() as c:
        c.execute("INSERT INTO scenario_results (user_id,scenario_id,selected_index,safe,feedback) VALUES (%s,%s,%s,%s,%s) ON DUPLICATE KEY UPDATE selected_index=VALUES(selected_index),safe=VALUES(safe),feedback=VALUES(feedback)",
                  (user["id"], scenario["id"], selected, safe, feedback))
        ip, user_agent = request_audit_context(request)
        audit(c, user["id"], "scenario.submit", "scenario", scenario["id"], {"safe": safe}, ip, user_agent)
    return {"safe": safe, "feedback": feedback}


@app.post("/api/modules/attempt")
async def submit_module_attempt(request: Request, user=Depends(current_user)):
    need(user, EMP, ADMIN)
    body = await request.json()
    module_id = str(body.get("moduleId", ""))
    try:
        answers = [int(value) for value in body.get("answers", [])]
    except (TypeError, ValueError):
        answers = []
    with db() as c:
        c.execute("SELECT version,content_json FROM training_modules WHERE id=%s AND status='published'", (module_id,))
        module = c.fetchone()
        if not module:
            raise HTTPException(404, "Module not found.")
        questions = json_object(module["content_json"]).get("questions", [])
        if not questions or len(answers) != len(questions) or any(answer not in (0, 1, 2) for answer in answers):
            raise HTTPException(400, "Answer every module question before submitting.")
        score = round(sum(answer == question.get("answer") for answer, question in zip(answers, questions)) / len(questions) * 100)
        c.execute("SELECT COALESCE(MAX(attempt_number),0)+1 n FROM module_attempts WHERE user_id=%s AND module_id=%s AND module_version=%s", (user["id"], module_id, module["version"]))
        number = c.fetchone()["n"]
        c.execute("INSERT INTO module_attempts (user_id,module_id,module_version,attempt_number,answers_json,score,passed) VALUES (%s,%s,%s,%s,%s,%s,%s)",
                  (user["id"], module_id, module["version"], number, json.dumps(answers), score, score >= 80))
        ip, user_agent = request_audit_context(request)
        audit(c, user["id"], "module.attempt", "module", module_id, {"score": score}, ip, user_agent)
    return {"score": score, "passed": score >= 80, "attemptNumber": number}


@app.post("/api/incidents")
async def report_incident(request: Request, user=Depends(current_user)):
    need(user, ADMIN, EMP)
    b = await request.json()
    if b.get("severity") not in ("Low", "Medium", "High") or not b.get("category") or not str(b.get("summary", "")).strip():
        raise HTTPException(400, "Valid category, severity and summary are required.")
    iid = f"INC-{int(time.time())}-{secrets.randbelow(900) + 100}"
    with db() as c:  # reporter always comes from the session, never from the form
        c.execute("""SELECT u.id FROM users u LEFT JOIN incidents i ON i.assigned_investigator=u.id AND i.status NOT IN ('Resolved','Closed')
                     WHERE u.role=%s AND u.is_active=TRUE GROUP BY u.id ORDER BY COUNT(i.id),u.id LIMIT 1""", (INV,))
        inv = (c.fetchone() or {}).get("id")
        c.execute("INSERT INTO incidents (id,reporter_id,category,severity,summary,assigned_investigator) VALUES (%s,%s,%s,%s,%s,%s)",
                  (iid, user["id"], str(b["category"])[:120], b["severity"], str(b["summary"]).strip(), inv))
        ip, user_agent = request_audit_context(request)
        audit(c, user["id"], "incident.create", "incident", iid, {"assigned": inv}, ip, user_agent)
    return {"id": iid, "assignedInvestigator": inv}


def validate_module_body(body):
    title, summary = str(body.get("title", "")).strip(), str(body.get("summary", "")).strip()
    risk = str(body.get("risk", ""))
    minutes = body.get("minutes")
    try:
        minutes = int(minutes)
    except (TypeError, ValueError):
        minutes = 0
    content = {key: body.get(key, []) for key in ("objectives", "lessons", "questions")}
    if not 3 <= len(title) <= 80 or not 10 <= len(summary) <= 300 or risk not in ("High", "Medium", "Low") or not 1 <= minutes <= 120:
        raise HTTPException(400, "Valid title, summary, risk, and duration are required.")
    if not isinstance(content["objectives"], list) or not isinstance(content["lessons"], list) or not isinstance(content["questions"], list):
        raise HTTPException(400, "Module content must be arrays.")
    if len(content["questions"]) > 5:
        raise HTTPException(400, "A module can contain at most five questions.")
    for question in content["questions"]:
        if not isinstance(question, dict) or not question.get("q") or len(question.get("options", [])) != 3 or question.get("answer") not in (0, 1, 2):
            raise HTTPException(400, "Each question needs text, three options, and a valid answer.")
    return title, summary, risk, minutes, content


@app.post("/api/modules")
async def save_module(request: Request, user=Depends(current_user)):
    need(user, ADMIN, INV)
    body = await request.json()
    title, summary, risk, minutes, content = validate_module_body(body)
    module_id = str(body.get("id", "")).strip()
    with db() as c:
        if module_id:
            c.execute("SELECT * FROM training_modules WHERE id=%s", (module_id,))
            module = c.fetchone()
            if not module:
                raise HTTPException(404, "Module not found.")
            if user["role"] == ADMIN and (module["status"] != "draft" or module["created_by"] != user["id"]):
                raise HTTPException(403, "Administrators may only edit their own draft modules.")
            version = module["version"] + 1
            c.execute("UPDATE training_modules SET title=%s,summary=%s,risk=%s,minutes=%s,content_json=%s,updated_by=%s,version=%s WHERE id=%s",
                      (title, summary, risk, minutes, json.dumps(content), user["id"], version, module_id))
        else:
            module_id = f"custom-{secrets.token_hex(8)}"
            version = 1
            c.execute("INSERT INTO training_modules (id,title,summary,risk,minutes,status,version,content_json,created_by,updated_by) VALUES (%s,%s,%s,%s,%s,'draft',%s,%s,%s,%s)",
                      (module_id, title, summary, risk, minutes, version, json.dumps(content), user["id"], user["id"]))
        c.execute("INSERT INTO module_versions (module_id,version,content_json,created_by) VALUES (%s,%s,%s,%s)", (module_id, version, json.dumps(content), user["id"]))
        ip, user_agent = request_audit_context(request)
        audit(c, user["id"], "module.save", "module", module_id, {"version": version}, ip, user_agent)
    return {"moduleId": module_id, "version": version, "status": "draft"}


@app.post("/api/modules/status")
async def change_module_status(request: Request, user=Depends(current_user)):
    need(user, ADMIN, INV)
    body = await request.json()
    module_id, status = str(body.get("id", "")), str(body.get("status", ""))
    if status not in ("published", "archived"):
        raise HTTPException(400, "Status must be published or archived.")
    with db() as c:
        c.execute("SELECT * FROM training_modules WHERE id=%s", (module_id,))
        module = c.fetchone()
        if not module:
            raise HTTPException(404, "Module not found.")
        if (module["status"], status) not in (("draft", "published"), ("published", "archived")):
            raise HTTPException(409, "Invalid module status transition.")
        if status == "published":
            need(user, INV)
            content = json_object(module["content_json"])
            if not content.get("objectives") or not content.get("lessons") or not content.get("questions"):
                raise HTTPException(400, "A module needs objectives, lessons, and questions before publishing.")
        c.execute("UPDATE training_modules SET status=%s,updated_by=%s,archived_at=%s WHERE id=%s", (status, user["id"], time.strftime('%Y-%m-%d %H:%M:%S') if status == "archived" else None, module_id))
        if status == "archived":
            c.execute("INSERT INTO module_review_requests (module_id,requested_by,reason) VALUES (%s,%s,%s)", (module_id, user["id"], "Archived module review"))
        ip, user_agent = request_audit_context(request)
        audit(c, user["id"], f"module.{status}", "module", module_id, source_ip=ip, user_agent=user_agent)
    return {"status": status, "version": module["version"]}


@app.post("/api/modules/review")
async def review_module(request: Request, user=Depends(current_user)):
    need(user, INV)
    body = await request.json()
    module_id, decision = str(body.get("id", body.get("moduleId", ""))).strip(), str(body.get("status", body.get("decision", "approved")))
    if decision not in ("approved", "rejected"):
        raise HTTPException(400, "Review decision must be approved or rejected.")
    with db() as c:
        c.execute("""SELECT r.id,r.status FROM module_review_requests r
                     JOIN training_modules m ON m.id=r.module_id
                     WHERE r.module_id=%s AND r.status='pending' AND m.status='archived'
                     ORDER BY r.id DESC LIMIT 1""", (module_id,))
        review = c.fetchone()
        if not review:
            raise HTTPException(404, "Pending module review not found.")
        c.execute("UPDATE module_review_requests SET status=%s,reviewed_by=%s,reviewed_at=NOW(3) WHERE id=%s", (decision, user["id"], review["id"]))
        c.execute("UPDATE training_modules SET status=%s,updated_by=%s,archived_at=%s WHERE id=%s",
                  ("archived" if decision == "approved" else "published", user["id"],
                   None if decision == "rejected" else time.strftime('%Y-%m-%d %H:%M:%S'), module_id))
        ip, user_agent = request_audit_context(request)
        audit(c, user["id"], f"module.review.{decision}", "module", module_id, source_ip=ip, user_agent=user_agent)
    return {"reviewed": True, "status": decision}


@app.post("/api/assignments")
async def assign_training(request: Request, user=Depends(current_user)):
    need(user, ADMIN, INV)
    body = await request.json()
    module_id, target_id = str(body.get("moduleId", "")), str(body.get("userId", "")).strip()
    due_at = body.get("dueAt") or None
    with db() as c:
        c.execute("SELECT version FROM training_modules WHERE id=%s AND status='published'", (module_id,))
        module = c.fetchone()
        if not module:
            raise HTTPException(404, "Published module not found.")
        if target_id:
            c.execute("SELECT id FROM users WHERE id=%s AND role=%s AND is_active=TRUE", (target_id, EMP))
        else:
            c.execute("SELECT id FROM users WHERE role=%s AND is_active=TRUE", (EMP,))
        employees = [row["id"] for row in c.fetchall()]
        if target_id and not employees:
            raise HTTPException(404, "Employee not found.")
        for employee_id in employees:
            c.execute("INSERT INTO training_assignments (user_id,module_id,module_version,due_at) VALUES (%s,%s,%s,%s) ON DUPLICATE KEY UPDATE due_at=VALUES(due_at),module_version=VALUES(module_version)", (employee_id, module_id, module["version"], due_at))
        ip, user_agent = request_audit_context(request)
        audit(c, user["id"], "training.assign", "module", module_id,
              {"assigned": len(employees)}, ip, user_agent)
    return {"assigned": len(employees)}


@app.post("/api/incidents/update")
async def update_incident(request: Request, user=Depends(current_user)):
    need(user, ADMIN, INV)
    body = await request.json()
    incident_id = str(body.get("id", "")).strip()
    status = str(body.get("status", ""))
    valid_statuses = ("New", "Acknowledged", "Under investigation", "Action required", "Resolved", "Closed")
    if status not in valid_statuses or body.get("severity") not in ("Low", "Medium", "High") or not body.get("category"):
        raise HTTPException(400, "Valid incident category, severity, and status are required.")
    assigned = None if body.get("assignedInvestigator") in (None, "", "__unassigned") else str(body.get("assignedInvestigator"))
    with db() as c:
        c.execute("SELECT * FROM incidents WHERE id=%s", (incident_id,))
        incident = c.fetchone()
        if not incident:
            raise HTTPException(404, "Incident not found.")
        if user["role"] == INV and incident["assigned_investigator"] != user["id"]:
            raise HTTPException(403, "You may only update incidents assigned to you.")
        requested_assignment = None if body.get("assignedInvestigator") in (None, "", "__unassigned") else str(body.get("assignedInvestigator"))
        if not valid_incident_reassignment(user["role"], "assignedInvestigator" in body,
                                           incident["assigned_investigator"], requested_assignment):
            raise HTTPException(403, "Only Administrators may reassign incidents.")
        if not valid_incident_transition(incident["status"], status):
            raise HTTPException(409, "Invalid incident status transition.")
        if assigned:
            c.execute("SELECT id FROM users WHERE id=%s AND role=%s AND is_active=TRUE", (assigned, INV))
            if not c.fetchone():
                raise HTTPException(400, "Assigned investigator is invalid.")
        closed_at = time.strftime('%Y-%m-%d %H:%M:%S') if status in ("Resolved", "Closed") else None
        c.execute("UPDATE incidents SET category=%s,severity=%s,status=%s,assigned_investigator=%s,investigation_notes=%s,actions=%s,resolution=%s,closed_at=%s WHERE id=%s",
                  (str(body["category"])[:120], body["severity"], status, assigned, str(body.get("notes", "")), str(body.get("actions", "")), str(body.get("resolution", "")), closed_at, incident_id))
        c.execute("INSERT INTO incident_events (incident_id,actor_id,action,from_status,to_status,notes) VALUES (%s,%s,'update',%s,%s,%s)", (incident_id, user["id"], incident["status"], status, str(body.get("notes", ""))))
        ip, user_agent = request_audit_context(request)
        audit(c, user["id"], "incident.update", "incident", incident_id, {"status": status}, ip, user_agent)
    return {"updated": True}


@app.post("/api/modules/complete")
async def complete_module(request: Request, user=Depends(current_user)):
    need(user, ADMIN, EMP)
    mid = str((await request.json()).get("moduleId", ""))
    with db() as c:
        c.execute("SELECT version FROM training_modules WHERE id=%s AND status='published'", (mid,))
        m = c.fetchone()
        if not m:
            raise HTTPException(404, "Module not found.")
        c.execute("SELECT content_json FROM training_modules WHERE id=%s", (mid,))
        content = json_object(c.fetchone()["content_json"])
        if content.get("questions"):
            c.execute("SELECT 1 FROM module_attempts WHERE user_id=%s AND module_id=%s AND module_version=%s AND passed=TRUE ORDER BY id DESC LIMIT 1", (user["id"], mid, m["version"]))
            if not c.fetchone():
                raise HTTPException(409, "Pass the module assessment before marking this module complete.")
        c.execute("""INSERT INTO training_assignments (user_id,module_id,module_version,status,progress,started_at,completed_at)
                     VALUES (%s,%s,%s,'completed',100,NOW(3),NOW(3)) ON DUPLICATE KEY UPDATE progress=100,status='completed',completed_at=NOW(3)""",
                  (user["id"], mid, m["version"]))
        ip, user_agent = request_audit_context(request)
        audit(c, user["id"], "training.complete", "module", mid, source_ip=ip, user_agent=user_agent)
    return {"completed": True}


@app.get("/")
def index():
    return FileResponse(ROOT / "public/index.html")


app.mount("/", StaticFiles(directory=ROOT / "public"), name="public")
