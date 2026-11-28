from contextlib import contextmanager

from fastapi.testclient import TestClient

from backend import app as A
from backend import manage


class AssessmentCursor:
    def __init__(self, attempt_count, entitlement_count=0, lock_acquired=1):
        self.attempt_count = attempt_count
        self.entitlement_count = entitlement_count
        self.lock_acquired = lock_acquired
        self.result = None
        self.statements = []

    def execute(self, query, params=()):
        normalized = " ".join(query.split())
        self.statements.append((normalized, params))
        if "GET_LOCK" in normalized:
            self.result = {"acquired": self.lock_acquired}
        elif normalized.startswith("SELECT COUNT(*) n FROM assessment_attempts"):
            self.result = {"n": self.attempt_count}
        elif "FROM retake_entitlements" in normalized and "COUNT(*)" in normalized:
            self.result = {"n": self.entitlement_count}
        else:
            self.result = None

    def fetchone(self):
        result, self.result = self.result, None
        return result


def assessment_request(monkeypatch, cursor):
    @contextmanager
    def fake_db():
        yield cursor

    monkeypatch.setattr(A, "db", fake_db)
    original_overrides = A.app.dependency_overrides.copy()
    A.app.dependency_overrides[A.current_user] = lambda: {
        "id": "employee-1",
        "role": A.EMP,
    }
    try:
        response = TestClient(A.app).post("/api/assessments/submit", json={
            "assessmentId": "pre",
            "type": "pre",
            "answers": list(A.CONTENT["answers"]),
        })
    finally:
        A.app.dependency_overrides = original_overrides
    return response


def test_assessment_attempt_limit_is_enforced(monkeypatch):
    cursor = AssessmentCursor(attempt_count=2)
    response = assessment_request(monkeypatch, cursor)

    assert response.status_code == 409
    assert not any(
        query.startswith("INSERT INTO assessment_attempts")
        for query, _ in cursor.statements
    )
    assert any("RELEASE_LOCK" in query for query, _ in cursor.statements)


def test_assessment_attempt_number_is_serialized(monkeypatch):
    cursor = AssessmentCursor(attempt_count=1)
    response = assessment_request(monkeypatch, cursor)

    assert response.status_code == 200
    assert response.json()["attemptNumber"] == 2
    insert = next(
        (params for query, params in cursor.statements
         if query.startswith("INSERT INTO assessment_attempts")),
        None,
    )
    assert insert[3] == 2
    assert any("RELEASE_LOCK" in query for query, _ in cursor.statements)


def test_mfa_challenge_reuse_is_rejected(monkeypatch):
    class MfaCursor:
        rowcount = 0

        def __init__(self):
            self.result = None
            self.statements = []

        def execute(self, query, params=()):
            normalized = " ".join(query.split())
            self.statements.append((normalized, params))
            if "FROM mfa_challenges ch JOIN users" in normalized:
                self.result = {
                    "id": "employee-1",
                    "name": "Employee",
                    "email": "employee@example.test",
                    "role": A.EMP,
                    "password_hash": "hash",
                    "is_active": True,
                    "secret_ciphertext": b"cipher",
                }
            elif "SELECT COUNT(*) n FROM mfa_login_attempts" in normalized:
                self.result = {"n": 0}
            else:
                self.result = None

        def fetchone(self):
            result, self.result = self.result, None
            return result

    cursor = MfaCursor()

    @contextmanager
    def fake_db():
        yield cursor

    monkeypatch.setattr(A, "db", fake_db)
    monkeypatch.setattr(A, "decrypt_mfa_secret", lambda _ciphertext: "secret")
    monkeypatch.setattr(A, "verify_totp", lambda _secret, _code: True)

    response = TestClient(A.app).post("/api/auth/mfa", json={
        "challengeId": "challenge-one",
        "code": "123456",
    })

    assert response.status_code == 401
    assert not any(
        query.startswith("INSERT INTO sessions")
        for query, _ in cursor.statements
    )


def test_seed_does_not_update_password_or_activation(monkeypatch):
    class SeedCursor:
        def __init__(self):
            self.statements = []
        def execute(self, query, params=()):
            self.statements.append((" ".join(query.split()), params))
        def fetchone(self):
            return None

    cursor = SeedCursor()
    @contextmanager
    def fake_db():
        yield cursor
    monkeypatch.setattr(manage, "db", fake_db)
    monkeypatch.setenv("UNICARE_ADMIN_EMAIL", "admin@example.test")
    monkeypatch.setenv("UNICARE_ADMIN_PASSWORD", "seed-password")
    monkeypatch.setenv("UNICARE_ADMIN_ROLE", A.ADMIN)

    manage.seed()

    seed_insert = next(
        (query for query, _ in cursor.statements
         if query.startswith("INSERT INTO users")),
        "",
    )
    assert "password_hash=VALUES(password_hash)" not in seed_insert
    assert "is_active=TRUE" not in seed_insert
    assert "deactivated_at=NULL" not in seed_insert


def test_seed_email_collision_does_not_change_non_seed_account(monkeypatch):
    class SeedCursor:
        def __init__(self):
            self.statements = []
        def execute(self, query, params=()):
            normalized = " ".join(query.split())
            self.statements.append((normalized, params))
        def fetchone(self):
            return {"id": "employee-existing"}

    cursor = SeedCursor()

    @contextmanager
    def fake_db():
        yield cursor

    monkeypatch.setattr(manage, "db", fake_db)
    monkeypatch.setenv("UNICARE_ADMIN_EMAIL", "admin@example.test")
    monkeypatch.setenv("UNICARE_ADMIN_PASSWORD", "seed-password")
    monkeypatch.setenv("UNICARE_ADMIN_ROLE", A.ADMIN)

    manage.seed()

    admin_seed_queries = [
        params for query, params in cursor.statements
        if "INSERT INTO users" in query
    ]
    assert admin_seed_queries == []


class StateCursor:
    def __init__(self):
        self.statements = []
        self.result = None
    def execute(self, query, params=()):
        normalized = " ".join(query.split())
        self.statements.append((normalized, params))
        if normalized.startswith("SELECT id,name,email,role,is_active"):
            self.result = [{
                "id": "investigator-1",
                "name": "Inspector",
                "email": "investigator@example.test",
                "role": A.INV,
                "is_active": True,
            }]
        else:
            self.result = [] if "SELECT" in normalized else None
    def fetchone(self):
        return None
    def fetchall(self):
        return self.result or []


def test_incident_events_query_uses_incident_visibility(monkeypatch):
    cursor = StateCursor()
    @contextmanager
    def fake_db():
        yield cursor
    monkeypatch.setattr(A, "db", fake_db)
    original_overrides = A.app.dependency_overrides.copy()
    A.app.dependency_overrides[A.current_user] = lambda: {
        "id": "investigator-1",
        "name": "Inspector",
        "email": "investigator@example.test",
        "role": A.INV,
    }
    try:
        response = TestClient(A.app).get("/api/state")
    finally:
        A.app.dependency_overrides = original_overrides

    assert response.status_code == 200
    event_query = next(
        (query for query, _ in cursor.statements
         if "FROM incident_events e" in query),
        "",
    )
    assert "JOIN incidents i" in event_query
    assert "i.reporter_id=%s" in event_query
    assert "i.assigned_investigator=%s" in event_query
