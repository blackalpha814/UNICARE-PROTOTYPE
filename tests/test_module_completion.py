from contextlib import contextmanager

from fastapi.testclient import TestClient

from backend import app as A


class ModuleCursor:
    def __init__(self, content):
        self.content = content
        self.result = None
        self.statements = []

    def execute(self, query, params=()):
        normalized = " ".join(query.split())
        self.statements.append((normalized, params))
        if normalized.startswith("SELECT version,content_json FROM training_modules"):
            self.result = {"version": 1, "content_json": self.content}
        elif normalized.startswith("SELECT version FROM training_modules"):
            self.result = {"version": 1}
        elif normalized.startswith("SELECT content_json FROM training_modules"):
            self.result = {"content_json": self.content}
        elif normalized.startswith("SELECT COALESCE(MAX(attempt_number)"):
            self.result = {"n": 1}
        else:
            self.result = None

    def fetchone(self):
        result, self.result = self.result, None
        return result


def module_request(monkeypatch, path, body, content=None):
    cursor = ModuleCursor(content or {
        "questions": [{"q": "A test?", "options": ["a", "b", "c"], "answer": 1}]
    })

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
        response = TestClient(A.app).post(path, json=body)
    finally:
        A.app.dependency_overrides = original_overrides
    return response, cursor


def test_employee_can_complete_published_module_without_assignment(monkeypatch):
    response, cursor = module_request(
        monkeypatch,
        "/api/modules/complete",
        {"moduleId": "published-module"},
        {"questions": []},
    )

    assert response.status_code == 200
    assert response.json() == {"completed": True}
    assert any(
        query.startswith("INSERT INTO training_assignments")
        for query, _ in cursor.statements
    )
    assert not any(
        "FROM training_assignments" in query
        for query, _ in cursor.statements
    )


def test_employee_can_submit_published_module_quiz_without_assignment(monkeypatch):
    response, cursor = module_request(
        monkeypatch,
        "/api/modules/attempt",
        {"moduleId": "published-module", "answers": [1]},
    )

    assert response.status_code == 200
    assert response.json()["passed"] is True
    assert any(
        query.startswith("INSERT INTO module_attempts")
        for query, _ in cursor.statements
    )
    assert not any(
        "FROM training_assignments" in query
        for query, _ in cursor.statements
    )


def test_employee_state_omits_module_answer_keys(monkeypatch):
    class StateCursor:
        def __init__(self):
            self.result = None
            self.statements = []

        def execute(self, query, params=()):
            normalized = " ".join(query.split())
            self.statements.append((normalized, params))
            if normalized.startswith("SELECT * FROM training_modules"):
                self.result = [{
                    "id": "module-1",
                    "title": "Module",
                    "summary": "Summary",
                    "risk": "Low",
                    "minutes": 10,
                    "status": "published",
                    "version": 1,
                    "created_by": "seed-admin",
                    "updated_by": "seed-admin",
                    "created_at": None,
                    "updated_at": None,
                    "archived_at": None,
                    "content_json": '{"objectives":[],"lessons":[],"questions":[{"q":"A?","options":["a","b","c"],"answer":1}]}',
                }]
            else:
                self.result = [] if "SELECT" in normalized else None

        def fetchone(self):
            return None

        def fetchall(self):
            result, self.result = self.result, None
            return result or []

    cursor = StateCursor()

    @contextmanager
    def fake_db():
        yield cursor

    monkeypatch.setattr(A, "db", fake_db)
    original_overrides = A.app.dependency_overrides.copy()
    A.app.dependency_overrides[A.current_user] = lambda: {
        "id": "employee-1",
        "name": "Employee",
        "email": "employee@example.test",
        "role": A.EMP,
    }
    try:
        response = TestClient(A.app).get("/api/state")
    finally:
        A.app.dependency_overrides = original_overrides

    assert response.status_code == 200
    question = response.json()["modules"][0]["questions"][0]
    assert "answer" not in question
