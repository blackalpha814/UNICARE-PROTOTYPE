import os, pytest
from fastapi.testclient import TestClient
from backend import app as A

def test_cross_origin_post_blocked():
    r = TestClient(A.app).post("/api/auth/logout", headers={"origin": "https://evil.example", "host": "unicare.test"})
    assert r.status_code == 403

def test_security_headers_present():
    r = TestClient(A.app).get("/api/auth/session")
    assert r.status_code == 401 and r.headers["x-content-type-options"] == "nosniff"
    assert "frame-ancestors 'none'" in r.headers["content-security-policy"]

def test_protected_routes_require_session():
    c = TestClient(A.app)
    for path in ("/api/state",):
        assert c.get(path).status_code == 401
    assert c.post("/api/incidents", json={}).status_code == 401

def test_secure_cookie_follows_proxy_header(monkeypatch):
    class R:  # minimal request stand-in
        headers = {"x-forwarded-proto": "https"}; url = type("U", (), {"scheme": "http"})()
    monkeypatch.setenv("TRUST_PROXY", "1"); assert A.is_https(R())
    monkeypatch.delenv("TRUST_PROXY"); assert not A.is_https(R())

def test_scoring_key_matches_questions():
    assert len(A.CONTENT["answers"]) == len(A.CONTENT["questions"])

def test_login_unknown_account_still_verifies_dummy_hash(monkeypatch):
    class LoginCursor:
        def __init__(self):
            self.result = None
            self.statements = []
        def execute(self, query, params=()):
            normalized = " ".join(query.split())
            self.statements.append((normalized, params))
            if "SELECT COUNT(*) n FROM login_attempts" in normalized:
                self.result = {"n": 0}
            else:
                self.result = None
        def fetchone(self):
            result, self.result = self.result, None
            return result

    from contextlib import contextmanager
    cursor = LoginCursor()
    @contextmanager
    def fake_db():
        yield cursor
    monkeypatch.setattr(A, "db", fake_db)
    verified = {}
    class DummyHasher:
        def verify(self, hash_value, password):
            verified["hash"] = hash_value
            verified["password"] = password
            raise A.VerifyMismatchError
    monkeypatch.setattr(A, "ph", DummyHasher())

    response = TestClient(A.app).post("/api/auth/login", json={
        "email": "missing@example.test",
        "password": "not-the-password",
    })

    assert response.status_code == 401
    assert response.json()["error"] == "Invalid email or password."
    assert verified["hash"] == A.DUMMY_PASSWORD_HASH


def test_forwarded_ip_rejected_from_untrusted_sender(monkeypatch):
    class R:
        headers = {"x-forwarded-for": "203.0.113.10"}
        client = type("C", (), {"host": "198.51.100.20"})()

    monkeypatch.setenv("TRUST_PROXY", "1")
    monkeypatch.delenv("TRUSTED_PROXY_IPS", raising=False)
    monkeypatch.delenv("TRUST_PROXY_IPS", raising=False)
    monkeypatch.delenv("FORWARDED_ALLOW_IPS", raising=False)
    assert A.request_audit_context(R())[0] == "198.51.100.20"


def test_forwarded_ip_accepted_from_configured_trusted_proxy(monkeypatch):
    class R:
        headers = {"x-forwarded-for": "203.0.113.10"}
        client = type("C", (), {"host": "127.0.0.1"})()

    monkeypatch.setenv("TRUST_PROXY", "1")
    monkeypatch.setenv("TRUSTED_PROXY_IPS", "127.0.0.1")
    assert A.request_audit_context(R())[0] == "203.0.113.10"
