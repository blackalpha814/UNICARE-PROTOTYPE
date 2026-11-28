from contextlib import contextmanager

from fastapi.testclient import TestClient

from backend import app as A


class RegistrationCursor:
    def __init__(self, user_count, lock_acquired=1):
        self.user_count = user_count
        self.lock_acquired = lock_acquired
        self.result = None
        self.statements = []

    def execute(self, query, params=()):
        normalized = " ".join(query.split())
        self.statements.append((normalized, params))
        if "GET_LOCK" in normalized:
            self.result = {"acquired": self.lock_acquired}
        elif "SELECT 1 FROM users WHERE email=" in normalized:
            self.result = None
        elif "SELECT COUNT(*) AS user_count FROM users" in normalized:
            self.result = {"user_count": self.user_count}
        else:
            self.result = None

    def fetchone(self):
        result, self.result = self.result, None
        return result


def register_user(monkeypatch, user_count, role="Employee", lock_acquired=1):
    cursor = RegistrationCursor(user_count, lock_acquired)

    @contextmanager
    def fake_db():
        yield cursor

    monkeypatch.setattr(A, "db", fake_db)
    original_overrides = A.app.dependency_overrides.copy()
    A.app.dependency_overrides[A.current_user] = lambda: {"id": "admin-1", "role": A.ADMIN}
    try:
        response = TestClient(A.app).post(
            "/api/users",
            json={
                "name": "New Staff Member",
                "email": "new.staff@example.test",
                "role": role,
                "password": "secure-test-password",
            },
        )
    finally:
        A.app.dependency_overrides = original_overrides
    return response, cursor


def test_employee_creation_does_not_assign_training_modules(monkeypatch):
    response, cursor = register_user(monkeypatch, user_count=59)

    assert response.status_code == 200
    assert not any(
        query.startswith("INSERT INTO training_assignments")
        for query, _ in cursor.statements
    )
    assert any("RELEASE_LOCK" in query for query, _ in cursor.statements)


def test_user_creation_stops_at_60_registered_accounts(monkeypatch):
    response, cursor = register_user(monkeypatch, user_count=60)

    assert response.status_code == 409
    assert response.json()["error"] == "The system supports up to 60 registered users."
    assert not any(query.startswith("INSERT INTO users") for query, _ in cursor.statements)
    assert any("RELEASE_LOCK" in query for query, _ in cursor.statements)


def test_user_creation_fails_if_capacity_lock_is_unavailable(monkeypatch):
    response, cursor = register_user(monkeypatch, user_count=59, lock_acquired=0)

    assert response.status_code == 503
    assert not any(query.startswith("INSERT INTO users") for query, _ in cursor.statements)
    assert not any("RELEASE_LOCK" in query for query, _ in cursor.statements)
