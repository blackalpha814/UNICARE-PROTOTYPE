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
