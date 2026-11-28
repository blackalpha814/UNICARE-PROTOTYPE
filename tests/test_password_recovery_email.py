from contextlib import contextmanager

from fastapi.testclient import TestClient

from backend import app as A


class ResetCursor:
    def __init__(self):
        self.result = None
        self.statements = []

    def execute(self, query, params=()):
        normalized = " ".join(query.split())
        self.statements.append((normalized, params))
        if "SELECT COUNT(*) n FROM password_reset_requests" in normalized:
            self.result = {"n": 0}
        elif "SELECT id FROM users WHERE email=" in normalized:
            self.result = {"id": "employee-1"}
        else:
            self.result = None

    def fetchone(self):
        result, self.result = self.result, None
        return result


def configure_mail(monkeypatch):
    monkeypatch.setenv("UNICARE_RECOVERY_EMAIL", "recovery@example.test")
    monkeypatch.setenv("UNICARE_SMTP_HOST", "smtp.gmail.com")
    monkeypatch.setenv("UNICARE_SMTP_PORT", "587")
    monkeypatch.setenv("UNICARE_SMTP_USER", "recovery@example.test")
    monkeypatch.setenv("UNICARE_SMTP_PASSWORD", "test-app-password")
    monkeypatch.setenv("UNICARE_PUBLIC_URL", "http://localhost:8000")


def install_fake_db(monkeypatch):
    cursor = ResetCursor()

    @contextmanager
    def fake_db():
        yield cursor

    monkeypatch.setattr(A, "db", fake_db)
    return cursor


def test_password_reset_link_is_sent_to_configured_recovery_inbox(monkeypatch):
    configure_mail(monkeypatch)
    cursor = install_fake_db(monkeypatch)
    sent = {}

    class FakeSMTP:
        def __init__(self, host, port, timeout):
            sent["connection"] = (host, port, timeout)

        def __enter__(self):
            return self

        def __exit__(self, *_):
            return False

        def starttls(self, context):
            sent["tls"] = context

        def login(self, username, password):
            sent["credentials"] = (username, password)

        def send_message(self, message):
            sent["message"] = message

    monkeypatch.setattr(A.smtplib, "SMTP", FakeSMTP)
    response = TestClient(A.app).post(
        "/api/auth/password-reset-request",
        json={"email": "employee@example.test"},
    )

    assert response.status_code == 200
    assert "token" not in response.json()
    assert sent["connection"] == ("smtp.gmail.com", 587, 10)
    assert sent["credentials"] == ("recovery@example.test", "test-app-password")
    assert sent["message"]["To"] == "recovery@example.test"
    assert "employee@example.test" in sent["message"].get_content()
    assert "http://localhost:8000/?reset=" in sent["message"].get_content()
    assert any(query.startswith("INSERT INTO password_reset_tokens") for query, _ in cursor.statements)


def test_password_reset_fails_closed_without_smtp_credentials(monkeypatch):
    monkeypatch.setenv("UNICARE_RECOVERY_EMAIL", "recovery@example.test")
    monkeypatch.setenv("UNICARE_SMTP_USER", "recovery@example.test")
    monkeypatch.delenv("UNICARE_SMTP_PASSWORD", raising=False)

    def unexpected_db_access():
        raise AssertionError("database must not be queried when email is unconfigured")

    monkeypatch.setattr(A, "db", unexpected_db_access)
    response = TestClient(A.app).post(
        "/api/auth/password-reset-request",
        json={"email": "employee@example.test"},
    )

    assert response.status_code == 503


def test_failed_email_delivery_invalidates_reset_token(monkeypatch):
    configure_mail(monkeypatch)
    cursor = install_fake_db(monkeypatch)

    class FailingSMTP:
        def __init__(self, *_args, **_kwargs):
            pass

        def __enter__(self):
            return self

        def __exit__(self, *_):
            return False

        def starttls(self, **_kwargs):
            pass

        def login(self, *_args):
            raise A.smtplib.SMTPAuthenticationError(535, b"authentication failed")

    monkeypatch.setattr(A.smtplib, "SMTP", FailingSMTP)
    response = TestClient(A.app).post(
        "/api/auth/password-reset-request",
        json={"email": "employee@example.test"},
    )

    assert response.status_code == 200
    assert "token" not in response.json()
    assert any(
        query.startswith("UPDATE password_reset_tokens SET used_at")
        for query, _ in cursor.statements
    )

def test_reset_token_reuse_is_rejected(monkeypatch):
    class ReuseCursor:
        rowcount = 0
        def __init__(self):
            self.statements = []
        def execute(self, query, params=()):
            self.statements.append((" ".join(query.split()), params))
        def fetchone(self):
            return None

    cursor = ReuseCursor()
    @contextmanager
    def fake_db():
        yield cursor
    monkeypatch.setattr(A, "db", fake_db)

    response = TestClient(A.app).post("/api/auth/password-reset", json={
        "token": "already-used-token",
        "password": "new-secure-password",
    })

    assert response.status_code == 400
    assert not any(
        query.startswith("UPDATE users SET password_hash")
        for query, _ in cursor.statements
    )
